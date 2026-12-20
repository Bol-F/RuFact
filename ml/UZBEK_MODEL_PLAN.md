# Uzbek model: plan

Status on 2026-12-20: a first draft model is trained on invented rumours. It reads writing style only and
is **not good enough to connect to the site** (results below). Nothing is connected.

## What the owner asked for

1. Tavily finds official sources.
2. An Uzbek model gives its opinion about the text.
3. Gemini weighs the sources and that opinion and decides.

Alphabets: Cyrillic, today's Latin and the new Latin (ö ğ ş ç, law signed on 21 October 2026,
[Daryo](https://daryo.uz/en/2026/10/22/mirziyoyev-signs-law-revising-uzbekistans-latin-alphabet-with-textbook-rollout-from-2027/)).
No Arabic script.

## Design

| Step | What happens |
| --- | --- |
| Spelling | `rufact_ml/uzbek_script.py` turns all three alphabets into the new Latin one, so one model serves all three |
| Model | Word and character TF-IDF with calibrated logistic regression, like the Russian and English ones. Trained on this computer, served by the same model server, free |
| Opinion | Sent to Gemini as a weak note about writing style ("reads like a rumour" or "reads like news"), never as a verdict |
| Decision | Unchanged rule: a claim is supported or contradicted only with an exact quote from a source. The note alone cannot change a verdict |

A style note can still push Gemini the wrong way, for example on a true claim written casually. So the
full check is measured with and without the note, and the note ships only if it does not add a wrong
verdict.

## Data

| Side | Source | Size | Terms |
| --- | --- | --- | --- |
| False claims | [Factchecknet.uz](https://factchecknet.uz/) fact-checks | About 500 articles in the fact-check section (58 pages of 9), not all of them false | "All rights reserved": ask first |
| Real news | [Uzbek news set, Kuriyozov](https://zenodo.org/records/7677431) | 512,750 articles from 9 sites, `Uzbek_News_Dataset.zip`, 564.3 MB | CC BY 4.0: credit the author |
| Invented rumours and casual posts | `data/synthetic/uzbek_examples.txt`, written by the coding agent | 392 rumour-style, 172 ordinary | Invented; in git, so public once pushed |

Factchecknet.uz verdicts: feyk and yolg'on count as false, haqiqat as true. Half-truths, manipulation,
technical errors and articles without a verdict are left out.

## Main risks

- **The model learns style, not truth.** If real examples are long news articles and false ones are
  short posts, it learns the difference between those. Real examples are therefore cut to claim
  length, casual true posts are added, and testing uses only real fact-checked claims it never saw.
- **Headlines have no final period.** 48% of the news examples are headlines. Training will have to
  treat end punctuation the same on both sides, or the model will learn it as a give-away.
- **Few real false examples.** A few hundred, against about 3,700 texts for the Russian model. It may
  turn out too weak to use.
- **Synthetic data flatters the score.** The Russian model scores 99.8% on data like its training set
  and 81% on outside texts. Synthetic examples are never used for measuring.

No user text from the site is used for training.

## Real-news examples

```
cd ml
python -m rufact_ml.uzbek_news --zip data/raw/uzbek_news/Uzbek_News_Dataset.zip \
    --out data/raw/uzbek_built/news-examples.jsonl
```

600 examples from each of 12 categories (photo galleries, recipes and lifestyle are left out). Each is
a headline or the first one to three sentences, in the new alphabet. Removed: the news site's name,
other outlets' names, links, "subscribe" lines, "reported by" endings, questions and titles of legal
acts. `ml/data/raw/` is not in git. These are published news, not checked facts.

## First draft model

```
cd ml
python -m rufact_ml.uzbek_training
```

Trained on 392 invented rumour-style lines, 172 invented ordinary posts and 600 news examples. The model
file and its numbers go to `data/raw/uzbek_built/` (not in git).

| Measured on | Result | What it means |
| --- | --- | --- |
| Invented rumours, topic never seen in training | 94% flagged | Flattering: same writer, same habits |
| Invented ordinary posts, topic never seen | 20% flagged | 1 in 5 ordinary posts looks like a rumour to it |
| 6,600 news examples never seen | 1.3% flagged | It knows news style well |
| 18 false and 22 true calm sentences from `data/eval` | 0 flagged of either | It cannot tell true from false |

Probes: a made-up "free bicycles, hurry, forward to everyone" scores 0.96 in Latin and in Cyrillic. An
ordinary weather warning starting with "Diqqat!" scores 0.69 (wrong). The calm false "the metro is now
completely free" scores 0.32 (passes). Its strongest rumour words include everyday ones (bir, odam, bu,
bor), so part of what it learned is how the examples were written.

Recommendation: do not connect it. Gemini already reads the text itself, so a note this rough is more
likely to mislead than to help. Real fact-checked rumours are needed to train and to test it properly.

## Steps

| # | Step | Needs from the owner |
| --- | --- | --- |
| 1 | Spelling converter with tests | Nothing (done) |
| 2 | Permission for the fact-checks | Send the email below |
| 3 | Download the news set | Nothing (done) |
| 4 | Build the data, train, measure | Draft done with invented rumours; a real measurement waits for step 2 |
| 5 | Connect to the model server and the Gemini prompt; update the model page, with credit for the news set | A separate yes: this changes the backend |
| 6 | Publish | A separate yes to push |

The model ships only if it beats always guessing the commoner answer on the held-out real claims, and
step 5's measurement shows no new wrong verdicts.

## Email to send to info@factchecknet.uz

> **Mavzu:** Faktchek materiallaringizdan foydalanishga ruxsat so'rovi
>
> Assalomu alaykum!
>
> Men RuFact (https://rufact.vercel.app) loyihasini yuritaman: u matnni internetdagi manbalar bilan
> solishtiradi. O'zbek tilidagi yolg'on xabarlarni aniqlash uchun kichik model o'qitmoqchiman.
> Faktchek materiallaringizdan tekshirilgan da'vo, hukm, sana va havolani to'plashga ruxsat so'rayman.
>
> Ma'lumot faqat modelni o'qitish va sinash uchun ishlatiladi, qayta e'lon qilinmaydi va
> Factchecknet.uz manba sifatida ko'rsatiladi. Saytda ixtiyoriy pullik tariflar bo'lishi mumkin.
> Qulay bo'lsa, ma'lumotni fayl ko'rinishida o'zingiz yuborishingiz ham mumkin.
>
> Hurmat bilan,
> [ismingiz]

In English: I run RuFact, which compares a text with sources on the internet. I want to train a small
model to spot false news in Uzbek and ask permission to collect each checked claim, verdict, date and
link from your fact-checks. The data is used only to train and test the model, is not republished, and
credits Factchecknet.uz. The site may have optional paid plans. You are welcome to send the data as a
file instead.
