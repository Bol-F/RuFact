"""Claim-sized news examples from the Uzbek news set (Kuriyozov, CC BY 4.0, Zenodo 7677431).

These are texts as news sites published them, not checked facts: they show the model how news is
written. Whatever would let the model recognise the site instead of the writing is removed.

    python -m rufact_ml.uzbek_news --zip data/raw/uzbek_news/Uzbek_News_Dataset.zip \
        --out data/raw/uzbek_built/news-examples.jsonl
"""

import argparse
import json
import random
import re
import unicodedata
import zipfile
from collections import defaultdict
from pathlib import Path

from rufact_ml.uzbek_script import to_model_spelling

# Recipes, photo galleries and lifestyle tips are not the kind of claim people check.
SKIPPED_CATEGORIES = frozenset({"Foto", "Pazandachilik", "Ayollar"})
MIN_CHARS, MAX_CHARS = 40, 400
MAX_ARTICLE_BYTES = 100_000

_SITE_MARKS = re.compile(
    r"(?i)daryo|qalampir|telegram|instagram|facebook|youtube|obuna|@\w|https?://|www\."
    r"|\b[\w-]+\.(?:uz|com|ru|org|net)\b"
    r"|\b(?:reuters|interfaks|interfax|ria novosti|gazeta)"
    r"|(?-i:\b(?:TASS|BBC|CNN))"  # capitals only: "tassurot" is an ordinary word
)
# Whole sentences that are credits, cross-references or "told our reporter" lines.
_BOILERPLATE_START = re.compile(r"(?i)^\W*(avvalroq|eslatib o|eslatma|foto|video|surat|bu haqda)")
# Questions are not claims, and "… to‘g‘risida" is the title of a legal act, not news writing.
_NOT_A_CLAIM = re.compile(r"(?i)(\?|to[‘'ʻ’`]g[‘'ʻ’`]risida)[”»\"')\s.]*$")
# The end of a sentence that names who reported it: ", deb xabar bermoqda Reuters."
_ATTRIBUTION = re.compile(r"(?i),?\s*\bde(?:b|ya)\s+(?:xabar\s+(?:ber|qil)|yoz).*$")
_SENTENCE_END = re.compile(r"(?<=[.!?…])\s+")


def clean_sentence(sentence: str) -> str | None:
    # Format characters (zero width space, byte order mark) are invisible but split words.
    sentence = "".join(c for c in sentence if unicodedata.category(c) != "Cf").strip()
    if not sentence or sentence[0].islower():
        return None  # A lower-case start is the tail of a sentence cut at an abbreviation.
    if _BOILERPLATE_START.match(sentence):
        return None
    shortened = _ATTRIBUTION.sub("", sentence).strip(" ,;:—–-")
    if shortened != sentence and shortened and shortened[-1] not in ".!?…":
        shortened += "."
    # Checked after the trimming: ", deb yozadi Reuters" is removed, the claim before it is kept.
    if any(rule.search(shortened) for rule in (_SITE_MARKS, _NOT_A_CLAIM)):
        return None
    return shortened or None


def make_example(article: str, rng: random.Random) -> str | None:
    """The headline, or the first one to three body sentences: the length of a shared post."""
    lines = [line.strip() for line in article.splitlines() if line.strip()]
    if not lines:
        return None
    body = [
        cleaned
        for line in lines[1:]
        for sentence in _SENTENCE_END.split(line)
        if (cleaned := clean_sentence(sentence))
    ]
    if body and rng.random() < 0.5:
        text = " ".join(body[: rng.randint(1, 3)])
    else:
        text = clean_sentence(lines[0])
    if text is None or not MIN_CHARS <= len(text) <= MAX_CHARS:
        return None
    return to_model_spelling(text)


def build(source: Path, target: Path, per_category: int = 600, seed: int = 20261220) -> dict:
    """Write up to per_category examples for every kept category and return the counts."""
    counts: dict[str, int] = {}
    seen: set[str] = set()
    target.parent.mkdir(parents=True, exist_ok=True)
    with (
        zipfile.ZipFile(source) as archive,
        target.open("w", encoding="utf-8", newline="\n") as out,
    ):
        by_category: dict[str, list[zipfile.ZipInfo]] = defaultdict(list)
        for entry in archive.infolist():
            parts = entry.filename.split("/")
            if not entry.is_dir() and len(parts) >= 3 and entry.file_size <= MAX_ARTICLE_BYTES:
                by_category[parts[-2]].append(entry)
        for category in sorted(set(by_category) - SKIPPED_CATEGORIES):
            rng = random.Random(f"{seed}:{category}")
            entries = sorted(by_category[category], key=lambda entry: entry.filename)
            rng.shuffle(entries)
            for entry in entries:
                if counts.get(category, 0) >= per_category:
                    break
                text = make_example(archive.read(entry).decode("utf-8", "replace"), rng)
                if text is None or text.casefold() in seen:
                    continue
                seen.add(text.casefold())
                row = {"text": text, "kind": "news", "category": category, "file": entry.filename}
                out.write(json.dumps(row, ensure_ascii=False) + "\n")
                counts[category] = counts.get(category, 0) + 1
    return counts


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--zip", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--per-category", type=int, default=600)
    args = parser.parse_args()
    counts = build(args.zip, args.out, args.per_category)
    for category, count in sorted(counts.items()):
        print(f"{count:6d}  {category}")
    print(f"{sum(counts.values()):6d}  total")


if __name__ == "__main__":
    main()
