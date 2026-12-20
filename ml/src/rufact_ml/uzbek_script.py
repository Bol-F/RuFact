"""One spelling for Uzbek written in any of its three alphabets.

The target is the alphabet signed into law on 21 October 2026, which has one letter per sound
(ö ğ ş ç). The tutuq mark becomes U+02BC, which counts as a letter, so TF-IDF does not split a word
at it. The model is trained and asked in this spelling only, so one set of examples serves Cyrillic
and both Latin forms.
"""

import re
import unicodedata

APOSTROPHES = "'‘’ʻʼ`´′"
TUTUQ = "ʼ"

_CYRILLIC = {
    "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "ж": "j", "з": "z", "и": "i", "й": "y",
    "к": "k", "л": "l", "м": "m", "н": "n", "о": "o", "п": "p", "р": "r", "с": "s", "т": "t",
    "у": "u", "ф": "f", "х": "x", "ч": "ç", "ш": "ş", "щ": "ş", "ы": "i", "э": "e", "ё": "yo",
    "ю": "yu", "я": "ya", "ў": "ö", "қ": "q", "ғ": "ğ", "ҳ": "h",
}
_CYRILLIC_VOWELS = frozenset("аоуеиўэёюя")

# Latin spelling drops the y of these two months: sentabr, oktabr.
_MONTHS = re.compile(r"(?i)(?:(?<=сент)|(?<=окт))я(?=бр)")
# Informal accents and the letters of earlier drafts of the new alphabet.
_ACCENTS = str.maketrans("óÓõÕōŌŏŎǵǴḡḠ", "öÖöÖöÖöÖğĞğĞ")
_O_OR_G = re.compile(f"([oOgG])[{APOSTROPHES}]")
_DIGRAPH = re.compile("[sScC][hH]")
_TUTUQ_IN_WORD = re.compile(rf"(?<=[^\W\d_])[{APOSTROPHES}](?=[^\W\d_])")
_QUOTES = re.compile('["«»“”„]')


def _from_cyrillic(text: str) -> str:
    parts: list[str] = []
    for index, char in enumerate(text):
        lower = char.lower()
        before = text[index - 1] if index else ""
        after = text[index + 1] if index + 1 < len(text) else ""
        previous, following = before.lower(), after.lower()
        if lower == "е":
            starts_sound = not previous.isalpha() or previous in _CYRILLIC_VOWELS | {"ъ", "ь"}
            latin = "ye" if starts_sound else "e"
        elif lower == "ц":
            latin = "ts" if previous in _CYRILLIC_VOWELS else "s"
        elif lower == "ъ":
            # Silent before a y vowel, and after ў, о and г, where an apostrophe would read as
            # ö or ğ.
            silent = following in {"е", "ё", "ю", "я"} or previous in {"ў", "о", "г"}
            latin = "" if silent else TUTUQ
        elif lower == "ь":
            latin = "y" if following == "о" else ""
        elif lower == "с" and following == "ҳ":
            latin = "s" + TUTUQ  # two sounds, not ş
        else:
            latin = _CYRILLIC.get(lower)
            if latin is None:
                parts.append(char)
                continue
        if char.isupper() and latin:
            all_capitals = after.isupper() or (not after.isalpha() and before.isupper())
            latin = latin.upper() if all_capitals else latin[0].upper() + latin[1:]
        parts.append(latin)
    return "".join(parts)


def _digraph(match: re.Match[str]) -> str:
    first = match.group()[0]
    letter = "ş" if first in "sS" else "ç"
    return letter.upper() if first.isupper() else letter


def to_model_spelling(text: str) -> str:
    """Return the text with Uzbek written in the new Latin alphabet; other characters stay."""
    text = unicodedata.normalize("NFC", text)
    text = _MONTHS.sub(lambda match: "А" if match.group().isupper() else "а", text)
    text = _from_cyrillic(text).translate(_ACCENTS)
    text = _O_OR_G.sub(lambda match: {"o": "ö", "O": "Ö", "g": "ğ", "G": "Ğ"}[match.group(1)], text)
    text = _DIGRAPH.sub(_digraph, text)
    return _TUTUQ_IN_WORD.sub(TUTUQ, text)


def prepare(text: str) -> str:
    """What the style model reads: one alphabet, without marks that only show a text's origin."""
    text = to_model_spelling(text)
    text = "".join(c for c in text if unicodedata.category(c) not in {"So", "Cf"} and c != "\ufe0f")
    text = _QUOTES.sub("", text).replace("!", " ")  # loudness alone is not a sign
    return re.sub(r"\s+", " ", text).strip().rstrip(".").rstrip()
