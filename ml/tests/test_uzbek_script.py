"""The Uzbek model reads one spelling: the new alphabet, one letter per sound."""

import pytest

from rufact_ml.uzbek_script import to_model_spelling

# One sentence in Cyrillic, in today's Latin and in the alphabet signed into law in October 2026.
CYRILLIC = (
    "Шошилинч! Ўзбекистонда сентябрь ойидан ғўза теримига ҳақ кўпайди, "
    "деб ёзди бир канал."
)
CURRENT = (
    "Shoshilinch! O‘zbekistonda sentabr oyidan g‘o‘za terimiga haq ko‘paydi, "
    "deb yozdi bir kanal."
)
NEW = "Şoşilinç! Özbekistonda sentabr oyidan ğöza terimiga haq köpaydi, deb yozdi bir kanal."


def test_the_three_alphabets_give_the_same_text():
    assert to_model_spelling(CYRILLIC) == NEW
    assert to_model_spelling(CURRENT) == NEW
    assert to_model_spelling(NEW) == NEW


@pytest.mark.parametrize("apostrophe", ["'", "‘", "’", "ʻ", "ʼ", "`", "´", "′"])
def test_any_apostrophe_people_type_makes_o_and_g(apostrophe):
    mark = apostrophe
    assert to_model_spelling(f"O{mark}g{mark}il to{mark}g{mark}ri") == "Öğil töğri"


@pytest.mark.parametrize(
    ("cyrillic", "latin"),
    [
        ("Ер ва мен", "Yer va men"),
        ("поезд объект", "poyezd obyekt"),
        ("цирк, акция, федерация", "sirk, aksiya, federatsiya"),
        ("Сентябрь ва октябрда", "Sentabr va oktabrda"),
        ("июнь, медальон", "iyun, medalyon"),
        ("маъно", "maʼno"),
        ("Исҳоқ", "Isʼhoq"),
        ("Юлдуз ёзади", "Yulduz yozadi"),
        ("мўъжиза", "möjiza"),
    ],
)
def test_cyrillic_spelling_rules(cyrillic, latin):
    assert to_model_spelling(cyrillic) == latin


def test_the_tutuq_mark_stays_inside_the_word_and_separates_s_from_h():
    assert to_model_spelling("ma'no, san’at, Is'hoq") == "maʼno, sanʼat, Isʼhoq"


def test_capitals_are_kept():
    assert to_model_spelling("SHOSHILINCH ШОШИЛИНЧ Choy Чой") == "ŞOŞILINÇ ŞOŞILINÇ Çoy Çoy"


def test_quotes_around_a_word_are_left_alone():
    assert to_model_spelling("u 'salom' dedi") == "u 'salom' dedi"


def test_informal_accents_and_draft_letters_are_read_too():
    assert to_model_spelling("Ózbek tóǵri, Ōzbek tōḡri") == "Özbek töğri, Özbek töğri"


@pytest.mark.parametrize("text", [CYRILLIC, CURRENT, NEW, "Isʼhoq, Washington, 2026-yil 5%"])
def test_converting_twice_changes_nothing(text):
    once = to_model_spelling(text)
    assert to_model_spelling(once) == once
