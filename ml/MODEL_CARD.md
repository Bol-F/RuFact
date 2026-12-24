# Model card: RuFact wording models

Two text classifiers, one for Russian and one for English, that rate how a text is worded. They do not check facts.

| | Russian model | English model |
| --- | --- | --- |
| Model ID | `tfidf-word-char-logreg-ru-v2` | `tfidf-word-char-logreg-en-v2` |
| Trained and evaluated (UTC) | 2026-10-16, 19:02 | 2026-10-16, 18:57 |
| Training texts | 3,707 | 8,127 |
| Headline accuracy | 80.89% on 157 texts | 65.06% on 1,016 statements |
| Commercial use | Not cleared | Not cleared |
| Files | `ml/artifacts/` | `ml/artifacts/en/` |

There is no Russian or English fallback for Uzbek. The optional Uzbek wording check is a different tool, it is switched
off, and it has no published model. Its state is described in [TRAINING.md](TRAINING.md#uzbek-wording-check).

The records of the measurements are [`artifacts/metrics.json`](artifacts/metrics.json) and
[`artifacts/en/metrics.json`](artifacts/en/metrics.json). The `/model` page of the website reads the same files.

## Use

Intended use:

- a first, educational hint that a text resembles labelled examples of misinformation;
- research and demonstration of a small, reproducible text classifier.

The web application asks for this rating only when the caller wants no source check. The result is then shown as a
rating of wording, without its percentage and without a verdict.

Forbidden use:

- as a fact check, or as proof that a text is true or false;
- as an automatic accusation, a moderation decision or a legal finding;
- on Uzbek text, or on any language other than the one the model was trained on;
- as a measure of the accuracy of the RuFact source check;
- in a commercial product, before the data rights below are cleared.

## Method

Both models have the same design:

1. The text is normalised: Unicode NFKC, single spaces, at most 5,000 characters.
2. TF-IDF features are counted. TF-IDF gives a high weight to a phrase that is frequent in the text and rare in the
   training data. The features are sequences of 1 to 2 words and of 3 to 5 characters.
3. A logistic regression with balanced class weights separates `REAL` from `FAKE`.
4. A second logistic regression, the calibrator, turns the score into a probability. The label is `FAKE` at 0.5 or more.

| Setting | Russian | English |
| --- | --- | --- |
| Word features, at most | 60,000 | 40,000 |
| Character features, at most | 100,000 | 60,000 |
| Weight of word and character features | 1.0 and 0.6 | 1.0 and 0.6 |
| Regularisation `C` of the classifier | 2.0, fixed | 0.25, chosen on validation data from 0.25, 1 and 4 |
| Calibration data | The 157 external texts | Predictions for training texts by models that did not see them |
| Random seed | `20260929` | `20261012` |

The service also returns the phrases that contributed most to the label. They explain the decision of the model. They
do not show that the highlighted phrase is true or false.

## Russian model

### Data

| Part | Texts | `REAL` | `FAKE` | Source |
| --- | ---: | ---: | ---: | --- |
| Core | 2,039 | 986 | 1,053 | Russian part of KazFakeCorpus, 2,106 rows before 67 exact duplicates were removed |
| Added satire | 834 | 0 | 834 | Panorama collection from the Taiga corpus |
| Added news | 834 | 834 | 0 | Sample of Lenta articles from the Taiga corpus, chosen by a fixed seed from 36,445 |
| Training total | 3,707 | 1,820 | 1,887 | |
| External evaluation | 157 | 76 | 81 | Fact-checked misinformation and real news from Kazakhstan, KazFakeCorpus |

The core `REAL` texts are official and news publications. The core `FAKE` texts are mostly synthetic. The added pair
contrasts satire with news reporting, so the model also learns genre and source.

### Rights and licences

- **KazFakeCorpus**: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), pinned to commit
  `bd9bdd36d1171f0031cc448c808ebee6ecacd6d0`. Dataset authors: Zhanar Lamasheva, Anargul Nekessova, Mansiya
  Kantureyeva, Madina Sambetbayeva, Mira Kaldarova and Aksaule Nazymkhan. See their
  [paper](https://doi.org/10.3390/bdcc10060183) and
  [dataset repository](https://github.com/Anargul-Aimuratovna/news-veracity-corpus). RuFact normalised the texts,
  removed duplicates and trained a model on them.
- **Taiga** (Panorama and Lenta): [personal and research use](https://tatianashavrina.github.io/taiga_site/downloads).
- A commercial release needs a separate review of these rights. Retraining does not grant new rights.
- The downloaded texts are not in Git. No text from users of the site is used for training.

### Protocol and leakage control

Leakage means that a model sees its test data, or a near copy of it, during training.

- Exact duplicates are removed after normalisation. The same text with two different labels stops the training.
- A `REAL` and a `FAKE` text with the same source number stay in the same fold of the cross-validation. Groups joined by
  a duplicate text are merged: 1,053 pairs become 986 groups.
- Training stops when the core data, the satire and the external set share a text. Lenta articles that repeat any of
  them are skipped.
- The external set does not train the classifier. It is used for calibration only.
- **Headline measurement**: five-fold evaluation on the external set. For each fold, the calibration strength is chosen
  and fitted on the other four folds. Every one of the 157 predictions comes from a calibrator that did not see that
  text.
- The calibrator that is published is then fitted on all 157 texts.

### Results

Measured on 2026-10-16 on 157 external texts:

| Metric | Value | 95% interval |
| --- | ---: | ---: |
| Accuracy | 80.89% | 74.52–86.62% |
| Macro F1 (mean F1 of both classes) | 80.88% | 74.44–86.62% |
| Precision / recall, `FAKE` | 84.93% / 76.54% | |
| Precision / recall, `REAL` | 77.38% / 85.53% | |
| ROC AUC | 0.8900 | |
| Brier score, lower is better | 0.1382 | |
| Log loss, lower is better | 0.4332 | |

| | Predicted `REAL` | Predicted `FAKE` |
| --- | ---: | ---: |
| Labelled `REAL` | 65 | 11 |
| Labelled `FAKE` | 19 | 62 |

The intervals come from 2,000 bootstrap samples (repeated random draws from the test set).

Cross-validation inside the core data gives 99.75% accuracy on 2,039 texts. This number is not a quality claim. It is
high because official news and synthetic fakes are easy to tell apart.

### Limitations

- The external set is small and covers Kazakhstan. Its labels are fully tied to the source of the text, so the score may
  partly measure the source and not the misinformation.
- The set was used for earlier comparisons of models. It is not a new, untouched test.
- A stronger claim needs a new Russian test set with balanced sources, a later time period and independent labels. Such
  a set does not exist yet.

## English model

### Data

The model uses [LIAR v1.0 (ACL 2017)](https://aclanthology.org/P17-2067/): short statements, mostly about US politics from
2007 to 2016, with fact-check labels.

| Split | Original rows | `half-true` left out | Used | `REAL` | `FAKE` |
| --- | ---: | ---: | ---: | ---: | ---: |
| Training | 10,269 | 2,123 | 8,127 | 3,644 | 4,483 |
| Validation | 1,284 | 248 | 1,036 | 420 | 616 |
| Test | 1,283 | 267 | 1,016 | 460 | 556 |

- `true` and `mostly-true` become `REAL`. `false`, `barely-true` and `pants-fire` become `FAKE`.
- `half-true` is left out, because neither label would be right.
- The model sees only the statement. The speaker, party, subject, context, earlier ratings and row ID are not used.

### Rights and licences

- The original release allows research use only, and the original sources keep their copyright.
- The data is not cleared for commercial use. Commercial use needs permission or other training data.
- The downloaded archive is not in Git. Its address and checksum are in [TRAINING.md](TRAINING.md#data-sources).

### Protocol and leakage control

- Texts are compared after normalisation and without letter case. Test statements have priority over validation, and
  validation over training.
- From the training split, 9 rows that repeat test or validation statements, 8 duplicates and 2 rows with conflicting
  labels are removed. After that, the splits share no identical text.
- Calibration uses only training data: five folds, and in each fold the vocabulary, the weights and the classifier are
  built again without the held-out part.
- The validation split only selects `C`, by macro F1 after calibration. The threshold stays at 0.5.
- The test split is evaluated once, after the selection. It is not used for training, selection, calibration or the
  threshold.

### Results

Measured on 2026-10-16 on 1,016 test statements:

| Metric | Value | 95% interval |
| --- | ---: | ---: |
| Accuracy | 65.06% | 62.11–67.91% |
| Accuracy of always answering `FAKE` | 54.72% | |
| Macro F1 | 63.94% | 60.92–66.81% |
| Precision / recall, `FAKE` | 65.73% / 75.54% | |
| Precision / recall, `REAL` | 63.93% / 52.39% | |
| ROC AUC | 0.6984 | |
| Brier score, lower is better | 0.2178 | |
| Log loss, lower is better | 0.6249 | |

| | Predicted `REAL` | Predicted `FAKE` |
| --- | ---: | ---: |
| Labelled `REAL` | 241 | 219 |
| Labelled `FAKE` | 136 | 420 |

The model misses 136 of 556 `FAKE` statements and wrongly flags 219 of 460 `REAL` statements. Without calibration it
reaches 63.78% accuracy and 63.61% macro F1 on the same statements.

### Limitations

- The data is old and narrow. It does not represent current news, news from the United Kingdom, medical claims or full
  articles.
- The public test split was already used for the first version of the model. This is a repeated benchmark, not a new
  blind test.
- Paraphrases, shared speakers and shared topics may remain between the splits. The official split is random. It does
  not separate speakers or time periods.
- Partly true statements were left out, so the scores say nothing about them.

## Limitations of both models

- The models do not search for evidence. A calm false claim can look `REAL`, and a true warning, a forecast or an
  emotional report can look `FAKE`.
- New topics, new sources and paraphrases, also deliberate ones, can pass or mislead the learned patterns.
- The confidence was calibrated on the data above. It can be wrong on other data, and it is not the probability that a
  claim is true.
- Two labels cannot describe satire, opinion, partly true claims or claims that nobody can check.
- The scores do not apply to another language, to Uzbek or to the source check. The source check is measured separately
  in [docs/EVALUATION.md](../docs/EVALUATION.md).

## Reproduction

```bash
uv sync --project ml
npm run train:ml
npm run train:ml:en
npm run test:ml
```

The commands download pinned data, repeat the evaluation and replace the model, its metrics and its manifest. Data
sources, the retraining records and the checks of file integrity are in [TRAINING.md](TRAINING.md). How the service
loads and serves the models is in [README.md](README.md).
