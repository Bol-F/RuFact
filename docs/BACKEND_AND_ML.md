# Бэкенд и ML RuFact: руководство для агента

Документ для Codex и других агентов, которые меняют серверную часть RuFact. Он описывает,
как устроены серверные маршруты Next.js, модули `lib/`, поиск источников, языковая
маршрутизация и Python ML-сервис, какие у них контракты и что нельзя ломать.

- Состояние кода: коммит `8f557d3` (декабрь 2026). Ссылки `path:line` верны для него.
  Если строка уехала, ищите по имени символа рядом со ссылкой.
- Каждое утверждение здесь сверено с кодом. Пометка **[не подтверждено]** значит, что
  проверить это без платных вызовов или продакшена нельзя.
- Next.js в этом репозитории 16.3: перед изменением кода читайте
  `node_modules/next/dist/docs/` (см. блок в `AGENTS.md`). Маршруты используют
  route segment config `maxDuration` и `runtime = "nodejs"`; `edge` в Next 16 устарел, а
  код опирается на `node:crypto`, поэтому оставляйте Node.js runtime.
- Подробные контракты уже описаны в других файлах. Этот документ на них ссылается и не
  заменяет их: [`CLAIM_ANALYSIS_CONTRACT.md`](CLAIM_ANALYSIS_CONTRACT.md) (Tavily + Gemini,
  языковые ограничения), [`SECURITY.md`](SECURITY.md), [`DEPLOYMENT.md`](DEPLOYMENT.md),
  [`AI_CHAT.md`](AI_CHAT.md), [`TELEGRAM.md`](TELEGRAM.md), [`SUPPORT.md`](SUPPORT.md),
  [`../ml/README.md`](../ml/README.md), модельные карточки в `ml/`.

## 1. Главное за минуту

1. Приоритет продукта (решение владельца): узбекский, затем английский, затем русский.
   В коде язык интерфейса по умолчанию `uz` (`lib/i18n.ts:7`), и сервер подставляет
   `uz`, если `locale` не передан (`app/api/analyze/route.ts:250`). Список локалей в
   `lib/i18n.ts:3` идёт в порядке `uz, ru, en`; меняя его, помните о приоритете.
2. Маршрут проверки текста выбирается по **языку содержимого**, а не по языку интерфейса:
   - узбекский (латиница и кириллица) → только Tavily → Gemini, без ML и без ML JWT. Исключение —
     выключенная по умолчанию проверка формулировок (раздел 12.6);
   - русский и английский → ML-классификатор, плюс источники, если клиент их запросил;
   - `unknown` (мало текста, другая письменность) → без ML, источники только по запросу;
   - целое арифметическое равенство → точное вычисление, никаких внешних вызовов.
3. Главный вывод для пользователя строит одна функция `getPublicVerdict`
   (`lib/api.ts:79`). Проверка по источникам важнее статистического класса. ML-процент
   никогда не выдаётся за проверенный факт.
4. Когда проверить не удалось, ответ честно говорит об этом: `label: UNSURE`,
   `confidence: 0`, `meta.engine: unavailable`. Ничего не выдумывается.
5. В тестах внешние сервисы (Tavily, Gemini, Telegram, Redis) подменяются. Платные API в
   тестах не вызываются.

## 2. Карта системы

```text
браузер (React) ──POST /api/analyze──▶ Next.js route (Vercel, Node.js)
                 ──POST /api/extract──▶   │  проверки: origin → rate limit → тип → размер → поля
                 ──POST /api/chat─────▶   │
                 ──POST /api/support/stars▶
Telegram ───────POST /api/telegram/webhook▶
                                          ├──▶ FastAPI POST /predict (Docker, Render)  JWT HS256
                                          ├──▶ Tavily POST https://api.tavily.com/search
                                          ├──▶ Gemini generateContent (REST) / AI SDK Google
                                          ├──▶ Upstash Redis REST (лимиты, Telegram, Stars)
                                          └──▶ Telegram Bot API (ответы бота, счета Stars)
```

Браузер обращается только к своему origin. Адрес ML, ключи и JWT живут только на
сервере (`lib/api.ts:823-828`, `docs/SECURITY.md:13-15`). Серверные модули, которые
читают секреты, импортируют `server-only` (`lib/server/gemini-review.ts:1`,
`lib/server/ai-chat.ts:1`, `lib/server/telegram.ts:1`, `lib/server/support.ts:1`).

## 3. Поток проверки текста: от браузера до ответа

### 3.1 Браузер

1. `components/AnalyzerWorkspace.tsx` вызывает `analyzeText` (`lib/api.ts:829`).
2. Флаг `useGemini` клиент считает так: `geminiConfigured || isUzbek`
   (`components/AnalyzerWorkspace.tsx:228`). `geminiConfigured` сервер вычисляет при
   рендере страницы (`app/page.tsx:16`) через `isGeminiReviewConfigured`. Узбекский язык
   клиент определяет тем же детектором, загруженным динамически
   (`components/AnalyzerWorkspace.tsx:33`, `:46`). Это только подсказка: сервер
   определяет язык заново и направляет узбекский в источники в любом случае.
3. Тело запроса: `{ text, useGemini, locale, topic? }` (`lib/api.ts:866-877`). `topic`
   отправляется, только если он не `general`. Клиентский таймаут 32 с (`lib/api.ts:115`).
4. Ответ проходит строгую клиентскую проверку `sanitizeAnalysisResponse`
   (`lib/api.ts:557`) и `sanitizeGeminiReview` (`lib/api.ts:316`). Ответ неверной формы
   становится ошибкой `unavailable`. Review, которую клиент не может проверить, заменяется
   на `{ status: "unavailable", reason: "invalid-response" }` (`lib/api.ts:703-707`), а не
   молча отбрасывается.
5. Компактная история не хранит вывод по источникам: при `geminiReview.status ===
   "complete"` в историю пишется `UNSURE`/`0` (`components/AnalyzerWorkspace.tsx:253-267`),
   чтобы потом не показать статистический `REAL` вместо опровержения.

### 3.2 Маршрут `POST /api/analyze` (`app/api/analyze/route.ts`)

Проверки идут строго в этом порядке:

| Шаг | Где | Ошибка |
| --- | --- | --- |
| same-origin: `Sec-Fetch-Site` только `same-origin`/`same-site`; `Origin`, если есть, должен совпасть с `X-Forwarded-Host` или `Host` | `:60-82`, `:186-188` | 403 |
| лимит `analyze` на клиента | `:190-210` | 503 без защиты, 429 + `Retry-After` |
| `Content-Type: application/json` | `:212-220` | 415 |
| тело не больше 24 000 байт, потоковое чтение | `:222-237` | 413 / 400 |
| поля: `text` строка 1–5000 символов после `trim`; `useGemini` boolean или нет; `topic` из enum; `locale` из `uz/ru/en`, иначе `uz` | `:239-277` | 400 |

Потом маршрут вызывает `resolveAnalysis` (`:281-289`) с двумя зависимостями:
`requestMl` (вызов FastAPI) и `getAssessment` (Tavily → Gemini с интернет-лимитом).
Все ответы идут с `Cache-Control: private, no-store` (`:28`). `maxDuration = 30` (`:30`).

### 3.3 Оркестрация `resolveAnalysis` (`lib/server/analysis-routing.ts:23`)

1. `getCalculationAnalysis` (`lib/api.ts:65`): если весь текст — поддерживаемое
   равенство, сразу возвращается `meta.engine: calculation`. Ни ML, ни Tavily, ни Gemini,
   ни интернет-бюджета (`analysis-routing.ts:28-29`).
2. `detectTextLanguage(text)` (`analysis-routing.ts:30`).
3. `needsSources = isUzbek || useGemini === true` (`:34`);
   `canRunMl = mlConfigured && (язык ru или en)` (`:35`).
4. ML и источники запускаются параллельно через `Promise.all` (`:36-42`). Любое
   исключение превращается в «недоступно», а не в выдуманный результат.
5. Сборка ответа (`:43-62`):
   - ML успешен → его ответ плюс `meta.inputLanguage`;
   - ML не запускался или упал → `label: UNSURE`, `confidence: 0`, `signals: []`,
     `evidence: []`, `meta.engine: unavailable`, `meta.engineVersion`
     `uzbek-source-only-v1` для узбекского или `no-statistical-model` для остальных;
   - если источники запрашивались: `meta.externalSourcesChecked` равен `true` только при
     `status: complete`; к ответу добавляется `geminiReview`;
     `agreesWithPrimary` равен `null`, если любая сторона `UNSURE`, иначе совпадение меток.

### 3.4 Вызов ML (`requestMlPrediction`, `app/api/analyze/route.ts:101`)

- Тело ровно `JSON.stringify({ text, language: "auto" })` (`:107`). Хеш этого же
  байтового представления попадает в JWT, поэтому тело нельзя пересобирать после подписи.
- Заголовки `Authorization: Bearer <JWT>`, `X-Request-ID: <jti>` (`:122-132`).
- Таймаут 8 с и отмена вместе с запросом браузера (`:106`), ответ не больше 128 000 байт
  (`:142-145`).
- Ответ принимается, только если `label` равен `REAL`/`FAKE`, `confidence` в `[0, 1]` и
  `meta.language` равен `ru`/`en` (`isAnalysisPayload`, `:84-99`).
- Любая ошибка (нет секрета, 401, 422, 5xx, таймаут, неверная форма) даёт `ok: false`.
  `resolveAnalysis` не смотрит на код и текст ошибки: пользователь просто видит
  результат без статистического сигнала.

### 3.5 Источники (`getRateLimitedGeminiAssessment`, `app/api/analyze/route.ts:167`)

- Если провайдеры не настроены, `getGeminiAssessment` сразу возвращает
  `not-configured` или `search-not-configured` и бюджет не тратится (`:174-176`,
  `lib/server/gemini-review.ts:54-58`).
- Иначе сначала интернет-лимит: на клиента, затем общий дневной бюджет
  (`lib/server/rate-limit.ts:247-252`). Отказ даёт `search-error` (защита не настроена) или
  `search-rate-limited` (`route.ts:178-180`). ML при этом всё равно отрабатывает.
- Затем `requestAnalysisAssessment` (`lib/server/analysis-search.ts:40`): один поиск
  Tavily, потом одна генерация Gemini. Поиск всегда завершается до Gemini.

## 4. Правила маршрутизации

| Вход (язык содержимого) | ML (FastAPI) | Tavily → Gemini | Язык поиска | Предпочтение узбекских сайтов | `engineVersion` без ML |
| --- | --- | --- | --- | --- | --- |
| Целое равенство (`2+2=5`) | нет | нет | — | — | `arithmetic-v1` (`engine: calculation`) |
| `uz` (латиница/кириллица) | RU/EN — **никогда**; `/uz-check` только при `UZBEK_STYLE_CHECK=true` | **всегда**, даже при `useGemini: false` | `uz` | да | `uzbek-source-only-v1` |
| `ru`, `en` | да, если задан `ML_API_URL` | только при `useGemini: true` | язык текста | нет (только тематические) | `no-statistical-model` |
| `unknown` | нет | только при `useGemini: true` | язык интерфейса | да, если интерфейс `uz` | `no-statistical-model` |

Источники кода: `lib/server/analysis-routing.ts:30-35`, `lib/server/analysis-search.ts:45`,
`lib/server/uzbek-sources.ts:14-16`.

Важные детали:

- **Два детектора языка.** Next.js использует n-граммную модель
  (`lib/text-language.ts`), а FastAPI проверяет язык своей эвристикой
  (`ml/src/rufact_ml/model.py:178`). Если они не согласны, FastAPI отвечает 422
  (`ml/src/rufact_ml/main.py:128-134`), и результат приходит без ML-сигнала. Подстановки
  русской модели вместо узбекской нет нигде.
- **Telegram не вызывает ML совсем.** Проверка в боте — это только
  `getGeminiAssessment(text, locale, …)` (`lib/server/telegram.ts:87`), язык текста
  определяется внутри (`lib/server/gemini-review.ts:51`).
- **AI-чат не вызывает ML.** Предпочтение узбекских сайтов в чате зависит от языка
  интерфейса чата, а не от языка текста (`lib/server/chat-search.ts:4-11`). В
  анализаторе оно зависит от языка текста. Так задумано (см. комментарий в
  `chat-search.ts`), но эту асимметрию легко сломать при рефакторинге.
- В анализаторе `locale` задаёт язык объяснений Gemini
  (`lib/server/gemini-review-core.ts:61-65`), а язык поиска — только для `unknown`
  (`lib/server/analysis-search.ts:45`).

## 5. Языковой детектор

Файлы: `lib/text-language.ts` (классификатор), `lib/text-language-features.ts` (как
читается текст, общий для обучения и распознавания), `lib/text-language-model.ts`
(сгенерированная модель), `scripts/language-model.mjs` (сборка),
`scripts/language-id/training-texts.json` (обучающие тексты).

### 5.1 Как работает

1. `readForLanguage` (`lib/text-language-features.ts:94`) берёт первые 5000 символов,
   сводит варианты апострофа к `'` до NFKC (`:13`, `:95`), превращает `ó/ǵ` в `o'/g'`
   (`:96-98`), вырезает ссылки, e-mail, домены с путём (`:18-22`), хэштеги и @-имена
   (`:25`).
2. Текст делится на предложения. Кириллическая подпись издания под латинским текстом
   («Газета», «Подробнее», «Батафсил ўқинг») не учитывается (`:37-49`, `:111-112`).
   Латинские слова с заглавной буквой внутри кириллического текста считаются названиями
   и не учитываются; латинские фрагменты, которые могут быть узбекским утверждением,
   становятся `uzbekCandidates` и учитываются, только если сами читаются как
   узбекская латиница (`lib/text-language.ts:77-79`).
3. Защитные правила (`lib/text-language.ts:71-72`): меньше 3 латинских и кириллических
   букв, букв других письменностей больше, чем латинских и кириллических, или короткий
   текст (меньше 12 букв), где ни латиница, ни кириллица не набирает 60 % → `unknown`.
4. Мультиномиальный наивный Байес по символьным n-граммам порядка 1–4 с пробелом на
   границах слова (`characterNgrams`, `lib/text-language-features.ts:202`), сглаживание
   `alpha = 0.1` (`lib/text-language.ts:26-42`). Классы: `uz-latin`, `uz-cyrillic`, `ru`,
   `en` (`lib/text-language-features.ts:8`).
5. Сначала все слова выбирают письменность, затем язык внутри письменности определяют
   только слова этой письменности (`lib/text-language.ts:87-91`).
6. Исключение для узбекского текста с английской цитатой: если вышел `en`, но
   кириллических слов не меньше двух, кириллических букв не меньше 0,8 от латинских и эти
   слова читаются как узбекские, результат `uz` (`lib/text-language.ts:96-100`).
7. `uz-latin` и `uz-cyrillic` возвращаются как `uz` (`:101`).

### 5.2 Модель и переобучение

- `lib/text-language-model.ts` генерируется: одна строка-таблица около 281 KB. Руками не
  править. Пересборка: `npm run build:language-model`.
- Параметры сборки: `MAX_ORDER = 4`, `MIN_COUNT = 5` (n-граммы с меньшей суммарной
  частотой отбрасываются), `ALPHA = 0.1` (`scripts/language-model.mjs:14-16`).
  `typedVariants` добавляет узбекскую кириллицу, набранную на русской раскладке
  (у к г х вместо ў қ ғ ҳ), и латиницу без апострофов (`scripts/language-model.mjs:25`).
- Сборка детерминирована. Тест падает, если модель не пересобрана после изменения текстов
  или признаков (`tests/text-language.test.mjs:26-29`), и если текст из фикстур попал в
  обучение (`:31-34`).
- Обучающие тексты: 844 `uz-latin`, 991 `uz-cyrillic`, 836 `ru`, 849 `en`. Их написали
  языковые модели для этой цели и проверили только на язык; это не факты и не реальные
  посты (поле `about` в JSON). Тексты из `tests/fixtures/` туда добавлять нельзя.
- Изменили `readForLanguage` или `characterNgrams` — пересоберите модель: признаки общие
  для обучения и распознавания.

### 5.3 Измеренное качество

Замер на коммите `8f557d3` по фикстурам `tests/fixtures/` (тексты, написанные для теста):

| Набор | uz-latin | uz-cyrillic | ru | en |
| --- | --- | --- | --- | --- |
| `language-corpus.json` (403 обычных текста) | 133/133 | 104/104 | 83/83 | 83/83 |
| `language-redteam.json` (2597 трудных текстов) | 680/685 (99,3 %) | 746/756 (98,7 %) | 555/572 (97,0 %) | 581/584 (99,5 %) |

Пороги в тестах: 97 % на обычных, 93 % на трудных (90 % для русского)
(`tests/text-language.test.mjs:38`, `:43`). Точность на реальных пользовательских
текстах **не измерена**. Известные ошибки описаны в
`docs/CLAIM_ANALYSIS_CONTRACT.md:82-99`.

## 6. Поиск источников: Tavily

`requestTavilyEvidence` (`lib/server/tavily-search.ts:108`).

- Запрос `POST https://api.tavily.com/search` (`:9`), ключ в `Authorization: Bearer`.
  Тело (`:128-146`): `query` (текст до 600 символов, обрезка по границе предложения или
  слова, `:57-69`), `search_depth: "basic"`, `chunks_per_source: 2`, `max_results: 6`,
  `topic: "general"` (параметр Tavily, не тема приложения), `language`,
  `filter_by_language: false`, `safe_search: true`, без ответа, сырого текста, картинок и
  favicon. Влияние параметра `language` на выдачу Tavily здесь **[не подтверждено]**.
- Домены: `include_domains` с `include_domains_mode: "prefer"`, то есть ранжирование, а
  не фильтр. Широкий веб тоже ищется. Список собирается из
  `preferredSourceDomains` (`lib/server/uzbek-sources.ts`: для узбекского `president.uz`,
  `gov.uz`, `lex.uz`, `kun.uz`, `daryo.uz`, `cbu.uz`, `stat.uz`; для русского и английского
  те же сайты плюс `un.org`, `who.int`, `worldbank.org`, `reuters.com`, `apnews.com`,
  `bbc.com`) и тематических доменов
  (`lib/server/search-topic-policy.ts:5-12`) без дублей (`:23-26`).
- Страницы, которые никогда не считаются доказательством (`lib/server/excluded-sources.ts`):
  соцсети, видеохостинги и мессенджеры (в том числе весь `t.me`, включая официальные каналы),
  хостинги наборов данных и фотостоки. Они уходят в `exclude_domains` и ещё раз отсеиваются
  при разборе ответа, поэтому не попадают ни в модель, ни в интерфейс, чат и бота. Список
  действует для любого языка и темы. Если кроме них ничего не нашлось, это
  `no-search-results`. Конвейер v5 (`lib/server/verify/`) этот список не использует.
- Разбор ответа (`:71-106`): не больше 6 источников, заголовок до 240 символов, URL до
  2048, только HTTPS без логина и пароля (`safeSourceHref`, `lib/claim-evidence.ts:8`),
  дубликаты URL отбрасываются, фрагмент обрезается до 1500 символов. ID источников
  `source-1…source-6` назначает сервер.
- Ошибки: 429/432/433 → `search-rate-limited` (`:151-153`); другой не-OK, неверный JSON,
  таймаут 8 с, ответ больше 256 000 байт → `search-error`; пусто → `no-search-results`.

## 7. Проверка по источникам: Gemini

Обёртка `lib/server/gemini-review.ts`, ядро `lib/server/gemini-review-core.ts`.

- Включено, только если `GEMINI_REVIEW_ENABLED=true` и заданы `GEMINI_API_KEY` и
  `TAVILY_API_KEY` (`lib/server/gemini-review.ts:39-45`).
- Модель из allowlist: по умолчанию `gemini-3.5-flash-lite`, также `gemini-3.8-flash`
  (`lib/server/gemini-review.ts:13-16`, `gemini-review-core.ts:20`). Любое другое значение
  `GEMINI_MODEL` молча заменяется на значение по умолчанию (`gemini-review.ts:32-37`).
  Доступность этих моделей у провайдера здесь **[не подтверждена]**.
- Запрос: REST `…/v1beta/models/{model}:generateContent`, ключ в `x-goog-api-key`
  (`gemini-review-core.ts:456-463`). Системная инструкция (`:67-92`) требует сопоставлять
  только с выдачей Tavily, считать текст и фрагменты недоверенными, цитировать
  утверждения дословно, не путать отсутствие подтверждения с опровержением. Текст и выдача
  обёрнуты маркерами `BEGIN/END UNTRUSTED …` (`:473-482`). Ответ ограничен JSON Schema
  через `responseFormat` (`:487-493`), `maxOutputTokens: 4096`; параметры sampling не
  переопределяются. Таймаут 15 с, ответ до 128 000 байт.
- Ошибки: 429 → `rate-limited`; другой не-OK → `upstream-error`; блокировка → `blocked`;
  неполная генерация, неверный JSON или любое нарушение контракта → `invalid-response`;
  обрыв по таймауту → `timeout` (`:500-536`).
- Строгий разбор `parseAssessment` (`:230-374`):
  - ровно шесть ключей ответа и шесть ключей у каждого утверждения (`:241-298`), лишние
    поля отклоняют весь ответ;
  - цитата утверждения восстанавливается как непрерывный фрагмент исходного текста
    (`restoreClaimQuote`, `lib/claim-text.ts`); короткое одиночное утверждение должно
    цитироваться целиком. При поиске цитаты (и в тексте, и во фрагменте источника) разное
    написание одного знака считается одинаковым: любой апостроф (`o'` `oʻ` `o‘`), любые
    двойные кавычки, любое тире — один знак за один, без удаления. Иначе узбекская проверка
    терялась целиком, когда Gemini писал апостроф иначе, чем пользователь или источник.
    Публикуется всегда исходный фрагмент;
  - модели названы пределы длины, по которым её проверяют (`LENGTH_LIMITS_RULE`); пустой
    или слишком длинный `warningSigns[i]` просто пропускается и не отклоняет весь ответ;
  - доказательства: до двух цитат длиной 10–360 символов, ID источника из этой же
    выдачи, цитата реально есть во фрагменте (`readClaimEvidence`,
    `lib/claim-evidence.ts:17`); `SUPPORTED` и `CONTRADICTED` без доказательств
    отклоняются. Сервер, читая ответ модели, пропускает одну негодную цитату (её нет в
    источнике, она слишком длинная, повтор, чужой ID) и оставляет годные; если годных не
    осталось, ответ отклоняется, как раньше. Раньше одна испорченная цитата (строка таблицы)
    теряла весь ответ. Браузер по-прежнему требует, чтобы все цитаты были точными.
    Две цитаты, которые модель склеила через `[...]` или `(...)`, сервер делит на части и
    принимает, только если каждая часть сама есть в этом источнике (10–360 символов);
  - если код что-то поправил в ответе (пропустил цитату, разделил склеенную, вернул пометку
    в цитату утверждения), уверенность `high` становится `medium`;
  - (поиск, `plainSourceText`, `lib/server/tavily-search.ts`): Tavily отдаёт текст страниц
    в Markdown. Обратная косая черта перед знаком (`\[most of]`) и сноска-ссылка
    (`[\[12\]](#cite_note-14)`) убираются до того, как текст увидит модель. Из-за них точная
    цитата модели отличалась от источника одним знаком, и ответ терялся;
  - исправление допустимо только для `FACTUAL/CONTRADICTED` со своими доказательствами;
    неверное исправление становится `null` и не стирает доказанное опровержение
    (`:322-336`);
  - `coverage: complete` должно покрывать короткий текст (`:356`);
  - (для всех языков, код, `claimReach`, `lib/claim-text.ts`): призыв переслать, пометка
    срочности («SHOSHILINCH», «СРОЧНО», «BREAKING»), ссылка, @имя, эмодзи и несколько
    общих хэштегов (`FILLER_PHRASES`, `FILLER_TAGS`) не являются утверждением. Если вне
    цитат остались только такие слова и знаки рядом с ними, а модель назвала проверку
    `partial`, сервер ставит `complete` и снижает уверенность `high` до `medium`. Любое
    другое слово вне цитат оставляет `partial`. Раньше верный факт в посте «SHOSHILINCH!!! …
    hammaga yuboring!» всегда получал «не уверен». Для одного предложения с пометкой
    («TEZKOR: …») цитата без пометки принимается как всё предложение. Что не прощается
    (проверка безопасности 2026-12-21, каждое правило закрывает найденный обход):
    - минус, точка внутри числа и апостроф. Любое тире разделяет, только когда стоит отдельно
      между пробелами и после него нет числа; точка, запятая и звёздочка не разделяют, если
      сразу за ними цифра («TEZKOR: –5 daraja» не подтверждается цитатой про 5 градусов);
    - пиктограммы со смыслом: плюс, минус, крест, запрет, число, стрелка или график вверх и
      вниз, палец вниз; любая пиктограмма вплотную к цифре; одиночный соединитель U+200D
      или U+FE0F;
    - текст, приклеенный к ссылке пробелом-невидимкой (U+2800, U+3164, U+200B): ссылка
      кончается там, где кончается её адрес;
    - @имя длиннее двух слов через подчёркивание («@Prezident_istefoga_chiqdi»);
    - слово-пометка внутри предложения («Share prices fell», «Срочно госпитализирован
      министр»). Пометка прощается, только когда стоит отдельно: с каждой стороны край
      текста, новая строка, знак препинания, эмодзи, ссылка или другая такая пометка;
  - (для всех языков, в инструкции модели): `FILLER_RULE` (такие слова не утверждение) и
    `EVERY_DETAIL_RULE` (перед `SUPPORTED` сверить каждое число, дату, имя и место с
    цитатами; другое значение в источнике — `CONTRADICTED`, а не `MIXED`; источники молчат —
    `UNVERIFIED`). Модель называла предложение с одним неверным размером `MIXED`, а с
    изменённым годом — `SUPPORTED`;
  - (для всех языков, в инструкции модели, `FORECAST_RULE`): прогноз о будущем нельзя
    подтвердить или опровергнуть сегодня, это `OPINION`/`NOT_APPLICABLE`, даже если эксперты
    ждут другого. Не касается утверждений, что что-то решено, объявлено, назначено или
    официально опровергнуто. Модель называла ложью «ИИ заменит все профессии за десять лет»;
  - (только узбекский, код, `oppositeWord`, `lib/server/claim-negation.ts`): если модель
    назвала утверждение `SUPPORTED`, а слово утверждения и слово цитаты отличаются только
    отрицанием `-ma-`/`-ма-` и стоят в одном месте предложения (общее соседнее слово:
    «oila joylashmagan alohida» и «oila joylashgan alohida»), утверждение становится
    `UNVERIFIED`. Правило только снимает подтверждение и никогда не называет утверждение
    ложным. Найдено на измерении 2026-12-21: модель подтвердила предложение с вставленным
    отрицанием;
  - (только узбекский, пока выключено на сайте, `lib/server/wikipedia-search.ts`): поиск по
    узбекской Википедии как дополнительный источник. Веб-поиск не находит страницы
    малоизвестных людей, мест и терминов, а для простого факта («деньги Узбекистана — тенге»)
    возвращает законы и новости, где этот факт не назван. Википедию спрашивают двумя
    запросами сразу: её поиск по словам текста (до 12 длинных слов и годов через `OR`,
    кириллица переводится в латиницу) и страницы, названные именами из текста («Oʻzbekiston»,
    «Amir Temur», падежное окончание снимается). Берутся до двух страниц (вступление, до
    1 500 символов); страницу с вступлением короче 300 символов читают с начала третьим
    запросом. Адрес страницы строится из названия. Любая ошибка даёт меньше страниц или ни
    одной и не ломает проверку. Страницы добавляются после результатов поиска
    (`withReferencePages`, всего не больше восьми источников), и модель получает
    `referencePagesRule` с ID этих источников (не по названию: веб-страница может назвать
    себя как угодно). Вердикт, который опирается только на страницу Википедии, не получает
    уверенность `high`: страницу может править кто угодно. Наружу уходят только обычные
    слова: ссылки, @имена, адреса почты, числа от девяти цифр и «слова» длиннее 40 знаков
    убираются. Лимиты Википедии (2026): 10 запросов в минуту без контакта в `User-Agent`,
    200 с контактом, не больше трёх одновременно. Контакт задаёт владелец в
    `RUFACT_REFERENCE_CONTACT` (https-адрес или почта); без него сервис себя не называет.
    После ответа 429 Википедию не спрашивают, пока не пройдёт названное ею время. Это
    работает, только если вызывающий код передал `referenceLookup`. `lib/server/gemini-review.ts`
    его не передаёт: слова запроса ушли бы новому получателю (Wikimedia), а тексты сайта о
    приватности называют только Tavily и Google Gemini. Включить на сайте — решение владельца
    (нужны правки этих текстов и `docs/SECURITY.md`). Сейчас его вызывает только
    `scripts/evaluate-claims.mjs` с `--reference`;
  - (для всех языков, в инструкции модели, `AGREEING_DETAIL_RULE`): источник точнее
    утверждения и согласен с ним («30 апреля» при «в апреле») означает `SUPPORTED`, а не
    противоречие; другой год, месяц или день остаются противоречием. Это просьба к модели,
    и она её иногда не выполняет (проверка на сайте 2026-12-20), поэтому есть проверка кода;
  - (для всех языков, код, `agreeingDate`, `lib/server/claim-dates.ts`): если модель назвала
    утверждение `CONTRADICTED`, а её собственное исправление — это то же утверждение, в
    котором изменена только дата на более точную (тот же год, тот же месяц, добавлен месяц
    или день), и эта дата есть в процитированном фрагменте, утверждение становится
    `SUPPORTED`: исправление не публикуется, объяснение заменяется фиксированной фразой с
    датой, признаки очищаются, `certainty` не выше `medium`. Любое другое изменённое слово,
    другой год, месяц или день, две даты, утверждение без года — правило не срабатывает.
    Слова вне даты сравниваются по порядку («A обыграл B» и «B обыграл A» — разные
    утверждения). Дата-граница («с 2023 года», «до апреля 2023», `2023-yildan`,
    `2023-yilgacha`, since/before/until) никогда не считается «более точной»: «до 30 апреля
    2023» не делает верным «до 2023».
    Даты читаются на узбекском (латиница и кириллица), русском и английском;
  - **только для узбекского текста** (`checkYears`): утверждение остаётся `SUPPORTED`, лишь
    если каждый год (1000–2099, цифрами) из него есть в процитированных фрагментах
    источников (число с разделителем разрядов, «1 500» или «1,500», считается тем же
    «1500»). Иначе оно становится `UNVERIFIED`, объяснение заменяется на фиксированное с
    пропавшими годами, `certainty` — `low`, `warningSigns` пустые. Правило только снимает
    подтверждение и ничего не подтверждает. Причина: на живой проверке 2026-12-20 Gemini
    дважды принял неверный год;
  - итоговый `label` вычисляет сервер (`deriveClaimLabel`, `lib/claim-evidence.ts:54`):
    любое опровержение → `FAKE`, все факты подтверждены при полном покрытии → `REAL`,
    иначе `UNSURE`. Если метка Gemini не совпала, его объяснение заменяется резюме по
    проверенным утверждениям (`:366`, `summarizeValidatedClaims` `:215`).
- Результат: `GeminiReviewComplete` (`lib/gemini-review.ts:55-71`) с
  `promptVersion: "misinfo-tavily-v4"`, `searchQueries` и `sources` прямо из Tavily. URL
  из текста Gemini не принимаются. Клиент также читает старые ответы
  `misinfo-tavily-v3`.
- Причины недоступности перечислены в `GeminiUnavailableReason`
  (`lib/gemini-review.ts:42-53`). `primary-unavailable` сервер сейчас не создаёт: она
  осталась в типе, проверке клиента и текстах интерфейса.

## 8. Вызов ML-сервиса: JWT и `ML_API_URL`

- `ML_API_URL` — полный адрес эндпоинта, вместе с `/predict`, например
  `https://YOUR-ML-HOST/predict` (`docs/DEPLOYMENT.md:206`). Маршрут делает `fetch` прямо
  по нему (`app/api/analyze/route.ts:122`). Пустое значение отключает ML
  (`route.ts:279-286`). Требование HTTPS в продакшене есть в `DEPLOYMENT.md:231`, но код
  его **не проверяет**.
- JWT создаёт `createMlServiceAuthorization` (`lib/server/ml-service-auth.ts:39`):
  заголовок `{ alg: "HS256", typ: "JWT" }`; claims `iss: rufact-web`, `aud: rufact-ml`,
  `sub: /predict` (для проверки формулировок — `/uz-check`; токен одного эндпоинта не открывает
  другой), `iat`, `exp = iat + 30`, `jti` (UUID, он же `X-Request-ID`),
  `bodySha256` (hex SHA-256 точного тела); подпись HMAC-SHA256 общим
  `ML_API_JWT_SECRET`. Секрет короче 32 байт вызывает исключение, и маршрут работает без ML
  (`route.ts:109-119`).
- FastAPI проверяет (`ml/src/rufact_ml/auth.py:35`): секрет не короче 32 байт, иначе 503;
  схема `Bearer`; подпись через `hmac.compare_digest` до разбора JSON; заголовок JWT
  строго равен ожидаемому; `iat`/`exp` целые, допуск часов 5 с, срок жизни не больше 60 с
  (`:78-84`); `iss/aud/sub`; `jti` до 128 символов и равен `X-Request-ID`; тело до
  24 000 байт; `bodySha256` совпадает; `jti` не использован раньше (`:109-116`). Любая
  ошибка — одинаковый 401 без подробностей. Тесты: `tests/security.test.mjs:13`,
  `ml/tests/test_api.py:95`, `:107`.
- Кэш повторов `jti` хранится в памяти процесса (`ml/src/rufact_ml/main.py:48-49`).
  Контейнер запускает один процесс Uvicorn (`ml/Dockerfile:31`), поэтому внутри
  контейнера защита работает; несколько реплик этот кэш не делят.

## 9. Остальные маршруты

### `POST /api/chat` (`app/api/chat/route.ts`)

- Origin строже, чем в анализаторе: `Origin`, если есть, должен совпасть с origin самого
  запроса (`:21`). Лимит `analyze` (`:22-24`), JSON (`:25`), тело до 32 000 байт
  (`:26-41`).
- Сообщения (`parseChatMessages`, `lib/chat.ts:9`): нечётное число до 7, чередование
  `user/assistant` с `user` первым, каждое до 2000 символов, всего до 10 000. `locale`
  обязателен, `topic` из enum (`route.ts:44-46`).
- Приветствия, помощь и целые равенства отвечаются локально без провайдеров
  (`localChatReply`, `lib/chat-local.ts:20`; `route.ts:47-48`).
- Не настроено → 503 `not-configured` (`route.ts:49`); интернет-лимит (`:50-52`).
- `getAiChatReply` (`lib/server/ai-chat.ts:14`) → `requestAiChat`
  (`lib/server/ai-chat-core.ts:32`): запрос в Tavily — последний вопрос, для коротких
  уточнений с добавкой двух прошлых вопросов (`:40-42`); источники через
  `safeChatSources` (до 4, HTTPS, URL до 450 символов, `lib/chat.ts:23`); генерация через
  `generateText` из AI SDK (`@ai-sdk/google`) с `maxOutputTokens: 1500`, `maxRetries: 0`,
  общий таймаут 25 с (`ai-chat.ts:19-25`); текст обрезается до 2000 символов.
- Ответ: `{ status: "complete", text, sources }` (200) или
  `{ status: "unavailable", reason }` (503). ML не участвует.

### `POST /api/extract` (`app/api/extract/route.ts`)

- same-origin (`:42-60`), лимит `extract` (`:193-213`), `multipart/form-data` (`:215-218`),
  объявленный `Content-Length` до 3 MB + 256 KB (`:220-226`), поле `file`, размер до 3 MB
  (`lib/document-upload.ts:4`).
- Форматы: TXT, MD, CSV, JSON, PDF, DOCX по расширению и MIME (`:67-98`), сигнатуры PDF
  и DOCX (`:104-111`). PDF через `unpdf` (до 40 страниц, таймаут 10 с), DOCX через
  `mammoth.extractRawText`. На диск ничего не пишется.
- Ответ: `{ text, truncated, fileName, format, originalCharacters, pages? }`; текст
  нормализуется и режется до 5000 символов по границе (`:113-135`, `:254-263`). Дальше
  клиент отправляет текст в `/api/analyze` как обычно.

### `POST /api/support/stars` (`app/api/support/stars/route.ts`)

Добровольная поддержка Telegram Stars, выключена по умолчанию. Логика в
`handleSupportStarsRequest` (`lib/server/support-http.ts:23`): только POST, `Origin`
**обязателен** и равен origin запроса, `Sec-Fetch-Site` только `same-origin` (`:26-30`),
JSON, включение (`:34`), лимит (`:37-45`), тело до 1024 байт и 3 с (`:48-49`), ровно
`{ amount, locale }` (`:56-59`), URL счёта строго `https://t.me/$…` (`:62`). Включение
требует `SUPPORT_STARS_ENABLED=true` и полной конфигурации бота, Redis, секретов и
контакта (`supportAvailabilityFromEnvironment`, `lib/server/support-core.ts:141`).
Денежные гарантии описаны в [`SUPPORT.md`](SUPPORT.md) и `SECURITY.md:150-189`.

### `POST /api/telegram/webhook` (`app/api/telegram/webhook/route.ts`)

- Секретный заголовок проверяется через `timingSafeEqual` **до** чтения тела
  (`:14-16`, `lib/server/telegram-core.ts:63`), затем JSON и до 24 000 байт (`:17-42`).
- Платёжные обновления обрабатываются первыми и не проходят через лимиты AI
  (`:44-50`).
- Сообщения: `handleTelegramMessage` (`lib/server/telegram-core.ts:331`): дедупликация и
  блокировки в Redis (90 с), кэш ответа на 24 ч (маркер доставки без текста на 48 ч), HMAC-идентификатор пользователя,
  общий лимит 10 в 60 с, интернет-лимит. Режим проверки: равенство или
  `getGeminiAssessment` (`telegram-core.ts:439-440`). Режим чата: `getAiChatReply`.
  `busy` даёт 503, чтобы Telegram повторил доставку (`route.ts:55`).

## 10. Безопасность

| Мера | Где |
| --- | --- |
| same-origin и Fetch Metadata для браузерных маршрутов | `analyze/route.ts:60`, `extract/route.ts:42`, `chat/route.ts:21`, `support-http.ts:26` |
| лимиты Upstash: sliding window на клиента, fixed window для общих дневных бюджетов | `lib/server/rate-limit.ts:163-194` |
| fail-closed в production: нет Redis, нет `RATE_LIMIT_HASH_SECRET` длиной от 32 символов или Redis не ответил вовремя → `configured: false` → 503 | `rate-limit.ts:121-132`, `:196-230` |
| IP клиента: `x-vercel-forwarded-for` → `x-forwarded-for` → `x-real-ip`; в ключ лимита идёт HMAC-SHA256 IP (вне production без секрета — простой SHA-256) | `rate-limit.ts:111-132` |
| потоковое чтение тел с лимитом байт, в том числе ответов провайдеров | `lib/server/bounded-text.ts:23` |
| отмена запроса браузера доходит до ML, Tavily и Gemini | `lib/server/abort-scope.ts:6` |
| текст пользователя и выдача поиска помечены как недоверенные в промптах | `gemini-review-core.ts:71`, `ai-chat-core.ts:13` |
| URL только из Tavily, HTTPS без логина и пароля | `lib/claim-evidence.ts:8`, `lib/chat.ts:23` |
| CSP, `frame-ancestors 'none'`, HSTS, `nosniff` и другие заголовки | `next.config.ts:8-42` |
| ошибки провайдеров не логируются и не возвращаются с секретами | `analyze/route.ts:155-161`, `telegram/webhook/route.ts:56-58` |
| ML: TrustedHost, документация API выключена в production, лимит тела, семафор с очередью и быстрым 503, лимиты Uvicorn, не-root контейнер | `ml/src/rufact_ml/main.py:55-95`, `:136-152`, `ml/Dockerfile` |
| ML: при старте сверяются SHA-256 модели, манифест и версия scikit-learn | `ml/src/rufact_ml/model.py:462-506` |
| поиск секретов в репозитории | `npm run check:secrets` (`scripts/check-secrets.mjs`) |

Остаточные риски и сознательно не сделанное: `SECURITY.md:119-148`.

## 11. Переменные окружения (только имена)

Список с комментариями есть в `.env.example`. Значения не печатайте и не коммитьте.

**Next.js (сервер):**

| Переменная | Где читается | Значение по умолчанию и смысл |
| --- | --- | --- |
| `ML_API_URL` | `app/api/analyze/route.ts:279` | полный URL `/predict`; пусто → без ML |
| `ML_API_JWT_SECRET` | `lib/server/ml-service-auth.ts:30` | общий с FastAPI, не меньше 32 байт |
| `UZBEK_STYLE_CHECK` | `lib/server/gemini-review.ts` | только `true` включает проверку формулировок узбекского текста; по умолчанию выключена |
| `GEMINI_REVIEW_ENABLED` | `lib/server/gemini-review.ts:29` | только `true` включает источники и чат |
| `GEMINI_API_KEY`, `TAVILY_API_KEY` | `gemini-review.ts:42-43`, `ai-chat.ts:21-23` | ключи провайдеров |
| `GEMINI_MODEL` | `gemini-review.ts:33` | allowlist, иначе модель по умолчанию |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` (или `KV_REST_API_URL`, `KV_REST_API_TOKEN`) | `rate-limit.ts:100-109` | в production обязательны |
| `RATE_LIMIT_HASH_SECRET` | `rate-limit.ts:123`, `telegram.ts:80` | не меньше 32 символов в production |
| `RATE_LIMIT_NAMESPACE` | `rate-limit.ts:169` | префикс ключей Redis, по умолчанию `rufact` |
| `RATE_LIMIT_MAX_REQUESTS`, `RATE_LIMIT_WINDOW_SECONDS` | `rate-limit.ts:91-97` | анализ и чат: 10 за 60 с |
| `EXTRACT_RATE_LIMIT_MAX_REQUESTS`, `EXTRACT_RATE_LIMIT_WINDOW_SECONDS` | `rate-limit.ts:58-68` | файлы: 4 за 60 с |
| `INTERNET_RATE_LIMIT_MAX_REQUESTS`, `INTERNET_RATE_LIMIT_WINDOW_SECONDS` | `rate-limit.ts:70-80` | Tavily/Gemini на клиента: 5 за 300 с |
| `INTERNET_DAILY_MAX_REQUESTS` | `rate-limit.ts:82-89` | общий бюджет Tavily/Gemini: 30 в сутки |
| `SUPPORT_STARS_ENABLED`, `SUPPORT_CONTACT_URL` | `support-core.ts:141-155` | Stars выключены по умолчанию |
| `SUPPORT_RATE_LIMIT_MAX`, `SUPPORT_RATE_LIMIT_WINDOW_SECONDS`, `SUPPORT_DAILY_LIMIT` | `rate-limit.ts:43-54` | 5 за 600 с, 100 в сутки |
| `SUPPORT_WALLET_ENABLED` | — | зарезервирована, ничего не включает (`walletEnabled: false`, `support-core.ts:152`) |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` | `telegram/webhook/route.ts:11-12` | бот и секрет вебхука |
| `TELEGRAM_WEB_APP_URL` | `lib/server/telegram.ts:102` | HTTPS-ссылка на сайт в кнопках бота |
| `NODE_ENV` | `rate-limit.ts:125`, `:227` | `production` включает fail-closed |

**FastAPI:**

| Переменная | Где читается | Значение по умолчанию и смысл |
| --- | --- | --- |
| `ML_API_JWT_SECRET` | `ml/src/rufact_ml/auth.py:36` | тот же секрет, что у Next.js |
| `RUFACT_ENV` | `main.py:55` | `production` выключает `/docs` |
| `RUFACT_API_DOCS_ENABLED` | `main.py:56` | `true` включает `/docs` в production |
| `RUFACT_ALLOWED_HOSTS` | `main.py:71-75` | список через запятую для TrustedHost |
| `RUFACT_MAX_CONCURRENT_PREDICTIONS` | `main.py:42-44` | семафор, 4 |
| `RUFACT_PREDICTION_QUEUE_TIMEOUT_MS` | `main.py:45-47` | ожидание семафора, 500 мс, потом 503 |
| `RUFACT_UVICORN_LIMIT_CONCURRENCY`, `RUFACT_UVICORN_BACKLOG` | `ml/Dockerfile:31` | 16 и 64 |
| `PORT` | `ml/Dockerfile:29`, `:31` | порт Uvicorn, 8000 |
| `RUFACT_MODEL_PATH`, `RUFACT_RU_MODEL_PATH`, `RUFACT_EN_MODEL_PATH` | `model.py:226-232` | пути к артефактам; Dockerfile задаёт два из них |
| `RUFACT_MODEL_SHA256`, `RUFACT_RU_MODEL_SHA256`, `RUFACT_EN_MODEL_SHA256` | `model.py:235-243` | необязательная сверка с манифестом |
| `RUFACT_UZ_MODEL_PATH` | `main.py` | черновая узбекская модель стиля; пусто → только именованные признаки. joblib исполняет код при загрузке: указывайте только файл, который собрали сами |

FastAPI при старте читает `.env.local` из текущего каталога (`main.py:25`).
Переменные `RUFACT_*_MODEL_PATH` и `RUFACT_*_SHA256` в `.env.example` не описаны.

**Тесты (Playwright):** `PLAYWRIGHT_USE_START`, `PLAYWRIGHT_PORT`, `PLAYWRIGHT_CHANNEL`,
`LIVE_GEMINI_E2E`, `SUPPORT_STARS_E2E` (`playwright.config.ts`).

## 12. Python ML-сервис (`ml/`)

### 12.1 Приложение `rufact_ml.main`

- При старте загружаются обе модели: `ru` и `en` (`ml/src/rufact_ml/main.py:39-52`).
  Ошибка загрузки или проверки артефакта роняет старт.
- `GET /health` (`:105`): `{ status: "ok", ready, modelVersion, availableModels }`;
  `ready` равен `true`, только если загружены обе модели.
- `GET /model-info?language=ru|en` (`:116`): версия, дата обучения, метрики оценки и
  ограничения из артефакта. Для `auto` и `uz` модели нет → 422.
- `POST /predict` (`:121`), только с JWT (раздел 8).

### 12.2 Контракт `/predict`

Запрос (`ml/src/rufact_ml/schemas.py:17-19`):

```json
{ "text": "строка 1–5000 символов после strip", "language": "auto" }
```

`language`: `auto`, `ru`, `en` или `uz`. Сервис определяет язык сам
(`model.py:178`). Если язык не `ru`/`en` или не совпадает с указанным, ответ 422 и
модель не вызывается (`main.py:128-134`). Затем семафор: нет места за
`RUFACT_PREDICTION_QUEUE_TIMEOUT_MS` → 503 с `Retry-After: 1` (`main.py:136-147`).
Предсказание выполняется в пуле потоков (`main.py:150`).

Ответ (`schemas.py:47-53`):

```json
{
  "label": "REAL | FAKE",
  "confidence": 0.0,
  "explanation": "…",
  "signals": [{ "id": "model-feature-1", "title": "…", "description": "…",
                "tone": "risk | reassuring", "severity": "high | medium | low",
                "evidenceIds": ["model-feature-1-evidence"] }],
  "evidence": [{ "id": "model-feature-1-evidence", "start": 0, "end": 10,
                 "quote": "…", "signalId": "model-feature-1", "tone": "risk" }],
  "meta": { "engine": "external-model", "engineVersion": "tfidf-word-char-logreg-ru-v2",
            "externalSourcesChecked": false, "language": "ru" }
}
```

Размер тела считается по приходящим байтам (`BodyLimit` в `main.py`), а не только по
`Content-Length`: FastAPI читает тело раньше, чем проверяет токен.

Коды ошибок: 400 (неверный `Content-Length`), 401 (JWT), 413 (тело больше 24 000
байт), 422 (валидация или язык), 503 (секрет не настроен или нет мощности).

### 12.3 Модели

Обе модели — scikit-learn `Pipeline` с `FeatureUnion`:

- word TF-IDF 1–2-граммы и char_wb TF-IDF 3–5-граммы с весами 1.0 и 0.6, затем
  `LogisticRegression` (`liblinear`, `class_weight="balanced"`);
- поверх — калибратор: логистическая регрессия по log-odds базовой модели (сигмоидная
  калибровка).

| | Русская | Английская |
| --- | --- | --- |
| Версия | `tfidf-word-char-logreg-ru-v2` | `tfidf-word-char-logreg-en-v2` |
| Код | `build_base_model`, `training.py:368` (`C=2.0`, до 60 000 и 100 000 признаков) | `build_model`, `english_training.py:138` (`C` из 0.25/1/4 по macro F1 на validation, до 40 000 и 60 000 признаков) |
| Данные | русская часть KazFakeCorpus (коммит закреплён, CC BY 4.0) + сатира Taiga Panorama как `FAKE` + детерминированная выборка Taiga Lenta как `REAL`; 3707 текстов | LIAR v1 (только для исследований): `true/mostly-true` → `REAL`, `false/barely-true/pants-fire` → `FAKE`, `half-true` исключён |
| Калибровка | на 157 внешних текстах; сила калибровки выбирается кросс-валидацией, оценка — вложенной CV | out-of-fold по обучающей части |
| Артефакты | `ml/artifacts/model.joblib`, `metrics.json`, `artifact-manifest.json` | то же в `ml/artifacts/en/` |

Инференс (`model.py:421-447`): текст нормализуется (NFKC, пробелы, до 5000 символов),
считается откалиброванная вероятность `FAKE`; `label = FAKE`, если она не меньше 0,5;
`confidence = max(p, 1 − p)`. Объяснения — до четырёх словесных признаков с наибольшим
вкладом в выбранный класс, найденных в исходном тексте (`model.py:350-419`).

### 12.4 Что значат оценки и чего они не значат

Метрики из `ml/artifacts/metrics.json` и `ml/artifacts/en/metrics.json`:

| Модель и оценка | Accuracy | Macro F1 | ROC AUC | Brier | Выборка |
| --- | --- | --- | --- | --- | --- |
| RU, внешняя вложенная CV (главная) | 0,809 | 0,809 | 0,890 | 0,138 | 157 текстов о Казахстане |
| RU, внутридоменная групповая CV | 0,998 | 0,998 | 1,000 | 0,009 | синтетический `FAKE`; не реальная точность |
| EN, отложенный тест (главная) | 0,651 | 0,639 | 0,698 | 0,218 | 1016 утверждений; большинство даёт 0,547 |

Что это значит:

- `label` — статистический класс стиля текста: на какие размеченные примеры обучающих
  данных текст похож. `confidence` — откалиброванная на этих данных вероятность класса.
- Признаки в `signals` объясняют решение модели, а не истинность утверждения.

Чего это не значит:

- Это не проверка фактов: модель не ищет и не читает источники
  (`meta.externalSourcesChecked: false` всегда).
- `confidence` не вероятность истинности. На новых темах, источниках и перефразах
  калибровка уплывает.
- Метрики нельзя переносить на узбекский, на другой язык, на другие темы или на всю
  цепочку Tavily + Gemini. Обе оценки не новые слепые: бенчмарки использовались раньше
  (`ml/README.md:29-32`).
- Бинарные `REAL/FAKE` не описывают сатиру, мнение и частично верные утверждения.

Поэтому без проверки источников интерфейс показывает ML-результат как «не проверено,
оценка по стилю» (`lib/verdict-presentation.ts:74-85`), а `UNSURE` никогда не заменяется
на `REAL`. Поиск по `confidence` в `components/`, `lib/analysis-report.ts` и
`lib/server/telegram-core.ts` не находит вывода ML-процента в карточке результата,
`.txt`-отчёте или боте. Метрики качества моделей показываются отдельно
(`components/ModelTransparency.tsx`, `components/EnglishModelQuality.tsx`) с пояснением,
что это не вероятность истинности.

### 12.5 Обучение

```powershell
uv sync --project ml
npm run train:ml      # uv run --project ml rufact-train
npm run train:ml:en   # uv run --project ml rufact-train-en
```

- Обучение скачивает датасеты из интернета: GitHub raw, linghub.ru (Taiga), сайт UCSB
  (LIAR). Это бесплатно, но это сетевая операция: запускайте только по просьбе
  пользователя. Файлы сверяются по закреплённым SHA-256 и лежат в игнорируемом
  `ml/data/raw/`. Для RAR из Taiga нужен `bsdtar` (`ml/README.md:49`).
- Обучение перезаписывает `model.joblib`, `metrics.json` и `artifact-manifest.json`.
  Артефакты закоммичены, и от них зависят: проверка SHA-256 при старте, совпадение
  версии scikit-learn (сейчас 1.9.1) и интерфейс: `lib/model-quality.ts` импортирует оба
  `metrics.json` в бандл. Смена схемы `metrics.json` ломает сборку фронтенда.
- Протоколы переобучения: `ml/RUSSIAN_RETRAINING_2026_10_17.md`,
  `ml/RETRAINING_EN_2026-10-16.md`; выбор данных: `ml/DATASET_RESEARCH.md`.

### 12.6 Узбекская проверка формулировок (`/uz-check`)

Выключена, пока не задано `UZBEK_STYLE_CHECK=true` и `ML_API_URL`. Это **не** проверка фактов и не
модель RU/EN.

- Next.js (`lib/server/uzbek-style-core.ts`) спрашивает сервис параллельно с поиском Tavily,
  таймаут 2,5 с, только для `inputLanguage === "uz"`. Любая ошибка означает «без предупреждения»,
  проверка по источникам идёт как обычно.
- `POST /uz-check`: тело `{ "text": "…" }`, JWT с `sub: /uz-check`, те же лимиты тела и
  мощности, что у `/predict`. Ответ `{ warns, signs, modelSure, modelLoaded }`. Ответа
  «это правда» не существует. Язык сервис не определяет: это делает веб-приложение.
- Признаки (`ml/src/rufact_ml/uzbek_signs.py`): просьба прислать карту или код, «вы выиграли»,
  лёгкие деньги, угроза «не перешлёте — …» и другие. Модель стиля предупреждает сама только при
  оценке от 0,8 на фразе от четырёх слов.
- В промпт Gemini попадают только фиксированные фразы по именам признаков из
  `UZBEK_SIGN_PHRASES`; тест сверяет их список с Python-файлом. В инструкции сказано, что это не
  доказательство; метку по-прежнему вычисляет сервер по цитатам из источников.
- Проверено локально с подменёнными Tavily и Gemini. Как настоящий Gemini использует
  предупреждение, **[не подтверждено]**. Замеры: `ml/UZBEK_MODEL_PLAN.md`.

## 13. Инварианты: что нельзя ломать

1. **Узбекский проверяется только по источникам.** Узбекский текст никогда не уходит в
   модели RU/EN, а `useGemini: false` не отключает Tavily → Gemini. Единственный вызов ML для
   него — `/uz-check` при `UZBEK_STYLE_CHECK=true` (раздел 12.6): он может добавить
   предупреждение о формулировке, но не вердикт. Тесты: `tests/analysis-routing.test.mjs:90`, `:121`.
2. **Честные состояния результата.** Нет результата → `UNSURE`, `confidence: 0`,
   `meta.engine: unavailable`. Сбой провайдера, исчерпанный лимит или пустой поиск — это
   «проверка недоступна», а не довод за или против. Клиент отклоняет `UNSURE` с
   процентом (`lib/api.ts:596-599`). Тесты: `tests/analysis-routing.test.mjs:136`,
   `tests/verdict.test.mjs:64`, `:151`.
3. **ML-оценка не выдаётся за проверенный факт.** Источники ведут главный вывод
   (`getPublicVerdict`, `lib/api.ts:79-103`); проценты и сырые метки не показываются
   (`describeVerdict`). Не повышайте `confidence` искусственно и не показывайте ML-процент
   для источников. Тесты: `tests/verdict.test.mjs:25`, `:38`, `:80`, `:98`.
4. **Нельзя подставлять модель чужого языка.** Ни русская, ни английская модель не
   оценивает узбекский или неизвестный текст; FastAPI отвечает 422.
   Тест: `ml/tests/test_api.py:172`.
5. **Узбекский приоритет.** `uz` — язык по умолчанию и первый в списках; узбекские сайты
   — предпочтение ранжирования (`prefer`), а не фильтр и не доказательство. Не добавляйте
   весь `t.me` (`lib/server/uzbek-sources.ts:1-4`). Тест:
   `tests/analysis-search.test.mjs:38`.
6. **Контракт v4 строгий.** URL только из Tavily, цитаты дословные, метку вычисляет
   сервер, лишние поля отклоняют ответ. При изменении схемы меняйте сервер
   (`gemini-review-core.ts`), клиентскую проверку (`lib/api.ts:316`) и
   `CLAIM_ANALYSIS_CONTRACT.md` вместе.
7. **Внешние сервисы в тестах подменены.** Юнит-тесты передают `fetchImpl` или
   зависимости (`requestMl`, `getAssessment`) и не ходят в сеть. Playwright по умолчанию
   выключает Gemini (`GEMINI_REVIEW_ENABLED=false`), очищает Redis-переменные и
   использует фиктивные секреты (`playwright.config.ts:14-40`); ML поднимается локально на
   порту 8010. `LIVE_GEMINI_E2E=1` тратит квоту — не включайте без разрешения.
8. **Порядок защит маршрута.** origin → rate limit → тип → размер → поля, затем работа.
   Не переносите дорогие вызовы выше лимитов. В production без Redis всё закрыто (503).
9. **Секреты только на сервере.** Никаких `NEXT_PUBLIC_` для ключей и адреса ML; не
   логируйте текст пользователя, JWT, ключи и ответы провайдеров.
10. **Сгенерированная языковая модель.** Не правьте `lib/text-language-model.ts` руками;
    после изменения признаков или текстов запускайте `npm run build:language-model`.

## 14. Запуск, тесты, переобучение

```powershell
npm install
uv sync --project ml
npm run dev        # Next.js
npm run dev:ml     # FastAPI на :8000, читает .env.local
```

Локально для ML нужны `ML_API_URL=http://127.0.0.1:8000/predict` и общий
`ML_API_JWT_SECRET` в `.env.local`. Без Redis вне production работает лимитер в памяти.

| Команда | Что проверяет | Сеть |
| --- | --- | --- |
| `npm run test:unit` | все юнит-тесты Node (`node --test`) | нет, всё подменено |
| `npm run test:routing`, `test:language`, `test:analysis-search`, `test:security`, `test:verdict` | маршрутизация, детектор, поиск, JWT и лимиты, вывод | нет |
| `npm run test:ml` | `pytest` ML-сервиса на настоящих артефактах | нет |
| `npm run lint:ml` | `ruff` | нет |
| `npm run typecheck`, `npm run lint` | TypeScript, ESLint | нет |
| `npm run test:e2e` | Playwright; поднимает uvicorn на :8010 и `next dev` | только localhost, внешние API выключены |
| `npm run check` | секреты, типы, линт, юнит-тесты, сборка, ML | платных API нет; сборка загружает шрифты `next/font/google` (`app/layout.tsx:2`) |
| `npm run check:gemini`, `check:support`, `telegram:setup` | живые Gemini/Tavily, Redis, Telegram | **да, только с разрешения пользователя** |

На коммите `8f557d3` команды `npm run test:unit` (265 тестов) и `npm run test:ml`
(40 тестов) проходят; проверено при написании этого документа. E2E, сборка и линт при
этом не запускались.

Переобучение языкового детектора — раздел 5.2, ML-моделей — раздел 12.5.

## 15. Известные ограничения и расхождения

Подтверждены кодом:

- Два независимых детектора языка (Next.js и FastAPI) могут разойтись; тогда текст,
  распознанный как `ru`/`en`, получает 422 от ML и остаётся без статистического сигнала.
  Как часто это бывает, не измерялось.
- `engineVersion: no-statistical-model` означает и «ML не настроен или упал», и «язык
  неизвестен»; по ответу их не различить.
- Кэш повторов JWT живёт в памяти процесса FastAPI и не делится между репликами.
- HTTPS для `ML_API_URL` требует только документация, код не проверяет.
- `/api/extract` проверяет размер по объявленному `Content-Length` и по `file.size`
  после `request.formData()`. Тело без `Content-Length` разбирается целиком до проверки;
  реальный предел задаёт платформа. Влияние **[не подтверждено]**, тестов на это нет.
- Комментарий у `getMockAnalysis` (`lib/api.ts:713-716`) упоминает «Next.js mock route»,
  которого нет. Функция используется только для восстановления старых записей истории с
  `engine: demo-heuristic` (`components/AnalyzerWorkspace.tsx:297-298`).
- Причина `primary-unavailable` есть в типе и интерфейсе, но сервер её не создаёт.
- Источники ограничены одним запросом Tavily и шестью фрагментами; Gemini может неверно
  истолковать настоящую цитату. Точные цитаты доказывают происхождение текста, а не его
  логическую связь с утверждением (`CLAIM_ANALYSIS_CONTRACT.md:218-224`).

Не подтверждено (нужны платные вызовы или продакшен):

- как Tavily учитывает `language` и `include_domains_mode: "prefer"` в выдаче;
- доступность и поведение моделей `gemini-3.5-flash-lite` и `gemini-3.8-flash`;
- фактические лимиты тела запроса и длительности функции на Vercel.

Языковые ограничения детектора: `CLAIM_ANALYSIS_CONTRACT.md:82-105`. Ограничения моделей:
`ml/MODEL_CARD.md`, `ml/ENGLISH_MODEL_CARD.md`, `ml/README.md:109-124`.

## Check timing counters

`lib/server/telemetry.ts` records, best effort and without awaiting, one Redis hash per day
(`<namespace>:telemetry:<YYYY-MM-DD>`, kept 35 days) with counts, summed milliseconds and
duration buckets per stage (`search`, `gemini`) and outcome (`ok` or an unavailable reason).
It never stores text, queries, quotes, URLs, tokens or addresses. Read it locally with
`node --env-file=.env.local scripts/read-telemetry.mjs [days]`. The Gemini call gets the time
the search left of a 26 s budget (8 to 24 s) instead of a fixed 15 s (`geminiTimeoutFor`).

## Labelled claim set and scorer

`data/eval/claims.v1.jsonl` holds 95 short claims written for testing (not real posts), each with a known answer
(`REAL`, `FAKE` or `UNSURE` for opinions and predictions): Uzbek Latin 25, Uzbek Cyrillic 20, Russian 25, English 25.
Only stable facts are used, so the answers do not expire. `scripts/evaluate-claims.mjs` has three modes:

- `score <recording.jsonl>` works offline and prints, per language, how many claims were answered correctly, hedged
  (`UNSURE` on a claim with an answer), flipped (`REAL` for a false claim or `FAKE` for a true one) or unavailable, with
  Wilson 95% intervals and latency.
- `record <out.jsonl> --limit N` runs the Tavily + Gemini path live and appends one row per claim (id, outcome,
  certainty, claim count, milliseconds). Each claim costs one Tavily credit and one Gemini call, so it needs
  `--limit` and a keyed environment, and it resumes where the file ends. A recording holds no claim text or sources.
  With `--tape <tape.jsonl>` it also keeps what Tavily and Gemini answered for each claim (every attempt, failed
  ones too). A tape never holds a request, so it holds no key. It does hold other sites' text and raw model answers,
  so tapes live in `data/eval/tapes/`, which git ignores.
- `replay <tape.jsonl> <out.jsonl>` sends the saved search results and the saved Gemini answers through today's
  code: no provider call and no key. It shows what a change to the code rules (quote matching, the date and year
  rules, coverage) does to the same answers. If today's code asks for an answer the tape does not hold (it retries
  where the recorded run did not), the row is `UNAVAILABLE` with `exhausted: true`; nothing is invented.
  `replay ... --judge --limit N` replays only the search and really calls Gemini (up to two calls a claim, no Tavily
  credit): this is how a prompt or model change is compared on the same sources. With `--tape <new-tape.jsonl>` it
  keeps the new Gemini answers beside the same search results.
- `--reference` (for `record` and `replay`) also asks Uzbek Wikipedia for Uzbek claims. It is free and needs no key.
  A tape keeps each of its answers under a fingerprint of the request address, so the words of the claim are not on
  the tape. An answer the tape does not hold replays as "the encyclopedia gave nothing", unless `--judge` is set, in
  which case it is asked now. `--fresh-reference` (with `--judge --reference`) sets the tape's answers aside and asks
  again: this is how a change to the lookup is measured. The tool keeps to Wikipedia's 10 requests a minute and asks
  a claim again when the lookup was refused. The site does not use this lookup yet (see the validation list above).
- The measurement shares the Gemini key with the site, and the free plan allows 500 requests a day for this model
  (it resets at midnight Pacific time). A run stops after two refusals in a row, but by then the site has none left
  for that day: plan a run so that it leaves the site its share.

All modes take `--claims <file>` for another claim file in the same format.

The live path is the Uzbek production path. Russian and English checks also pass through the ML classifier in production;
the script does not call it. The set measures the check on common facts, so it shows failures but cannot show that a
language is good on real news.

### First live run (2026-12-19)

`data/eval/runs/2026-12-19-v4-gemini-3.5-flash-lite.jsonl`: 40 claims run through Tavily + `gemini-3.5-flash-lite`, 10 per
language and script, taken in file order (no `UNSURE` claims were in it). Rows for four independence-date claims were
dropped because the claim as first written (declared on 1 September) was itself disputable (the declaration was adopted on
31 August; 1 September is Independence Day); the claims were reworded and have no recorded answer yet. Seven rows that
failed with `rate-limited` (Gemini's free-tier request rate, caused by the loop running faster than the quota) were also
dropped; the recorder now waits 5 s between claims. Both groups can be recorded later with the same command, since it
resumes. At about 30 answered claims the intervals are wide: read the numbers as a smoke test, not as accuracy.
