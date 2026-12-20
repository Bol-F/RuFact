"""The draft Uzbek style model: what it reads, its invented examples and its training run."""

import json
import re
from collections import Counter

import pytest

from rufact_ml.uzbek_training import EXAMPLES, PLAIN, RUMOUR, load_invented, prepare, train


def test_the_model_reads_one_alphabet_without_marks_that_show_the_source():
    assert prepare("Шошилинч! “Нархлар” ошди 😱.") == "Şoşilinç! Narxlar oşdi"
    assert prepare("Narxlar oshdi") == prepare("Narxlar oshdi.")


def test_a_line_without_a_known_mark_or_a_topic_is_refused(tmp_path):
    for content in ("[pul]\nx Narxlar oshdi\n", "r Narxlar oshdi\n"):
        path = tmp_path / "bad.txt"
        path.write_text(content, encoding="utf-8")
        with pytest.raises(ValueError, match="bad.txt"):
            load_invented(path)


def test_invented_examples_cover_both_styles_in_every_topic_and_name_no_contacts():
    examples = load_invented(EXAMPLES)
    topics = {example.group for example in examples}
    counts = Counter((example.group, example.label) for example in examples)

    assert len(topics) >= 14
    assert all(counts[topic, RUMOUR] >= 20 and counts[topic, PLAIN] >= 10 for topic in topics)
    assert len({example.text.casefold() for example in examples}) == len(examples)
    contacts = re.compile(r"(?i)https?://|www\.|t\.me|@\w|\+?998|\d{7,}")
    assert not [example.text for example in examples if contacts.search(example.text)]


def test_training_writes_a_model_and_reports_what_it_measured(tmp_path):
    lines = []
    for topic in ("a", "b", "c", "d", "e"):
        lines.append(f"[{topic}]")
        lines += [f"r Shoshiling, tezda tarqating, bepul pul beriladi {topic}{n}" for n in range(4)]
        lines += [f"p Ertaga maktabda majlis bo'ladi {topic}{n}" for n in range(4)]
    examples = tmp_path / "examples.txt"
    examples.write_text("\n".join(lines) + "\n", encoding="utf-8")
    news = tmp_path / "news.jsonl"
    news.write_text(
        "".join(
            json.dumps({"text": f"Ertaga shaharda majlis bo'ladi {n}", "category": c}) + "\n"
            for c in ("Jamiyat", "Sport")
            for n in range(8)
        ),
        encoding="utf-8",
    )
    claims = tmp_path / "claims.jsonl"
    claims.write_text(
        json.dumps({"lang": "uz", "gold": "FAKE", "text": "Shoshiling, bepul pul beriladi"}) + "\n"
        + json.dumps({"lang": "uz", "gold": "UNVERIFIABLE", "text": "Kelasi yil"}) + "\n"
        + json.dumps({"lang": "ru", "gold": "REAL", "text": "Москва"}) + "\n",
        encoding="utf-8",
    )

    report = train(news, examples, claims, tmp_path / "out", news_per_category=5)

    assert report["training"] == {"rumour": 20, "plainInvented": 20, "news": 10}
    assert report["unseenNews"]["examples"] == 6
    assert report["claims"]["total"] == 1
    assert 0 <= report["heldOutTopics"]["rumoursCaught"] <= 1
    assert (tmp_path / "out" / "model.joblib").is_file()
    assert json.loads((tmp_path / "out" / "metrics.json").read_text(encoding="utf-8")) == report
