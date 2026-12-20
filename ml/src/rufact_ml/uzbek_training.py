"""Train a draft Uzbek writing-style model: rumour-like wording against plain wording.

It judges how a text is written, never whether it is true. The rumour-like examples are invented
(data/synthetic/uzbek_examples.txt), so nothing here has been tested on real fact-checked rumours,
and the model is not connected to the site.

    python -m rufact_ml.uzbek_training
"""

import argparse
import json
import random
import re
import unicodedata
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path

import joblib
import numpy as np
import sklearn
from sklearn.model_selection import StratifiedGroupKFold, cross_val_predict

from rufact_ml.training import SEED, build_base_model
from rufact_ml.uzbek_script import to_model_spelling

RUMOUR, PLAIN = 1, 0
ML_ROOT = Path(__file__).resolve().parents[2]
EXAMPLES = ML_ROOT / "data" / "synthetic" / "uzbek_examples.txt"
BUILT = ML_ROOT / "data" / "raw" / "uzbek_built"
CLAIMS = ML_ROOT.parent / "data" / "eval" / "claims.v1.jsonl"

_QUOTES = re.compile('["«»“”„]')


@dataclass(frozen=True, slots=True)
class Example:
    text: str
    label: int
    group: str  # whole groups are held out together
    source: str  # "invented" or "news"


def prepare(text: str) -> str:
    """One alphabet, without the marks that only show where a text came from."""
    text = to_model_spelling(text)
    text = "".join(c for c in text if unicodedata.category(c) not in {"So", "Cf"} and c != "\ufe0f")
    text = _QUOTES.sub("", text)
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


def held_out_topics(examples: list[Example]) -> dict[str, float]:
    """Each text is scored by a model that never saw its topic or news category."""
    labels = np.array([example.label for example in examples])
    sources = np.array([example.source for example in examples])
    flagged = (
        cross_val_predict(
            build_base_model(),
            np.array([example.text for example in examples], dtype=object),
            labels,
            groups=np.array([example.group for example in examples]),
            cv=StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=SEED),
            method="predict_proba",
        )[:, 1]
        >= 0.5
    )

    def share(label: int, source: str) -> float:
        return round(float(flagged[(labels == label) & (sources == source)].mean()), 4)

    return {
        "rumoursCaught": share(RUMOUR, "invented"),
        "plainPostsFlagged": share(PLAIN, "invented"),
        "newsFlagged": share(PLAIN, "news"),
    }


def check_claims(model, path: Path) -> dict[str, int]:
    """Calmly written true and false sentences, which a style model cannot tell apart."""
    with path.open(encoding="utf-8") as lines:
        rows = [json.loads(line) for line in lines if line.strip()]
    rows = [row for row in rows if row["lang"] == "uz" and row["gold"] in {"REAL", "FAKE"}]
    flagged = model.predict_proba([prepare(row["text"]) for row in rows])[:, 1] >= 0.5
    pairs = [(bool(flag), row["gold"] == "FAKE") for flag, row in zip(flagged, rows, strict=True)]
    return {
        "total": len(pairs),
        "false": sum(is_false for _, is_false in pairs),
        "falseFlagged": sum(flag and is_false for flag, is_false in pairs),
        "trueFlagged": sum(flag and not is_false for flag, is_false in pairs),
    }


def train(
    news_path: Path,
    examples_path: Path,
    claims_path: Path,
    out_dir: Path,
    news_per_category: int = 50,
) -> dict:
    invented = load_invented(examples_path)
    used_news, unseen_news = split_news(load_news(news_path), news_per_category)
    examples = invented + used_news
    model = build_base_model()
    model.fit([example.text for example in examples], [example.label for example in examples])

    unseen_flagged = model.predict_proba([example.text for example in unseen_news])[:, 1] >= 0.5
    report = {
        "training": {
            "rumour": sum(example.label == RUMOUR for example in invented),
            "plainInvented": sum(example.label == PLAIN for example in invented),
            "news": len(used_news),
        },
        "heldOutTopics": held_out_topics(examples),
        "unseenNews": {
            "examples": len(unseen_news),
            "flagged": round(float(unseen_flagged.mean()), 4),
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
    parser.add_argument("--news", type=Path, default=BUILT / "news-examples.jsonl")
    parser.add_argument("--out", type=Path, default=BUILT)
    args = parser.parse_args()
    print(json.dumps(train(args.news, EXAMPLES, CLAIMS, args.out), indent=2))


if __name__ == "__main__":
    main()
