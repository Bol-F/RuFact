# Uzbek model: plan

Status on 2026-12-20: a second draft warns about rumour and scam wording, or stays silent. It reads
writing only, never truth, and has not met a real fact-checked rumour (results below). It is wired to
the analyzer behind `UZBEK_STYLE_CHECK`, which is off: tested on this computer, not deployed.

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
| Signs | `rufact_ml/uzbek_signs.py`: named warning signs (asks for a card code, says you won, threatens unless forwarded, ...). One strong or two weak ones warn |
| Opinion | Warn or nothing. The model may warn on its own only at a score of 0.8 or more on four or more words. It never says "true" or "news". A warning goes to Gemini with its reasons, as a note about wording |
| Decision | Unchanged rule: a claim is supported or contradicted only with an exact quote from a source. The note alone cannot change a verdict |

A style note can still push Gemini the wrong way, for example on a true claim written casually. So the
full check is measured with and without the note, and the note ships only if it does not add a wrong
verdict.

## Data

| Side | Source | Size | Terms |
| --- | --- | --- | --- |
| False claims | [Factchecknet.uz](https://factchecknet.uz/) fact-checks | About 500 articles in the fact-check section (58 pages of 9), not all of them false | "All rights reserved": ask first |
| Real news | [Uzbek news set, Kuriyozov](https://zenodo.org/records/7677431) | 512,750 articles from 9 sites, `Uzbek_News_Dataset.zip`, 564.3 MB | CC BY 4.0: credit the author |
| Invented rumours and casual posts | `data/synthetic/uzbek_examples*.txt`, written by the coding agent | 476 rumour-style, 271 ordinary | Invented; in git, so public once pushed |
| Spam and normal messages | [sukhrobnurali/uzbek_spam_dataset](https://huggingface.co/datasets/sukhrobnurali/uzbek_spam_dataset), machine-written | 906 spam and 894 normal to train, 200 to test | MIT |
| Casual real writing | [elmurod1202/uzbek-sentiment-analysis](https://huggingface.co/datasets/elmurod1202/uzbek-sentiment-analysis), app reviews | 600 to train, about 1,270 to test | "Feel free to use", cite Kuriyozov et al. 2019; no formal licence |
| True and false claims | [UzFact](https://data.mendeley.com/datasets/39bgpckft3) | 1,500, test only, never trained on | CC BY 4.0 |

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

## Second draft

```
cd ml
python -m rufact_ml.uzbek_training
```

It reads the news examples, `data/raw/uzbek_spam/{train,test}.jsonl` and
`data/raw/uzbek_reviews/UZ_{positive,negative}.txt`, none of which are in git. The model file and its
numbers go to `data/raw/uzbek_built/`. Stand-in links and contacts in the spam set are removed, so the
model cannot learn them as give-aways.

Share of texts warned about. None of these texts were trained on. "Before" is the first draft, which
flagged at a score of 0.5.

| Texts | Should it warn? | Before | Now |
| --- | --- | --- | --- |
| 93 spam messages (machine-written) | yes | 42% | 92% (13% by the signs alone) |
| 94 normal chat messages | no | 30% | 0% |
| 1,271 real app reviews | no | 15% | 0.2% |
| 6,600 news examples | no | 1.3% | 0.15% |
| 8 loud made-up rumours (fixed set) | yes | 8 | 8 |
| 6 calm made-up rumours (fixed set) | yes | 4 | 3 |
| 8 loud ordinary posts (fixed set) | no | 3 | 0 |
| 8 calm ordinary posts (fixed set) | no | 1 | 0 |
| Invented rumours, topic never seen | yes | 94% | 38% |
| Invented ordinary posts, topic never seen | no | 20% | 1.5% |
| 18 false and 22 true calm sentences from `data/eval` | it cannot know | 0 and 0 | 0 and 0 |
| 1,499 UzFact claims: true, false and unproven | it cannot know | 23 | 0 |

How far to trust these numbers:

- The spam test messages come from the same generator as the spam it trained on. Real scams will differ.
- The fixed set (`data/synthetic/uzbek_challenge.txt`) and the examples have the same author, and the
  second example file was written after seeing the first draft's mistakes on that set.
- The 0.8 score was chosen while looking at these results.
- The new draft is much quieter. That is why it catches fewer rumours on new topics (38%).
- It does not catch a calmly written false claim. Only sources can.

UzFact (`data/raw/uzfact/`, downloaded by hand because Mendeley refuses a direct download) has one
unreadable line out of 1,500. The check warned on none of the rest: it raises no false alarm on calm
claims, and it cannot tell the false ones from the true ones.

## Connection to the analyzer

With `UZBEK_STYLE_CHECK=true` and `ML_API_URL` set, an Uzbek check asks our model server's
`POST /uz-check` while Tavily searches. A warning reaches Gemini as fixed English phrases, marked as
being about wording and not evidence. No warning, a failure or a 2.5 s timeout changes nothing. The
server loads the style model only from `RUFACT_UZ_MODEL_PATH`; without it the named signs still work.
The bot uses the same path. Details: `docs/BACKEND_AND_ML.md`.

Tested on this computer on 2026-12-20 with the real model server and stand-ins for Tavily and Gemini:
a scam message in Latin and in Cyrillic reached the Gemini prompt with its warning, an ordinary
sentence did not, and a Russian one never reached the check.

## Test with the real Tavily and Gemini (2026-12-20)

`gemini-3.5-flash-lite`, one run each, small samples: a smoke test, not accuracy.

Ten loud sentences (six true facts, four false), each judged without and with the warning on the same
search results. In the eight pairs where both calls answered, every verdict was the same. Gemini
mentioned the pushy wording in 2 of 9 answers with the warning and 0 of 8 without. True facts inside
shouting came out `UNSURE` overall (their claim `SUPPORTED`), with or without it.

Twenty UzFact claims (ten true, ten false) through the whole check:

| Result | True claims | False claims |
| --- | --- | --- |
| Right | 5 | 4 |
| Unsure | 4 | 4 |
| Wrong | 0 | 2 |
| No answer | 1 | 0 |

**Both wrong answers accepted a false year** (born "1957" for 1942; building begun "1599" for 1619).

**Fixed the same day, for Uzbek text only:** a claim stays `SUPPORTED` only if every year in it is in a
passage Gemini quoted from a source; otherwise it becomes `UNVERIFIED` and says which year was not
found. Measured by judging one set of real answers to the same twenty claims both ways:

| Twenty UzFact claims | Right | Unsure | Wrong | No answer |
| --- | --- | --- | --- | --- |
| Without the rule | 8 | 9 | 2 | 1 |
| With the rule | 7 | 12 | 0 | 1 |

The one right answer it lost confirmed a birth year (1412) that no returned source contained. The rule
reads only years written as digits: other numbers, names and dates in words can still be wrong.

## Ready to deploy?

- **As a true/false model: no.** A TF-IDF model trained on UzFact's true and false claims is right on
  66.9% of unseen UzFact claims and 57.5% of 40 claims written separately (a coin gives 50%).
- **As a wording warning: it passes its checks**, and it helps little. The model server used 232 MB
  with or without it on this computer, about 9 ms a check.
- To deploy: put the model file in `ml/artifacts/uz/` (it must match the server's scikit-learn), set
  `RUFACT_UZ_MODEL_PATH` on Render and `UZBEK_STYLE_CHECK=true` on Vercel, and push. A file that fails
  to load stops the new server from starting. A sleeping free server answers too late for the 2.5 s
  limit, so that check goes without a warning.

## Steps

| # | Step | Needs from the owner |
| --- | --- | --- |
| 1 | Spelling converter with tests | Nothing (done) |
| 2 | Permission for the fact-checks | Send the email below |
| 3 | Download the news set | Nothing (done) |
| 4 | Build the data, train, measure | Second draft done; a measurement on real rumours waits for step 2 |
| 5 | Connect to the model server and the Gemini prompt | Done and tested with real Gemini, off by default. Still to do: model page with credit for the data |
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
