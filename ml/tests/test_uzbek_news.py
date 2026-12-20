"""Claim-sized examples from the news set, with nothing that gives the news site away."""

import json
import random
import zipfile

import pytest

from rufact_ml.uzbek_news import build, clean_sentence, make_example

ARTICLE = "\r\n".join([
    "Toshkentda yangi ko‘prik qurilishi boshlandi va u ikki yil davom etadi",
    "",
    "Poytaxtda uzunligi 300 metrlik ko‘prik qurilmoqda, deb xabar bermoqda shahar hokimligi.",
    "Bu haqda “Daryo”ga idora vakili aytdi.",
    "Loyihaga ko‘ra, ko‘prik ikki yilda bitadi va har kuni minglab mashinani o‘tkazadi.",
    "Avvalroq shaharda yangi yo‘l ochilgani haqida yozilgandi.",
    "Yangiliklarni Telegram’dagi rasmiy kanalimizda kuzating: @Daryo_uz",
])


def test_site_marks_and_attribution_are_removed():
    assert clean_sentence("Bu haqda “Daryo”ga idora vakili aytdi.") is None
    assert clean_sentence("Kanalimizga obuna bo‘ling!") is None
    assert clean_sentence("Batafsil: https://example.uz/news") is None
    assert clean_sentence("Avvalroq bu haqda yozilgandi.") is None
    assert clean_sentence("Ko‘prik qurilmoqda, deb xabar bermoqda shahar hokimligi.") == (
        "Ko‘prik qurilmoqda."
    )
    assert clean_sentence("Narxlar oshadi, deya yozadi Reuters.") == "Narxlar oshadi."


@pytest.mark.parametrize(
    "sentence",
    [
        "Reuters agentligiga ko‘ra, narxlar oshgan.",
        "Koksartroz nima degani?",
        "Ayrim qarorlarga o‘zgartirish kiritish to‘g‘risida",
        "so‘m mablag‘ ajratildi.",
    ],
)
def test_outlet_names_questions_decree_titles_and_fragments_are_not_examples(sentence):
    assert clean_sentence(sentence) is None


def test_hidden_characters_are_removed():
    hidden = "\u200bOlimlar sun’iy qo‘l\ufeff yaratdi"
    assert clean_sentence(hidden) == "Olimlar sun’iy qo‘l yaratdi"
    assert clean_sentence("Tassurot juda yaxshi bo‘ldi.") == "Tassurot juda yaxshi bo‘ldi."


def test_an_example_is_the_headline_or_the_first_sentences_in_the_model_spelling():
    seen = {make_example(ARTICLE, random.Random(seed)) for seed in range(60)}
    assert "Toşkentda yangi köprik qurilişi boşlandi va u ikki yil davom etadi" in seen
    assert "Poytaxtda uzunligi 300 metrlik köprik qurilmoqda." in seen
    for text in seen:
        assert "Daryo" not in text and "Telegram" not in text and "xabar" not in text


def test_an_example_that_is_too_short_or_too_long_is_skipped():
    assert make_example("Qisqa", random.Random(1)) is None
    assert make_example("so‘z " * 200, random.Random(1)) is None


def test_build_caps_each_category_skips_recipes_and_repeats_itself(tmp_path):
    source = tmp_path / "news.zip"
    with zipfile.ZipFile(source, "w") as archive:
        for number in range(8):
            text = f"Viloyatda {number}-maktab ta’mirlandi va o‘quvchilar uchun ochildi"
            archive.writestr(f"Set/Jamiyat/{number}.txt", text)
        archive.writestr("Set/Pazandachilik/1.txt", "Osh tayyorlashning eng oson va mazali usuli")

    first, second = tmp_path / "a.jsonl", tmp_path / "b.jsonl"
    assert build(source, first, per_category=5, seed=3) == {"Jamiyat": 5}
    build(source, second, per_category=5, seed=3)

    rows = [json.loads(line) for line in first.read_text(encoding="utf-8").splitlines()]
    assert first.read_bytes() == second.read_bytes()
    assert len({row["text"] for row in rows}) == 5
    assert all(row["kind"] == "news" and row["category"] == "Jamiyat" for row in rows)
