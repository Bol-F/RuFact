"""Warning signs in an Uzbek message: things rumours and scams ask or claim.

Named rules, so a warning can say why, plus the style model's score when it is very sure. The rules
read the model spelling, so all three alphabets work. The result can only warn: no warning says
nothing about truth, which needs sources.
"""

import re
from dataclasses import dataclass

from rufact_ml.uzbek_script import to_model_spelling

# One strong sign, or two weak ones.
WARNING_AT = 2
# The style model may warn on its own only when it is this sure, and only on a whole sentence.
MODEL_WARNS_AT = 0.8
MODEL_NEEDS_WORDS = 4


@dataclass(frozen=True, slots=True)
class Sign:
    name: str
    weight: int
    meaning: str
    pattern: re.Pattern[str]


def _sign(name: str, weight: int, meaning: str, *patterns: str) -> Sign:
    return Sign(name, weight, meaning, re.compile("|".join(patterns)))


# Patterns are in the model spelling (ö ğ ş ç ʼ), lower case. A sentence end stops a match.
SIGNS = (
    _sign(
        "asks_for_card_or_code", 2, "asks the reader to send a card number, code or password",
        r"\b(?:karta\w* (?:raqam|maʼlumot)\w*|sms[ -]?kod\w*|kodni|kodingizni|parol\w*"
        r"|pin[ -]?kod\w*)\b[^.!?]{0,60}?"
        r"\b(?:yuboring|yozib qoldiring|kiriting|ayting|öqib bering)\b",
        r"\bkarta\w* tasdiqlang\b",
    ),
    _sign(
        "says_you_won", 2, "says the reader has won a prize",
        r"\bsiz(?:ning)?\b[^.!?]{0,60}\b(?:yutdingiz|yutib oldi(?:ngiz)?)\b",
        r"\btabriklaymiz\b[^.!?]{0,80}\byut",
        r"\bğolib deb topil",
        r"\b(?:yutuqni|mukofotni|sovğani) oliş uçun\b",
    ),
    _sign(
        "promises_easy_money", 2, "promises easy money",
        r"\bpul (?:topiş|işlaş) sirlari\b",
        r"\b(?:daromad oliş|pul topiş|pul işlaş)ni (?:xohlaysizmi|istaysizmi)\b",
        r"\bboyib ketiş(?:ning)? sir",
        r"\bsarmoyasiz (?:pul|daromad)\b",
        r"\bbarobar (?:oşiring|köpaytiring)\b",
    ),
    _sign(
        "threatens_if_not_forwarded", 2, "threatens trouble unless the message is sent on",
        r"\b(?:yubormasangiz|jönatmasangiz|tarqatmasangiz)\b",
    ),
    _sign(
        "promises_free_things", 1, "promises free money or goods",
        r"\bbepul\b[^.!?]{0,80}\b(?:tarqat\w*|beril\w*|beryapti|sovğa)\b",
        r"\b(?:davlat|hukumat)\w*\b[^.!?]{0,80}\bsöm\b[^.!?]{0,40}"
        r"\b(?:beryapti|berilyapti|tarqat\w*)",
    ),
    _sign(
        "hurries_the_reader", 1, "hurries the reader",
        r"\b(?:şoşil\w*|tezroq|tezda|ulgur\w*|hoziroq|zudlik bilan|faqat bugun)\b",
        r"\bjoylar (?:sanoqli|çeklangan)",
    ),
    _sign(
        "asks_to_forward", 1, "asks to forward it",
        r"\b(?:tarqating|ulaşing)\b",
        r"\b(?:hammaga|yaqinlaringizga|döstlaringizga|guruh\w*ga|kişiga|odamga)\b[^.!?]{0,30}"
        r"\b(?:yuboring|yuborsangiz|yetkazing|ayting|jönating)\b",
    ),
    _sign(
        "asks_to_register_or_open_a_link", 1, "asks to open a link or register",
        r"\bhavola(?:ni bosing|ga kiring)\b",
        r"\bröyxatdan öting\b",
        r"https?://|\bt\.me/",
    ),
    _sign(
        "unnamed_source", 1, "cites a source nobody can check",
        r"\b(?:aytişlariça|bir taniş\w*|tanişimning aytişiça|kimdir aytdi|emiş)\b",
    ),
    _sign(
        "says_it_is_hidden", 1, "says something is being hidden",
        r"\b(?:yaşirişyapti|yaşiryapti|yaşirişmoqda|sir tutyapti|sir saqlanyapti|indamayapti)\b",
        r"\b(?:indaşmayapti|heç kim aytmayapti|öçirilişidan oldin)\b",
    ),
    _sign(
        "shock_headline", 1, "opens with a shock word",
        r"\b(?:şok|dahşat|sensatsiya|tezkor xabar)\b",
    ),
    _sign(
        "claims_certainty", 1, "insists it is proven",
        r"\b(?:yuz foiz|isbotlandi|isbotlangan)\b|\b100 ?%",
    ),
)
_BY_NAME = {sign.name: sign for sign in SIGNS}


@dataclass(frozen=True, slots=True)
class Check:
    warns: bool
    signs: tuple[str, ...]
    model_is_sure: bool = False

    @property
    def note(self) -> str | None:
        """For the model that reads the sources. No signs means no note, never "looks fine"."""
        if not self.warns:
            return None
        reasons = [_BY_NAME[name].meaning for name in self.signs]
        if self.model_is_sure:
            reasons.append("reads like the rumours and spam a style model learned from")
        return (
            f"The message has wording common in rumours and scams: it {'; '.join(reasons)}. "
            "This describes the wording, not whether it is true."
        )


def find_signs(text: str) -> tuple[str, ...]:
    spelled = re.sub(r"\s+", " ", to_model_spelling(text)).lower()
    return tuple(sign.name for sign in SIGNS if sign.pattern.search(spelled))


def check(text: str, model_score: float = 0.0) -> Check:
    """`model_score` is the style model's score for the prepared text, when there is a model."""
    signs = find_signs(text)
    # float(): a numpy score would make the answers numpy booleans, which JSON refuses.
    model_is_sure = float(model_score) >= MODEL_WARNS_AT and len(text.split()) >= MODEL_NEEDS_WORDS
    by_signs = sum(_BY_NAME[name].weight for name in signs) >= WARNING_AT
    return Check(by_signs or model_is_sure, signs, model_is_sure)
