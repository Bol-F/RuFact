# Training record and dataset research

How the wording models were trained, which data was accepted or rejected and why, how a run is reproduced, and the state
of the Uzbek wording check. Quality, rights and limitations of the published models are in
[MODEL_CARD.md](MODEL_CARD.md).

## Train a model

Run from the repository root:

1. `uv sync --project ml` installs the locked dependencies. The Russian data also needs `bsdtar` (package
   `libarchive-tools`) to open a RAR archive.
2. `npm run train:ml` trains the Russian model, `npm run train:ml:en` the English one. Each command downloads the pinned
   files that are missing in `ml/data/raw/`, evaluates the model, and replaces `model.joblib`, `metrics.json` and
   `artifact-manifest.json`. One command never touches the files of the other model. To download the data again, run
   `uv run --project ml rufact-train --force-download` or `uv run --project ml rufact-train-en --force-download`.
3. `npm run test:ml` checks the new files.

The website imports both `metrics.json` files (`src/modules/model-info/domain/model-quality.ts`). A change of their
format can break the website build.

## Data sources

The addresses and checksums are pinned in `ml/src/rufact_ml/training.py` and `ml/src/rufact_ml/english_training.py`. A
download with another checksum stops the training. Raw data is not in Git.

| File | Use | SHA-256 |
| --- | --- | --- |
| KazFakeCorpus, main export | Russian training | `aa632a5e2f17389d0eba55823d8bc9b625e7572ac74101f99a67dcb5d24bad3f` |
| KazFakeCorpus, external set | Russian evaluation and calibration | `38ef928eaab90188013f9cc2ec9432f5d28b680491885a40837aa666f000b2b0` |
| Taiga `Fake_news.rar` | Russian training, satire | `5a522a810548fd31a0e96f678da0195a036ed78efbed09dcf4bd28572736633d` |
| Taiga `Lenta.db.zip` | Russian training, news | `3db0f1ac1ff2dbfa30b41a511473d369278411a2aa5d6478ea49ef6347cb53c0` |
| [LIAR v1.0](https://sites.cs.ucsb.edu/~william/data/liar_dataset.zip) | English model | `611c1addad919743dde15822b87a60bfb760d8f85597f25289e34621800654c7` |

## Dataset research (2026-10-02)

The goal was more Russian training data for the same task: one text in, one style label out. Candidates were checked for
task fit, access, licence, size, and overlap with the texts already used.

**Selected**: 834 satire texts and 834 news articles from Taiga (personal and research use). The news sample has the same
size as the satire, so that the addition does not bring only one class. No added text equals a core or evaluation text.
The training set grew from 2,039 to 3,707 texts.

**Rejected**:

| Dataset | Size | Terms | Reason |
| --- | --- | --- | --- |
| [RuFacts](https://huggingface.co/datasets/akozlova/RuFacts) | 6,236 labelled rows | CC BY 4.0 | Compares a claim with a second text. The model receives only one text |
| [SWARM](https://huggingface.co/datasets/manueltonneau/SWARM) | 2,183 documents, 248 from Russian queries | Gated, research only | Labels support for a given narrative, not the truth or style of a text |
| [EUvsDisinfo](https://zenodo.org/records/10514307) | About 5,825 Russian articles | CC BY-SA 4.0, metadata only | Publishes addresses, not texts, for copyright reasons. The classes are unbalanced and tied to outlets |
| [Fakespeak-RUS](https://doi.org/10.1515/lingvan-2024-0198) | 370 articles | Not recorded | Too small; described as better suited to qualitative research |

**Comparison of Russian candidates**, all measured on the same 157 external texts:

| Candidate | Training texts | Accuracy | Macro F1 |
| --- | ---: | ---: | ---: |
| First version, word features | 2,039 | 71.97% | 71.95% |
| Satire added, word features | 2,873 | 86.62% | 86.62% |
| Satire added, word and character features | 2,873 | 89.81% | 89.80% |
| Satire and news added, word and character features (selected) | 3,707 | 80.89% | 80.88% |

The satire-only candidates score higher but were rejected. In trials they flagged many ordinary announcements as `FAKE`.

## Retraining of the Russian model (2026-10-16)

The protocol was fixed before the run: the same data, features, classifier settings, calibration candidates (`C` of 1, 10
and 100) and seed (`20260929`). No parameter was chosen from the results of the run. The purpose was stricter leakage
control and a verifiable record, not a better score.

| 157 external texts | Before | After |
| --- | ---: | ---: |
| Accuracy | 80.8917% | 80.8917% |
| Macro F1 | 80.8847% | 80.8847% |
| Precision / recall, `FAKE` | 84.9315% / 76.5432% | 84.9315% / 76.5432% |
| Brier score | 0.138155 | 0.138155 |
| Log loss | 0.433156 | 0.433156 |

The run changed the following:

- Source pairs that are connected by duplicate texts are merged into one group (1,053 pairs, 986 groups).
- Conflicting labels in the core data, and unknown labels, empty texts or empty source names in the external set, stop the
  training.
- News articles are read in batches of 200. The 834 selected texts and their order are identical to the earlier code.
- `metrics.json` records the seed, the package versions, and a SHA-256 of the ordered texts and labels:
  - training: `f68f42d1a663c230a8af4d30695e09ecda8986804c48348f5532050d93b4066a`;
  - external: `3cf8e0b8f25b7a4560c4dd8e4ae8ee5cb58e9ffeab2746e4f40e99681a34cc61`.

## Retraining of the English model (2026-10-16)

The data, label mapping and duplicate rules stayed the same. The calibration and selection protocol was new and was fixed
before the test run:

1. For each `C` of 0.25, 1 and 4, train five folds on the training split only, and build the features again in every fold.
2. Fit the calibrator on the 8,127 predictions for texts that the fold's model did not see. Then fit the classifier on
   all training statements.
3. Select `C` by macro F1 after calibration on the 1,036 validation statements. The threshold is 0.5, and a tie goes to
   the lower `C`. The run selected 0.25.
4. Evaluate the test split once.

| 1,016 test statements | First version (2026-10-12) | Second version (2026-10-16) |
| --- | ---: | ---: |
| Accuracy | 63.8780% | 65.0591% |
| 95% interval of accuracy | 61.0236–66.6339% | 62.1063–67.9134% |
| Macro F1 | 61.8362% | 63.9398% |
| Precision, `FAKE` | 63.5971% | 65.7277% |
| Recall, `FAKE` | 79.4964% | 75.5396% |
| Recall, `REAL` | 45.0000% | 52.3913% |
| ROC AUC | 0.698287 | 0.698436 |
| Brier score | 0.219132 | 0.217787 |
| Log loss | 0.627307 | 0.624930 |

Accuracy rose by 1.18 percentage points and recall of `FAKE` fell by 3.96. The intervals overlap, so this is not proof of
a real improvement. The test split had been used for the first version already.

## Artifact integrity

Each model is stored with `artifact-manifest.json`. It holds the file name, size, SHA-256, model version and scikit-learn
version (1.9.1 for both models). The service refuses to start when:

- the checksum, size, name, language or version does not match the manifest;
- a checksum given in the settings differs from the manifest;
- the installed scikit-learn is not the version that wrote the file.

A `joblib` file can run code when it is loaded. The checksum is therefore compared before loading. It protects against a
damaged or exchanged model file, not against somebody who can change the manifest too.

## Uzbek wording check

**State**: a second draft, connected to the application and switched off. It reads wording only and never says that a text
is true. It has not been tested on real fact-checked rumours. The site works without it.

### Design

| Part | File in `ml/src/rufact_ml/` | Purpose |
| --- | --- | --- |
| Spelling | `uzbek_script.py` | Turns Cyrillic, present Latin and the new Latin alphabet (law signed on 21 October 2026) into the new one. Arabic script is not supported |
| Named signs | `uzbek_signs.py` | Twelve rules, such as asking for a card code, announcing a prize, or threatening trouble unless a message is forwarded. One strong or two weak signs warn |
| Style model | `uzbek_training.py` | The features and classifier of the Russian model. It warns alone only at a score of 0.8 or more on at least four words |
| Service | `uzbek_check.py`, `main.py` | `POST /uz-check`. Without a model file only the signs work |

The web application sends an Uzbek text to the check while it searches for sources. A warning reaches the judge model as
fixed English phrases, marked as advice about wording and not as evidence. Only an exact quotation from a source can
support or contradict a claim. No warning, an error or 2.5 seconds without an answer changes nothing.

### Data

| Texts | Source and size | Terms |
| --- | --- | --- |
| Invented rumours and ordinary posts | `ml/data/synthetic/uzbek_examples*.txt`: 476 and 271, written by an AI agent | In Git |
| Real news as ordinary writing | [Uzbek news set](https://zenodo.org/records/7677431), 512,750 articles; 7,200 short examples built, 600 used for training | CC BY 4.0; author: Kuriyozov |
| Spam and normal messages | [uzbek_spam_dataset](https://huggingface.co/datasets/sukhrobnurali/uzbek_spam_dataset), machine-written: 906 and 894 for training, 200 for testing | MIT |
| App reviews as casual writing | [uzbek-sentiment-analysis](https://huggingface.co/datasets/elmurod1202/uzbek-sentiment-analysis): 600 for training, 1,271 for testing | Free to use, cite Kuriyozov et al. 2019; no formal licence |
| True and false claims | [UzFact](https://data.mendeley.com/datasets/39bgpckft3), 1,500 claims, never used to train this check | CC BY 4.0 |

[Factchecknet.uz](https://factchecknet.uz/) (about 500 articles, not all about false claims) is the only known archive of
real fact-checks in Uzbek. All rights are reserved, so it is not used without permission. If permission is given, the
verdicts `feyk` and `yolg'on` count as false and `haqiqat` as true; half-truths, manipulation, technical errors and
articles without a verdict are left out. No text from users of the site is used for training.

To build the examples and train the draft, put the downloads in `ml/data/raw/`: `uzbek_news/Uzbek_News_Dataset.zip`,
`uzbek_spam/train.jsonl` and `test.jsonl`, `uzbek_reviews/UZ_positive.txt` and `UZ_negative.txt`. Then run from the
repository root:

```bash
uv run --project ml python -m rufact_ml.uzbek_news --zip ml/data/raw/uzbek_news/Uzbek_News_Dataset.zip --out ml/data/raw/uzbek_built/news-examples.jsonl
uv run --project ml python -m rufact_ml.uzbek_training
```

The model and its metrics are written to `ml/data/raw/uzbek_built/`, which is not in Git.

### Risks

- The model learns style. If real texts were long articles and false ones short posts, it would learn the length. Real
  news is therefore cut to a headline or one to three sentences, and names of news sites and credits are removed.
- 48% of the news examples are headlines without a final period. The final period is removed from every text.
- There are few real false examples. Invented texts flatter a score, so they do not count as proof of quality.

### Measurements (2026-12-20)

Share of texts with a warning. None of the texts were used for training.

| Texts | Should it warn? | Warned |
| --- | --- | ---: |
| 93 spam messages, machine-written | yes | 92% (13% by the signs alone) |
| 94 normal messages | no | 0% |
| 1,271 app reviews | no | 0.2% |
| 6,600 news examples | no | 0.15% |
| 8 loud and 6 calm invented rumours, fixed set | yes | 8 and 3 texts |
| 8 loud and 8 calm ordinary posts, fixed set | no | 0 texts |
| Invented rumours on a topic never seen | yes | 38% |
| Invented ordinary posts on a topic never seen | no | 1.5% |
| 18 false and 22 true calm sentences from `data/eval/claims.v1.jsonl` | cannot know | 0 texts |
| 1,499 readable UzFact claims | cannot know | 0 texts |

These numbers are optimistic. The spam test comes from the same generator as the spam training data. The fixed set and
the invented examples have the same author, and some examples were written after the first draft failed on that set. The
limit of 0.8 was chosen while looking at these results: the first draft, with a limit of 0.5, had warned about 30% of the
normal messages. The check cannot detect a calm false claim.

Other tests of the same day:

- **Connection**, with the real service and stand-ins for the search and the judge: a scam message in Latin and in
  Cyrillic reached the judge with its warning. An ordinary Uzbek sentence and a Russian text did not.
- **Effect on the judge** (`gemini-3.5-flash-lite`, one run, ten loud sentences, six true and four false): in the eight
  pairs where both calls answered, the verdict was the same with and without the warning. The judge mentioned the wording
  in 2 of 9 answers with the warning and in 0 of 8 without. True sentences in a loud text stayed "not confirmed" as a
  whole, with or without it.
- **Cost**: about 9 ms for a check on a local computer.
- **True or false from wording alone**: a separate model trained on UzFact claims was right on 66.9% of 999 unseen
  UzFact claims and on 57.5% of 40 other claims, where guessing gives 50%. It called 41% of the true claims false. Such a
  model is therefore not used. The script of this trial is not in the repository.
- **Full source check** of 20 UzFact claims: two wrong answers, both accepting a false year. This led to the year rule of
  the source check, which now applies to all languages; see [docs/VERIFICATION.md](../docs/VERIFICATION.md).

### Open steps

None of these steps is done:

1. Correct the signs that also fire on ordinary news: plain links, `tezkor xabar`, `ulashing`, `tezda`, `aytishlaricha`
   and `100%`. Add an exception for scam texts quoted in official warnings.
2. Obtain permission for the Factchecknet.uz fact-checks, or another set of real rumours, and a test set of real scam
   messages without personal data. Measure on them.
3. Credit the data sources on the `/model` page and correct its statement that no model rates Uzbek wording.
4. Decide on publication. Two conditions apply: the model beats always giving the more frequent answer on real claims it
   has not seen, and the full source check gains no wrong verdict from the warning.
5. Consider running the signs inside the web application, because a sleeping ML service answers too late.

To switch the check on after these steps:

1. Put the model file in `ml/artifacts/uz/`. It must be built with the scikit-learn version of the service. It has no
   manifest or checksum, and a file that cannot be loaded stops the service from starting.
2. Set `RUFACT_UZ_MODEL_PATH` in the ML service, for example `/app/artifacts/uz/model.joblib` in the Docker image.
3. Set `UZBEK_STYLE_CHECK=true` in the web application and deploy both; see [docs/OPERATIONS.md](../docs/OPERATIONS.md).
