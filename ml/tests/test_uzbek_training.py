"""The draft Uzbek style model: what it reads, its invented examples and its training run."""

import json
import re
from collections import Counter

import pytest

from rufact_ml.uzbek_training import (
    EXAMPLES,
    PLAIN,
    RUMOUR,
    load_invented,
    load_spam,
    prepare,
    split_reviews,
    train,
    unseen,
)


def test_the_model_reads_one_alphabet_without_marks_that_show_the_source():
    assert prepare("Шошилинч! “Нархлар” ошди 😱.") == "Şoşilinç Narxlar oşdi"
    assert prepare("Narxlar oshdi") == prepare("Narxlar oshdi.")


def test_a_line_without_a_known_mark_or_a_topic_is_refused(tmp_path):
    for content in ("[pul]\nx Narxlar oshdi\n", "r Narxlar oshdi\n"):
        path = tmp_path / "bad.txt"
        path.write_text(content, encoding="utf-8")
        with pytest.raises(ValueError, match="bad.txt"):
            load_invented(path)


def test_invented_examples_cover_both_styles_in_every_topic_and_name_no_contacts():
    examples = [example for path in EXAMPLES for example in load_invented(path)]
    topics = {example.group for example in examples}
    counts = Counter((example.group, example.label) for example in examples)

    assert len(topics) >= 14
    assert all(counts[topic, RUMOUR] >= 20 and counts[topic, PLAIN] >= 10 for topic in topics)
    assert len({example.text.casefold() for example in examples}) == len(examples)
    contacts = re.compile(r"(?i)https?://|www\.|t\.me|@\w|\+?998|\d{7,}")
    assert not [example.text for example in examples if contacts.search(example.text)]


def test_the_fixed_test_set_is_never_trained_on():
    trained = {example.text.casefold() for path in EXAMPLES for example in load_invented(path)}
    fixed = load_invented(EXAMPLES[0].with_name("uzbek_challenge.txt"))

    assert len(fixed) >= 30
    assert not [example.text for example in fixed if example.text.casefold() in trained]


def write_jsonl(path, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("".join(json.dumps(row) + "\n" for row in rows), encoding="utf-8")


def test_stand_in_links_and_contacts_do_not_reach_the_model(tmp_path):
    path = tmp_path / "train.jsonl"
    text = "Yutuq [link] example.com/win @rich_bot +998901234567 sizniki"
    write_jsonl(path, [{"text": text, "label": "spam"}, {"text": "Salom", "label": "normal"}])

    (spam_text, spam_label), (_, chat_label) = load_spam(path)

    assert spam_text.split() == ["Yutuq", "sizniki"]
    assert (spam_label, chat_label) == (RUMOUR, PLAIN)


def test_held_out_reviews_and_repeats_are_kept_apart(tmp_path):
    path = tmp_path / "reviews.txt"
    path.write_text("\n".join(f"sharh {letter}" for letter in "abcdefghi"), encoding="utf-8")

    trained, held_out = split_reviews([path], limit=4)

    assert held_out == ["sharh a", "sharh d", "sharh g"]
    assert len(trained) == 4 and not set(trained) & set(held_out)
    assert unseen(["Sharh a!", "sharh z"], ["sharh a 12"]) == ["sharh z"]


def test_training_writes_a_model_and_reports_what_it_measured(tmp_path):
    lines = []
    for topic in ("a", "b", "c", "d", "e"):
        lines.append(f"[{topic}]")
        lines += [f"r Shoshiling, tezda tarqating, bepul pul beriladi {topic}{n}" for n in range(4)]
        lines += [f"p Ertaga maktabda majlis bo'ladi {topic}{n}" for n in range(4)]
    examples = tmp_path / "examples.txt"
    examples.write_text("\n".join(lines) + "\n", encoding="utf-8")
    data = tmp_path / "data"
    write_jsonl(
        data / "uzbek_built" / "news-examples.jsonl",
        [
            {"text": f"Ertaga shaharda majlis bo'ladi {n}", "category": c}
            for c in ("Jamiyat", "Sport")
            for n in range(8)
        ],
    )
    for split, names in (("train", "abcdef"), ("test", "xy")):
        write_jsonl(
            data / "uzbek_spam" / f"{split}.jsonl",
            [{"text": f"Pul topish sirlari {n}{n}", "label": "spam"} for n in names]
            + [{"text": f"Salom, ishlar qalay {n}{n}", "label": "normal"} for n in names],
        )
    (data / "uzbek_reviews").mkdir()
    for name in ("UZ_positive.txt", "UZ_negative.txt"):
        text = "\n".join(f"Ilova yaxshi ishlayapti {name[3]}{letter}" for letter in "abcdef")
        (data / "uzbek_reviews" / name).write_text(text, encoding="utf-8")
    claims = tmp_path / "claims.jsonl"
    write_jsonl(
        claims,
        [
            {"lang": "uz", "gold": "FAKE", "text": "Shoshiling, bepul pul beriladi"},
            {"lang": "uz", "gold": "UNVERIFIABLE", "text": "Kelasi yil"},
            {"lang": "ru", "gold": "REAL", "text": "Москва"},
        ],
    )

    out = tmp_path / "out"
    report = train(data, [examples], claims, out, news_per_category=5, review_limit=4)

    assert report["training"] == {
        "rumour": 20,
        "plainInvented": 20,
        "news": 10,
        "spam": 6,
        "chat": 6,
        "reviews": 4,
    }
    assert report["neverTrainedOn"]["news"]["examples"] == 6
    assert set(report["neverTrainedOn"]) == {"spam", "chat", "reviews", "news"}
    assert report["claims"]["total"] == 1
    assert 0 <= report["heldOutTopics"]["rumoursCaught"] <= 1
    assert (out / "model.joblib").is_file()
    assert json.loads((out / "metrics.json").read_text(encoding="utf-8")) == report
