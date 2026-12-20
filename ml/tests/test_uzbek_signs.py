"""Warning signs: named reasons to be careful, never a reason to believe a text."""

import numpy as np
import pytest

from rufact_ml.uzbek_signs import check, find_signs


@pytest.mark.parametrize(
    "text",
    [
        "Diqqat! Ertaga soat o'nda gaz o'chiriladi, oldindan tayyorlanib qo'ying!",
        "Do'stlar, shoshiling! Konsert chiptalari sotuvga chiqdi!",
        "Kuchugimiz yo'qoldi, ko'rganlar qo'ng'iroq qilsin, iltimos ulashing!",
        "Firibgarlar SMS kodni so'rayapti, hech kimga aytmang!",
        "Karta raqamingizni hech kimga yubormang.",
        "Jamoamiz kechagi o'yinda g'alaba qozonib, kubokni yutib oldi.",
        "Shanba kuni maktabda bepul tibbiy ko'rik bo'ladi.",
        "Shaharda aholi oyiga o'rtacha besh million so'm daromad oladi.",
        "Do'konimizda bu hafta chegirma, keling!",
    ],
)
def test_ordinary_and_merely_loud_messages_get_no_warning(text):
    assert not check(text).warns


@pytest.mark.parametrize(
    ("text", "sign"),
    [
        ("Kartani saqlab qolish uchun SMS kodni bizga yuboring", "asks_for_card_or_code"),
        ("Карта рақамингизни ва SMS кодни ёзиб юборинг", "asks_for_card_or_code"),
        ("Tabriklaymiz, siz mashina yutdingiz!", "says_you_won"),
        ("Buni 20 kishiga jo'natmasangiz telefoningiz bloklanadi", "threatens_if_not_forwarded"),
        ("Raqamingiz g'olib deb topildi, mukofot kutyapti", "says_you_won"),
        ("Uydan chiqmay pul ishlash sirlari shu yerda", "promises_easy_money"),
        ("Бонусни олиш учун картангизни тасдиқланг", "asks_for_card_or_code"),
    ],
)
def test_one_strong_sign_is_enough(text, sign):
    result = check(text)
    assert result.warns and sign in result.signs


def test_weak_signs_warn_only_together_and_in_any_alphabet():
    assert not check("Hammaga tarqating").warns
    for text in (
        "Aytishlaricha suvga dori qo'shilgan, yashirishyapti, hammaga tarqating!",
        "Айтишларича сувга дори қўшилган, яширишяпти, ҳаммага тарқатинг!",
    ):
        result = check(text)
        assert result.warns
        assert result.signs == ("asks_to_forward", "unnamed_source", "says_it_is_hidden")


def test_the_model_warns_alone_only_when_sure_about_a_whole_sentence():
    sentence = "Ertaga shaharda suv berilmaydi"
    assert not check(sentence, 0.79).warns
    sure = check(sentence, np.float64(0.8))
    assert sure.warns is True and sure.model_is_sure is True
    assert sure.warns and sure.signs == () and "style model" in sure.note
    assert not check("Salom", 0.99).warns


def test_the_note_names_the_reasons_and_is_absent_when_there_is_nothing_to_say():
    assert check("Kutubxona yakshanba kuni ishlamaydi.").note is None
    note = check("Hammaga tarqating, buni yashirishyapti!").note
    assert "forward" in note and "hidden" in note and "not whether it is true" in note
    assert find_signs("") == ()
