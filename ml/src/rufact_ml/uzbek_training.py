"""Train a draft Uzbek writing-style model: rumour-like or spam wording against plain wording.

It judges how a text is written, never whether it is true. The rumour-like examples are invented
(data/synthetic/uzbek_examples*.txt) and the spam messages are machine-written, so nothing here has
been tested on real fact-checked rumours, and the model is not connected to the site.

Reads from data/raw (git-ignored): uzbek_built/news-examples.jsonl (see uzbek_news.py),
uzbek_spam/{train,test}.jsonl (Hugging Face sukhrobnurali/uzbek_spam_dataset, MIT) and
uzbek_reviews/UZ_{positive,negative}.txt (Hugging Face elmurod1202/uzbek-sentiment-analysis,
free to use, cite Kuriyozov et al. 2019).

    python -m rufact_ml.uzbek_training
"""

import argparse
import json
import random
import re
import unicodedata
from collections import Counter, defaultdict
from dataclasses import dataclass
from pathlib import Path

import joblib
import numpy as np
import sklearn
from sklearn.model_selection import StratifiedGroupKFold

from rufact_ml.training import SEED, build_base_model
from rufact_ml.uzbek_script import to_model_spelling
from rufact_ml.uzbek_signs import check

RUMOUR, PLAIN = 1, 0
ML_ROOT = Path(__file__).resolve().parents[2]
EXAMPLES = sorted((ML_ROOT / "data" / "synthetic").glob("uzbek_examples*.txt"))
RAW = ML_ROOT / "data" / "raw"
CLAIMS = ML_ROOT.parent / "data" / "eval" / "claims.v1.jsonl"

_QUOTES = re.compile('["«»“”„]')
_PLACEHOLDERS = re.compile(
    r"\[link\]|(?:https?://)?\bexample\.(?:com|uz)\b\S*|@\w+|\+998[\d ()-]{7,}", re.I
)


@dataclass(frozen=True, slots=True)
class Example:
    text: str
    label: int
    group: str  # whole groups are held out together
    source: str  # "invented", "news", "spam", "chat" or "review"


def prepare(text: str) -> str:
    """One alphabet, without the marks that only show where a text came from."""
    text = to_model_spelling(text)
    text = "".join(c for c in text if unicodedata.category(c) not in {"So", "Cf"} and c != "\ufe0f")
    text = _QUOTES.sub("", text).replace("!", " ")  # loudness alone is not a sign
    return re.sub(r"\s+", " ", text).strip().rstrip(".").rstrip()


def load_invented(path: Path) -> list[Example]:
    examples: list[Example] = []
    topic = ""
    for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("[") and line.endswith("]"):
            topic = line[1:-1]
            continue
        mark, _, text = line.partition(" ")
        if mark not in {"r", "p"} or not topic or not text:
            raise ValueError(f"{path.name}:{number}: expected 'r …' or 'p …' under a [topic]")
        label = RUMOUR if mark == "r" else PLAIN
        examples.append(Example(prepare(text), label, topic, "invented"))
    return examples


def load_news(path: Path) -> list[Example]:
    with path.open(encoding="utf-8") as lines:
        rows = [json.loads(line) for line in lines]
    return [
        Example(prepare(row["text"]), PLAIN, f"news-{row['category']}", "news") for row in rows
    ]


def split_news(news: list[Example], per_category: int) -> tuple[list[Example], list[Example]]:
    """A few news items from every category to train on; the rest stay unseen."""
    by_group: dict[str, list[Example]] = defaultdict(list)
    for example in news:
        by_group[example.group].append(example)
    rng = random.Random(SEED)
    used: list[Example] = []
    unseen: list[Example] = []
    for group in sorted(by_group):
        items = by_group[group]
        rng.shuffle(items)
        used += items[:per_category]
        unseen += items[per_category:]
    return used, unseen


def load_spam(path: Path) -> list[tuple[str, int]]:
    """The spam set's messages without its stand-in links and contacts, which would give it away."""
    with path.open(encoding="utf-8") as lines:
        rows = [json.loads(line) for line in lines]
    return [
        (_PLACEHOLDERS.sub(" ", row["text"]), RUMOUR if row["label"] == "spam" else PLAIN)
        for row in rows
    ]


def split_reviews(paths: list[Path], limit: int) -> tuple[list[str], list[str]]:
    """Real app reviews: some to train on as plain writing, every third one never trained on."""
    lines = [
        line.strip()
        for path in paths
        for line in path.read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    rest = [line for number, line in enumerate(lines) if number % 3]
    random.Random(SEED).shuffle(rest)
    return rest[:limit], lines[::3]


def unseen(texts: list[str], trained: list[str]) -> list[str]:
    """Drop test messages that repeat a training message apart from numbers and punctuation."""

    def skeleton(text: str) -> str:
        return re.sub(r"[\W\d]+", " ", prepare(text).casefold()).strip()

    seen = {skeleton(text) for text in trained}
    return [text for text in texts if skeleton(text) not in seen]


def held_out_topics(examples: list[Example], extra: list[Example]) -> dict[str, float]:
    """Whether the check warns, with a model that never saw the text's topic or news category."""
    labels = np.array([example.label for example in examples])
    sources = np.array([example.source for example in examples])
    texts = np.array([example.text for example in examples], dtype=object)
    groups = np.array([example.group for example in examples])
    folds = StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=SEED)
    flagged = np.zeros(len(examples), dtype=bool)
    for seen_ids, held_ids in folds.split(texts, labels, groups):
        model = build_base_model()
        model.fit(
            [*texts[seen_ids], *(example.text for example in extra)],
            [*labels[seen_ids], *(example.label for example in extra)],
        )
        scores = model.predict_proba(texts[held_ids])[:, 1]
        flagged[held_ids] = [
            check(text, score).warns for text, score in zip(texts[held_ids], scores, strict=True)
        ]

    def share(label: int, source: str) -> float:
        return round(float(flagged[(labels == label) & (sources == source)].mean()), 4)

    return {
        "rumoursCaught": share(RUMOUR, "invented"),
        "plainPostsFlagged": share(PLAIN, "invented"),
        "newsFlagged": share(PLAIN, "news"),
    }


def measure(model, texts: list[str]) -> dict:
    """How often the whole check warns, and how often the named signs would on their own."""
    scores = model.predict_proba([prepare(text) for text in texts])[:, 1]
    warned = [check(text, score).warns for text, score in zip(texts, scores, strict=True)]
    return {
        "examples": len(texts),
        "warned": round(sum(warned) / len(texts), 4),
        "warnedBySignsAlone": round(sum(check(text).warns for text in texts) / len(texts), 4),
    }


def check_claims(model, path: Path) -> dict[str, int]:
    """Calmly written true and false sentences, which a style check cannot tell apart."""
    with path.open(encoding="utf-8") as lines:
        rows = [json.loads(line) for line in lines if line.strip()]
    rows = [row for row in rows if row["lang"] == "uz" and row["gold"] in {"REAL", "FAKE"}]
    scores = model.predict_proba([prepare(row["text"]) for row in rows])[:, 1]
    pairs = [
        (check(row["text"], score).warns, row["gold"] == "FAKE")
        for row, score in zip(rows, scores, strict=True)
    ]
    return {
        "total": len(pairs),
        "false": sum(is_false for _, is_false in pairs),
        "falseFlagged": sum(flag and is_false for flag, is_false in pairs),
        "trueFlagged": sum(flag and not is_false for flag, is_false in pairs),
    }


def train(
    data_dir: Path,
    example_paths: list[Path],
    claims_path: Path,
    out_dir: Path,
    news_per_category: int = 50,
    review_limit: int = 600,
) -> dict:
    invented = [example for path in example_paths for example in load_invented(path)]
    news = load_news(data_dir / "uzbek_built" / "news-examples.jsonl")
    used_news, unseen_news = split_news(news, news_per_category)

    spam_train = load_spam(data_dir / "uzbek_spam" / "train.jsonl")
    spam_test = load_spam(data_dir / "uzbek_spam" / "test.jsonl")
    reviews = sorted((data_dir / "uzbek_reviews").glob("*.txt"))
    review_train, review_test = split_reviews(reviews, review_limit)
    others = [
        Example(prepare(text), label, "messages", "spam" if label == RUMOUR else "chat")
        for text, label in spam_train
    ] + [Example(prepare(text), PLAIN, "reviews", "review") for text in review_train]

    examples = invented + used_news + others
    model = build_base_model()
    model.fit([example.text for example in examples], [example.label for example in examples])

    trained = [text for text, _ in spam_train] + review_train
    counts = Counter(example.source for example in others)
    report = {
        "training": {
            "rumour": sum(example.label == RUMOUR for example in invented),
            "plainInvented": sum(example.label == PLAIN for example in invented),
            "news": len(used_news),
            "spam": counts["spam"],
            "chat": counts["chat"],
            "reviews": counts["review"],
        },
        "heldOutTopics": held_out_topics(invented + used_news, others),
        "neverTrainedOn": {
            "spam": measure(model, unseen([t for t, y in spam_test if y == RUMOUR], trained)),
            "chat": measure(model, unseen([t for t, y in spam_test if y == PLAIN], trained)),
            "reviews": measure(model, unseen(review_test, trained)),
            "news": measure(model, [example.text for example in unseen_news]),
        },
        "claims": check_claims(model, claims_path),
    }
    out_dir.mkdir(parents=True, exist_ok=True)
    artifact = {"language": "uz", "base_model": model, "sklearn_version": sklearn.__version__}
    joblib.dump(artifact, out_dir / "model.joblib", compress=3)
    (out_dir / "metrics.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--data", type=Path, default=RAW)
    parser.add_argument("--out", type=Path, default=RAW / "uzbek_built")
    args = parser.parse_args()
    print(json.dumps(train(args.data, EXAMPLES, CLAIMS, args.out), indent=2))


if __name__ == "__main__":
    main()
