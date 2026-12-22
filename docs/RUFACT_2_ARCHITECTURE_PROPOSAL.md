# RuFact 2.0: предложение по архитектуре бэкенда и ML

Дата: 13 декабря 2026 года. Статус: **предложение; решения D1–D3 приняты владельцем 13.12.2026, D4–D6 ждут его
решения** (раздел 0, «Решения»). Код приложения
не менялся, модели не обучались, платные API (Tavily, Gemini) не вызывались, аккаунты не
создавались, ничего не развёрнуто.

Дополнение от 22.12.2026: «конвейер v5» из этого предложения был построен, не включался и снят. Проверка теперь
одна для сайта, бота и API v2; что из v5 перешло в неё, описано в [`V5_PROGRESS.md`](V5_PROGRESS.md).

База анализа: `main` = `8e2608a`. Все ссылки `path:line` относятся к этому коммиту. Базовые
тесты на нём: `npm run test:unit` — 265/265, `npm run test:ml` — 40/40 (прогнаны 13.12.2026).

Входные данные: рекомендация ревьюера (агент Codex) превратить RuFact в платформу проверки на
основе доказательств, специализированную на Узбекистане, и список найденных им проблем. Здесь
рекомендация рассматривается как гипотеза: каждый пункт принят, изменён или отклонён по коду,
локальным прогонам и официальной документации.

Руководство `docs/BACKEND_AND_ML.md` использовалось только как карта: по итогам ревью Codex в
нём есть подтверждённые неточности (например, описание расхождения двух детекторов языка),
поэтому каждое утверждение ниже сверено с кодом.

## Как читать метки

| Метка | Значение |
| --- | --- |
| **[код]** | Подтверждено чтением кода по указанной ссылке |
| **[прогон]** | Подтверждено локальным запуском с подменёнными внешними сервисами (раздел 15) |
| **[док. ДД.ММ]** | Подтверждено официальной документацией, прочитанной в указанную дату |
| **[оценка]** | Моё инженерное допущение; требует измерения |
| **[не проверено]** | Не проверялось; не опираться без проверки |

---

## 0. Резюме

**Вывод по рекомендации ревьюера.** Направление верное: текущая архитектура делает один
поиск по сырому тексту и один вызов LLM, который сам извлекает утверждения, сам оценивает их и
сам объявляет полноту проверки. Этого недостаточно для платформы проверки фактов. Но
рекомендация в нынешнем виде слишком широкая и местами рискованная. Я принимаю её с
изменениями:

| № | Пункт ревьюера | Решение | Главная причина |
| --- | --- | --- | --- |
| 1 | Многоэтапный конвейер | **Принять с изменением**: асинхронные задания и детерминированный валидатор вместо второго LLM по умолчанию | Сейчас всё синхронно в 30 с (`app/api/analyze/route.ts:30`); второй LLM удваивает цену и не независим |
| 2 | Четыре глобальных уровня источников | **Изменить**: авторитет зависит от темы, юрисдикции, типа утверждения и периода, а не от одного уровня | Reuters «ниже» Kun.uz для международного утверждения — неверно; ведомство не авторитетно в вопросах о себе самом |
| 3 | Реестр официальных источников | **Принять**, начать с версионируемого файла в репозитории с ревью двумя людьми, перенести в БД позже | Дёшево, проверяемо, защищает от подмены реестра |
| 4 | Telegram-сборщик | **Отклонить сбор истории каналов; принять проверку пересланных постов**: подлинность по `forward_origin` и реестру, официальные объявления — через сайты ведомств | Bot API не читает историю чужих каналов; условия Telegram запрещают применять модели ИИ к собранным данным Telegram (API Terms §1.5) и собирать контент каналов для AI-продуктов (Bot Developer Terms §4.3) [док. 13.12], раздел 5 |
| 5 | PostgreSQL + pgvector, гибридный поиск | **Принять**, но после того как контракт и конвейер дадут измеримый выигрыш; FTS для узбекского — `simple` + нормализация + `pg_trgm`, стеммера нет | [док. 13.12] в PostgreSQL нет узбекского Snowball-стеммера |
| 6 | Узбекский NLP в первую очередь | **Принять**; порядок расширения запроса определять измерением, а не фиксировать | Перевод запроса стоит токенов; польза каждого варианта неизвестна |
| 7 | Новые вердикты, отказ от REAL/FAKE, без процентов | **Принять с упрощением**: богатые метки на уровне утверждения, детерминированный заголовок на уровне текста, `UNAVAILABLE` и `OPINION` — статусы, а не вердикты | Девять равноправных меток перегружают интерфейс; текущий UX надо сохранить |
| 8 | TF-IDF в экспериментальные сигналы, без узбекского TF-IDF | **Принять и усилить**: скрыть по умолчанию из публичного результата до появления данных с коммерчески допустимой лицензией | [код] EN-модель обучена на LIAR «Research purposes only» (`ml/artifacts/en/metrics.json:18`), RU — частично на Taiga «personal/research use» (`ml/artifacts/metrics.json:12`) |
| 9 | Celery или Dramatiq, OpenTelemetry, Sentry | **Изменить**: очередь на PostgreSQL (Procrastinate), без отдельного брокера; наблюдаемость — фаза 2 | Redis сейчас Upstash REST с оплатой за команды; опрашивающий брокер на нём дорог и требует TCP |
| 10 | Модульный монолит, без микросервисов и Kubernetes | **Принять** | Совпадает с масштабом проекта |
| 11 | Дорожная карта | **Принять с перестановкой**: сначала исправления контракта и набор для оценки, затем реестр, конвейер по утверждениям, БД; Telegram — только пересланные посты (D3) | Без набора для оценки нельзя доказать, что 2.0 лучше 1.x |

**Проверка замечаний ревьюера.** Все 12 пунктов подтверждены (раздел 1.4): 8 — кодом и
прогоном с подменёнными сервисами, 4 цифры — повторным прогоном и сохранёнными метриками.
Уточнения: два пункта на практике смягчены текущим интерфейсом (верхний `label` не попадает
в заголовок, неверные номера цитат в чате не становятся ссылками), а смещения ML-доказательств
приводят к выбрасыванию выделения, а не к неверному выделению.

### Решения

Владелец принял рекомендации по D1–D3 13.12.2026 (ответ «Да, принять» на вопрос «Принять
рекомендации по D1–D3?»). D4–D6 открыты. Таблица со статусами — в разделе 11.0.

**Приняты 13.12.2026:**

- **D1. Статистический сигнал скрыт из интерфейса.** Класс ML (REAL/FAKE с процентом) не
  показывается в публичном результате. Он уходит в `statisticalAssessment` со статусом
  «экспериментально» за флагом `STATISTICAL_SIGNAL_PUBLIC=false` (раздел 8.1).
- **D2. Тексты пользователей хранятся 24 часа.** `input_text` и цитаты удаляются через 24 часа
  после завершения проверки; остаются хеш, вердикты, счётчики и расход (раздел 3). До
  включения серверного хранения нужно изменить обещание интерфейса, что история хранится
  только в `localStorage` (`lib/i18n.ts:150`), и политику приватности (раздел 10.4).
- **D3. Telegram — только пересланные посты.** Подлинность проверяется по
  `forward_origin` и реестру. Каналы партнёров подключаются только по договорённости.
  Сборщик истории каналов на MTProto/Telethon не строится (раздел 5.3).

**Ждут решения владельца:**

- **D4.** Бюджет: какой уровень использования закладывать (раздел 9) и переходить ли с
  бесплатного плана Render. Отдельно: на каком плане Vercel и уровне Gemini работает
  продакшен (Hobby — только некоммерческое использование, Gemini Free использует запросы для
  улучшения продуктов Google).
- **D5.** Кто из людей проверяет записи реестра и узбекские формулировки вердиктов (нужны два
  человека, один — носитель узбекского языка).
- **D6.** Публичный архив проверок: нужен ли он, и кто его редактирует.

---

## 1. Независимая оценка текущей архитектуры

### 1.1 Как работает проверка сейчас

```mermaid
flowchart LR
  B[Браузер] -->|POST /api/analyze| R[route.ts: origin, лимит, тип, размер, поля]
  R --> A{Арифметика?}
  A -->|да| C[Точное вычисление, без провайдеров]
  A -->|нет| L[detectTextLanguage]
  L -->|uz| S[Tavily → Gemini, обязательно]
  L -->|ru/en| P[Параллельно: FastAPI /predict и, если запрошено, Tavily → Gemini]
  L -->|unknown| U[Только источники, если запрошены]
  S --> E[Ответ v4: верхний label ML или UNSURE + geminiReview]
  P --> E
  U --> E
  E --> V[Клиент: sanitizeAnalysisResponse → getPublicVerdict]
```

Ключевые факты **[код]**:

- Защиты маршрута идут в порядке origin → лимит → `Content-Type` → размер тела → поля
  (`app/api/analyze/route.ts:185-277`). Функция живёт не дольше 30 с (`:30`), ML ждём 8 с
  (`:26`), текст до 5000 символов (`:24`).
- Арифметика проверяется до определения языка (`lib/server/analysis-routing.ts:28-29`).
  Узбекский текст всегда идёт в источники (`:34`), ML вызывается только для `ru`/`en` при
  настроенном `ML_API_URL` (`:35`), оба вызова — параллельно (`:36-42`).
- Верхний уровень ответа — это результат ML, если он есть, иначе конверт `UNSURE`
  (`:43-51`); вывод по источникам вложен в `geminiReview` (`:57-61`).
- Поиск — **один** запрос Tavily на весь текст: первые 600 символов сырого текста
  (`lib/server/tavily-search.ts:57-69`), `search_depth: "basic"`, до 6 результатов по 1500
  символов (`:13-14`, `:128-146`). Узбекский поиск предпочитает пять доменов
  (`lib/server/uzbek-sources.ts:5-11`) в режиме `prefer`, то есть всё равно ищет по всему вебу.
- Затем **один** вызов Gemini (`gemini-3.5-flash-lite` по умолчанию,
  `lib/server/gemini-review-core.ts:20`), который за один проход извлекает до шести утверждений,
  оценивает их, выбирает цитаты и объявляет `coverage` (`:67-92`, `:105-180`).
- Сервер жёстко проверяет ответ: лишние поля, точность цитат пользователя и источника,
  существование `sourceId`, пары `kind/assessment` (`:241-350`), пересчитывает общий label по
  утверждениям (`:357`, `lib/claim-evidence.ts:54-58`). Клиент повторяет проверку
  (`lib/api.ts:316-555`) и строит публичный вывод (`lib/api.ts:79-103`): источники важнее ML.
- Telegram-бот и AI-чат не используют ML: бот вызывает `getGeminiAssessment`
  (`lib/server/telegram.ts:87`), чат — Tavily и `generateText` (`lib/server/ai-chat.ts:22-27`).
  Платёжные обновления обрабатываются до разбора сообщений и до AI-лимитов
  (`app/api/telegram/webhook/route.ts:43-50`).
- Общий дневной бюджет поиска и LLM по умолчанию — 30 проверок на весь сервис
  (`lib/server/rate-limit.ts:12`, `:82-90`), бот делит его с сайтом (`:259-263`).
- ML-сервис развёрнут на бесплатном плане Render во Франкфурте (`render.yaml:5-6`).
- Постоянного хранилища нет: история — только `localStorage` браузера и выключена по
  умолчанию (`lib/analysis-history.ts:290-338`, `lib/i18n.ts:150`).

### 1.2 Что сделано хорошо и должно сохраниться

- **Происхождение цитат.** Цитата утверждения восстанавливается как непрерывный фрагмент
  исходного текста с допуском только NFC и пробелов (`lib/claim-text.ts:1-52`); цитата
  источника должна присутствовать в полученном фрагменте (`lib/claim-evidence.ts:17-41`). Это
  правильный фундамент для «независимой проверки», и его надо расширять, а не заменять.
- **URL только от поисковика.** Ссылки берутся из ответа Tavily, не из JSON модели
  (`lib/server/gemini-review-core.ts:371-372`), только HTTPS без логина
  (`lib/claim-evidence.ts:8-14`).
- **Честные состояния.** Ошибки провайдера — это «проверка недоступна», а не довод за или
  против (`lib/api.ts:97-100`, `docs/CLAIM_ANALYSIS_CONTRACT.md:238-242`); нет процентов
  истинности для источников.
- **Сервисная аутентификация.** Одноразовый HS256 JWT на 30 с с хешем точного тела
  (`lib/server/ml-service-auth.ts:3-8`, `ml/src/rufact_ml/auth.py:96-116`).
- **Целостность платежей Stars.** Валюта `XTR`, проверка payload, суммы и пользователя,
  запись чека не зависит от флага включения (`lib/server/support-core.ts:241-262`).
- **Проверка артефактов модели.** SHA-256 до `joblib.load` и совпадение версии scikit-learn
  (`ml/src/rufact_ml/model.py:470-502`).
- **Языковой детектор.** На синтетических фикстурах: обычный корпус 403/403, adversarial —
  99,3 % (uz-latin), 98,7 % (uz-cyrillic), 97,0 % (ru), 99,5 % (en) **[прогон]**. Модель
  обучена на текстах, написанных для этого, точность на реальных сообщениях не измерена
  (`docs/CLAIM_ANALYSIS_CONTRACT.md:104-105`).

### 1.3 Структурные ограничения, которые мешают «платформе доказательств»

| № | Ограничение | Доказательство | Следствие |
| --- | --- | --- | --- |
| L1 | Один поиск по сырому тексту, а не по утверждениям | `lib/server/analysis-search.ts:45-47`, `lib/server/tavily-search.ts:57-69` | В многоутверждительном тексте часть утверждений получает нерелевантные источники |
| L2 | Один LLM-проход решает извлечение, оценку и полноту | `lib/server/gemini-review-core.ts:67-92` | Полнота проверки — самооценка модели (L3) |
| L3 | `coverage` проверяется сервером только для коротких текстов | `lib/claim-text.ts:61-66` | Подтверждено: неполная проверка многопредложного текста может дать `REAL` (1.4, № 1) |
| L4 | Не более 6 утверждений и 6 фрагментов по 1500 символов | `lib/server/gemini-review-core.ts:30`, `lib/server/tavily-search.ts:13-14` | Длинный текст неизбежно проверяется частично; доказательства — сниппеты, не страницы |
| L5 | Нет дат публикации источников | `published_date` нигде не читается (поиск по `lib`, `app`); Tavily отдаёт его только с `include_published_date` или `topic: news` [док. 13.12] | Нельзя честно определить `OUTDATED` или «источник действовал на дату утверждения» |
| L6 | Реестр источников — пять доменов в коде и подсказки по темам | `lib/server/uzbek-sources.ts:5-11`, `lib/server/search-topic-policy.ts:5-12` | Нет понятия «ведомство авторитетно в своей области» |
| L7 | Всё синхронно в рамках HTTP-запроса | `app/api/analyze/route.ts:30`, `app/api/telegram/webhook/route.ts:6`, `:53-55` | Многоэтапный конвейер не помещается в 30 с; Telegram ретраит 503 |
| L8 | Нет постоянного хранилища | `lib/analysis-history.ts:290-338` | Нет архива, кэша доказательств, повторного использования проверок, аудита |
| L9 | Два независимых детектора языка | `lib/text-language.ts:66-102`, `ml/src/rufact_ml/model.py:178-215`, `ml/src/rufact_ml/main.py:128-134` | Подтверждено: модели меняются местами и узбекский попадает в RU/EN-классификатор (1.4, № 9-10) |
| L10 | Слабые и лицензионно ограниченные классификаторы | `ml/artifacts/en/metrics.json:18`, `:208`; `ml/artifacts/metrics.json:12`, `:100` | Нельзя опираться на них в публичном продукте (раздел 8) |
| L11 | Нет учёта расхода токенов и кредитов | `usageMetadata` Gemini не читается (`lib/server/gemini-review-core.ts:522-534`); `include_usage: false` в Tavily (`lib/server/tavily-search.ts:144`) | Стоимость можно только оценивать (раздел 9) |

### 1.4 Проверка замечаний ревьюера

Прогоны выполнены локально скриптами из раздела 15: провайдеры подменены, сеть не
использовалась, сохранённые модели только загружались.

| № | Замечание | Статус | Доказательство | Влияние сейчас |
| --- | --- | --- | --- | --- |
| 1 | Неполная проверка многопредложного текста может дать REAL | **Подтверждено [код][прогон]** | Для текста длиннее 320 символов или из нескольких предложений `claimsCoverShortText` сразу возвращает `true` (`lib/claim-text.ts:66`). Прогон: текст из трёх предложений, модель цитирует одно и пишет `coverage: complete` → `status: complete`, `label: REAL`, 1 утверждение | Высокое: главный вывод «подтверждено» при непроверенных двух третях текста |
| 2 | AI-чат принимает неверные ссылки на источники | **Подтверждено [код][прогон]**, уточнено | Текст модели возвращается без проверки (`lib/server/ai-chat-core.ts:48-50`). Прогон: 1 источник, ответ с `[7]` и `[3]` → `status: complete`. Ответ без единой цитаты тоже принимается. Интерфейс превращает в ссылку только существующий номер (`components/AiChat.tsx:18-24`) | Среднее: ложной ссылки нет, но утверждение выглядит процитированным |
| 3 | MIXED может не иметь противоречащих доказательств | **Подтверждено [код][прогон]** | Минимум одна цитата требуется только для `SUPPORTED`/`CONTRADICTED` (`lib/server/gemini-review-core.ts:319`, `lib/api.ts:517`). Прогон: `MIXED` с пустым `evidence` принят | Среднее: «источники расходятся» без показанного расхождения |
| 4 | Верхний ML-label может противоречить вложенному вердикту источников | **Подтверждено [код][прогон]**, смягчено | `label`/`confidence` верхнего уровня — ML (`lib/server/analysis-routing.ts:43-46`). Прогон: верх `REAL 0.91`, `geminiReview.label: FAKE`. Заголовок, отчёт, Telegram и история используют публичный вывод (`lib/api.ts:87-96`, `components/AnalyzerWorkspace.tsx:259`, `lib/server/telegram-core.ts:198`) | Низкое в текущем UI, высокое для любого нового клиента API |
| 5 | Устаревшие v3-оценки могут нести несогласованные метки | **Подтверждено [код][прогон]**, смягчено | Для v3 нет сверки label с утверждениями (`lib/api.ts:512-537` — только `modern`), и публичный вывод берёт `review.label` (`lib/api.ts:90-91`). Прогон через настоящий `analyzeText` с подменённым `fetch`: v3 `REAL` + утверждение `CONTRADICTED` → публичный вывод `REAL`. Сервер v3 больше не создаёт (`lib/server/gemini-review-core.ts:21`) | Низкое: нужен старый или подменённый сервер |
| 6 | Испорченный ответ провайдера выглядит как пустая выдача | **Подтверждено [код][прогон]** | `parseEvidence` возвращает `null` и для пустого, и для неправильного ответа (`lib/server/tavily-search.ts:72-75`, `:105`), оба → `no-search-results` (`:168-171`). Прогон: `results` не массив, нет `query`, переименованное поле → `no-search-results`; только невалидный JSON → `search-error` | Среднее: смена схемы Tavily выглядит как «ничего не найдено», мониторинг её не увидит |
| 7 | Смещения ML-доказательств различаются в Python и JS для части Unicode | **Подтверждено [прогон]**, уточнено | Python считает кодовые точки, клиент сравнивает `slice` в UTF-16 (`lib/api.ts:651-657`). Кроме того, Pydantic `strip_whitespace` (`ml/src/rufact_ml/schemas.py:11-14`) обрезает U+0085 и U+001C, а `String.prototype.trim` — нет, и наоборот для U+FEFF. Прогон: 15 из 2949 выделений отброшены клиентом, все в текстах с эмодзи | Низкое: выделение молча пропадает, неверного выделения нет |
| 8 | Выделение признаков может попадать в чужие подстроки | **Подтверждено [код][прогон]** | `_find_span` ищет первое вхождение без границ слова (`ml/src/rufact_ml/model.py:273-282`). Прогон: 57 из 2949 выделений не на границе слова, например признак «до» внутри «подорожает», «in» внутри «According» | Низкое: блок признаков свёрнут, но показывает неверный фрагмент |
| 9 | 11 узбекских «трудных» фикстур попали в русский или английский классификатор | **Подтверждено [прогон]** | Оба детектора на `tests/fixtures/language-redteam.json`: 5 латинских → `en`/`en`, 6 кириллических → `ru`/`ru`; в обычном корпусе 0 | Среднее: нарушает инвариант «узбекский без ML» для неоднозначных текстов |
| 10 | 4 русских текста: Next.js — русский, FastAPI — английский | **Подтверждено [прогон]** | Next.js всегда шлёт `language: "auto"` (`app/api/analyze/route.ts:107`), FastAPI выбирает модель по своей эвристике (`ml/src/rufact_ml/main.py:128-134`), `isAnalysisPayload` не сверяет язык (`app/api/analyze/route.ts:84-99`). Все 4 — в redteam, например перечисление латинских брендов в русской фразе | Низкое по частоте, но русский текст получает английскую модель |
| 11 | Русская внешняя точность около 80,89 % на 157 примерах | **Подтверждено [код]** | `ml/artifacts/metrics.json:90-100`: accuracy 0,808917, 95 % ДИ 0,745–0,866; вложенная кросс-валидация на 157 казахстанских текстах, классы смешаны с источником (ограничения в том же файле). Я не пересчитывал | Это не точность в продакшене |
| 12 | Английская точность около 65,06 %, 219 из 460 настоящих примеров помечены FAKE | **Подтверждено [код]** | `ml/artifacts/en/metrics.json:203-226`: accuracy 0,650591, матрица ошибок `[[241, 219], [136, 420]]` — строка REAL: 241 верно, 219 как FAKE (47,6 %) | Почти половина правдивых английских утверждений получает «высокий риск» |

### 1.5 Дополнительные находки этого ревью

- **F1 [прогон].** На фикстурах 63 текста, которые Next.js распознал как `ru`/`en`, FastAPI
  отклоняет с 422 (58 русских: 36 он считает узбекскими, 22 — `unknown`). Эти тексты молча
  остаются без статистического сигнала. Причина та же, что в № 9-10: два детектора.
- **F2 [код].** Поисковый запрос — сам текст пользователя. Для узбекского текста не
  создаются варианты в другой письменности или на другом языке; для русского и английского —
  тоже. Это главный рычаг качества поиска (раздел 6).
- **F3 [код].** `primary-unavailable` есть в типах и текстах интерфейса
  (`lib/gemini-review.ts:48`, `lib/verdict-copy.ts:168`), но сервер его не создаёт.
- **F4 [код].** Лицензии обучающих данных: LIAR — «Research purposes only… Not commercially
  cleared» (`ml/artifacts/en/metrics.json:18`, `:267`), Taiga — «personal/research use»
  (`ml/artifacts/metrics.json:12`). При приёме пожертвований Stars и публичном сервисе это
  юридический риск; оценку должен дать юрист **[не проверено]**.
- **F5 [код].** ML-сервис хранит кэш повторов JWT в памяти процесса
  (`ml/src/rufact_ml/auth.py:109-116`), а TrustedHost включается только при заданном
  `RUFACT_ALLOWED_HOSTS` (`ml/src/rufact_ml/main.py:71-75`). При переходе на несколько
  процессов или воркеров кэш повторов нужно вынести в общее хранилище.

---

## 2. Целевая архитектура

### 2.1 Принципы

1. **Вердикт выносят только доказательства.** Статистические модели не решают, истинно ли
   утверждение; они помогают искать, ранжировать и проверять (эмбеддинги, реранкер, NLI,
   дубликаты).
2. **Детерминированное важнее вероятностного.** Всё, что можно проверить правилом
   (существование источника, точность цитаты, совпадение чисел, дат, единиц, отрицания,
   период действия источника), проверяет код, а не LLM.
3. **Полноту считает сервер.** Число найденных и проверенных утверждений и доля покрытого
   текста вычисляются по позициям цитат, а не объявляются моделью.
4. **Авторитет ограничен областью.** Официальный источник весит больше только в своей теме,
   юрисдикции и за свой период.
5. **Сохранить существующее.** Интерфейс, текущий контракт `/api/analyze` (как v4-совместимый),
   Stars, лимиты, CSRF, сервисный JWT, изоляцию секретов.
6. **Модульный монолит.** Один Next.js, один Python-сервис с воркерами, одна PostgreSQL, тот
   же Redis для лимитов. Без микросервисов и Kubernetes.

### 2.2 Компоненты

```mermaid
flowchart TB
  subgraph Vercel[Next.js на Vercel]
    UI[Интерфейс и AI-чат]
    API["/api/analyze (v4), /api/v2/checks (v5)"]
    TG["/api/telegram/webhook + Stars"]
    INT["/api/internal/telegram/deliver"]
  end
  subgraph Py[Python verification service, Docker]
    VAPI[FastAPI: /internal/v1/*]
    W[Воркеры Procrastinate]
    CL[claims, languages, entities]
    RT[retrieval, evidence, verdicts]
    PR[providers: Tavily, Gemini, CBU, Fact Check]
    CO[collectors: официальные сайты; пересланные посты Telegram]
    STAT[classifiers: текущие RU/EN TF-IDF, экспериментально]
  end
  PG[(PostgreSQL + pgvector)]
  RD[(Upstash Redis: лимиты, дедупликация Telegram)]
  EXT[(Tavily, Gemini, cbu.uz, Google Fact Check)]
  UI --> API
  API -->|HS256 JWT, тело с хешем| VAPI
  TG -->|enqueue через VAPI| VAPI
  VAPI --> PG
  W --> PG
  W --> PR --> EXT
  W --> CO --> EXT
  W -->|подписанный callback| INT --> TGAPI[(Telegram Bot API)]
  API --> RD
  TG --> RD
```

Почему так:

- **Секреты не расползаются.** Токен бота и Stars остаются только в Vercel, как сейчас
  (`app/api/telegram/webhook/route.ts:11-12`). Ключи Tavily и Gemini переезжают в Python-сервис
  (где идёт конвейер) и удаляются из Vercel после переключения. Доступ к БД есть только у
  Python-сервиса; Next.js читает результаты через внутренний API с JWT.
- **Один Python-сервис.** Текущий `rufact_ml` становится модулем `classifiers` того же
  сервиса, а не вторым сервисом.

### 2.3 Конвейер проверки

```mermaid
flowchart TD
  I[Текст, ссылка или пост] --> N[0. Нормализация: NFC, апострофы, письменность; цитаты не меняются]
  N --> LID[1. Язык и письменность: один детектор для всего сервиса]
  LID --> AR{Арифметика?}
  AR -->|да| CALC[Точное вычисление]
  AR -->|нет| CE[2. Извлечение утверждений: LLM со схемой + проверка цитат кодом]
  CE --> CW[3. Отбор проверяемых: факт или мнение, приоритет, бюджет]
  CW --> ENT[4. Сущности, тема, юрисдикция, даты, числа: правила + реестр + LLM-поля]
  ENT --> SEL[5. Выбор источников: реестр → маршруты]
  SEL --> T1[6a. Целевые: API ЦБ, lex.uz, сайты ведомств, официальный Telegram]
  SEL --> KB[6b. Локальная база: гибридный поиск]
  T1 --> EV[7. Оценка доказательств: реранкер, совпадение чисел и дат, авторитет в области]
  KB --> EV
  EV -->|не хватает| WEB[8. Веб-поиск по утверждению с вариантами запроса]
  WEB --> EV
  EV --> CMP[9. Сравнение источников: независимость, конфликты, даты]
  CMP --> AS[10. Оценка по утверждению: LLM только по отобранным фрагментам]
  AS --> VAL[11. Независимая проверка: детерминированный валидатор + NLI]
  VAL -->|провал| AS
  VAL --> AGG[12. Агрегация: заголовок по правилам, счётчики, полнота]
  AGG --> OUT[Результат v5 + совместимый v4]
```

Отличия от предложения ревьюера:

- **Шаги 2-4 объединены в один вызов LLM** с жёсткой схемой: извлечение утверждений
  (точные цитаты), тип, сущности, даты, числа, тема и юрисдикция. Каждое поле затем
  проверяется кодом (цитата — `restoreClaimQuote`, числа — по исходному тексту). Отдельные
  модели NER на этом этапе не нужны: для узбекского их качество неизвестно **[не проверено]**.
- **Ограничение на число утверждений — бюджетное, а не схемное.** Извлекаем все, проверяем
  до N (предлагаю 12) по приоритету: числа, даты, официальные решения, имена. Остальные
  честно показываются как «найдено, но не проверено» и делают полноту частичной.
- **«Независимая проверка» — это код и NLI, а не второй LLM.** Второй LLM той же модели не
  независим и удваивает цену. LLM-повтор допускается только при провале валидатора (одна
  попытка) и как опция для утверждений с высоким воздействием.
- **Сравнение источников до оценки.** Группы независимости (перепечатки одного сообщения —
  один источник), конфликты и даты вычисляются до LLM и передаются ему как факты.

### 2.4 Синхронный и асинхронный режим

Многоэтапная проверка не помещается в 30 с одного запроса. Предлагаю:

```mermaid
sequenceDiagram
  participant B as Браузер
  participant N as Next.js /api/v2/checks
  participant P as Python /internal/v1
  participant Q as Очередь (PostgreSQL)
  participant W as Воркер
  B->>N: POST {text, locale}
  N->>N: origin, лимит, тип, размер, поля (как сейчас)
  N->>P: POST /internal/v1/checks (JWT, хеш тела)
  P->>Q: defer(check_id), idempotency key
  P-->>N: 202 {checkId, pollAfterMs}
  N-->>B: 202 {checkId}
  W->>Q: взять задание
  W->>W: этапы 0-12, сохранение промежуточных результатов
  loop каждые 1-2 с, максимум 90 с
    B->>N: GET /api/v2/checks/{id}
    N->>P: GET /internal/v1/checks/{id}
    P-->>N: {status: running|complete|partial|failed, stage}
    N-->>B: то же, без внутренних деталей
  end
```

- Опрос, а не SSE: проще за прокси Vercel и для повторов **[оценка]**. SSE можно добавить позже.
- `next/server` `after()` не заменяет очередь: он работает в пределах `maxDuration` маршрута
  [док. 13.12, `node_modules/next/dist/docs/01-app/03-api-reference/04-functions/after.md`].
- Текущий `/api/analyze` остаётся синхронным и v4-совместимым. На время миграции он вызывает
  «быстрый профиль» нового конвейера с бюджетом 20 с и до 3 утверждений, а если не успевает —
  возвращает частичный результат с честной полнотой.

### 2.5 Telegram с асинхронными заданиями

```mermaid
sequenceDiagram
  participant T as Telegram
  participant N as Next.js webhook
  participant P as Python
  participant W as Воркер
  T->>N: update (секрет в заголовке)
  N->>N: платёж? → обработать сразу, как сейчас
  N->>P: enqueue(check, chat_ref) — только для сообщений
  N-->>T: 200 (без ожидания проверки)
  N->>T: sendMessage «проверяю…» (опционально)
  W->>W: конвейер
  W->>N: POST /api/internal/telegram/deliver (JWT, хеш тела)
  N->>T: sendMessage с результатом
```

Это убирает 503-ретраи при долгой проверке (`app/api/telegram/webhook/route.ts:53-55`) и
оставляет токен бота только в Vercel. Платёжные обновления не трогаются.

### 2.6 Стек: предложение ревьюера и решение

| Компонент | Ревьюер | Решение | Причина |
| --- | --- | --- | --- |
| Web | Next.js | Оставить | Интерфейс и Stars уже работают |
| API и ML | FastAPI | Оставить, расширить до verification service | Есть JWT, Docker, тесты |
| БД | PostgreSQL + pgvector | Принять (фаза 4) | Одна система для данных, очереди и векторов |
| ORM, миграции | SQLAlchemy 2, Alembic | Принять | Стандарт; `pgvector-python` поддерживает SQLAlchemy [док. 13.12] |
| Очередь | Celery или Dramatiq | **Procrastinate (PostgreSQL)** | Без брокера; периодические задачи, блокировки, повтор зависших заданий [док. 13.12, context7 `/procrastinate-org/procrastinate`]. Celery/Dramatiq на Upstash требуют TCP и тратят команды на опрос **[оценка]** |
| Redis | Redis | Оставить Upstash только для лимитов и Telegram-дедупликации | Как сейчас (`lib/server/rate-limit.ts`, `lib/server/telegram.ts:15-41`) |
| HTTP | HTTPX | Принять | Таймауты, лимиты размера, контроль редиректов (SSRF, раздел 10) |
| Схемы | Pydantic, Zod | Принять; общий JSON Schema v5, из него типы TS и Pydantic | Один источник истины для контракта |
| Извлечение текста | Trafilatura | Принять для HTML; лицензию проверить (раздел 9.4) | Даты публикации из метаданных страниц |
| Наблюдаемость | OpenTelemetry, Sentry | Фаза 2; Sentry с удалением текста пользователя | Без текста, токенов и ключей в событиях |
| Контейнеры | Docker | Оставить | Уже есть `ml/Dockerfile` |

### 2.7 Раскладка кода

Предложение ревьюера `services/verification/{api,claims,…}` разумно, но перенос `ml/` в
новый путь сломает `render.yaml`, Dockerfile, скрипты и тесты одновременно. Предлагаю
переименование отдельным шагом после стабилизации:

```text
ml/                                  # фазы 1-3: тот же корень, тот же Dockerfile
  src/rufact_ml/                     # остаётся: classifiers (текущие модели)
  src/rufact_verify/                 # новый пакет
    api/          # FastAPI-роутеры /internal/v1/*
    contracts/    # Pydantic из общего JSON Schema v5
    languages/    # детектор (порт текущей модели), нормализация, транслитерация
    claims/       # извлечение, отбор, проверка цитат
    entities/     # сущности, даты, числа, единицы (правила + реестр)
    registry/     # загрузка и проверка реестра
    retrieval/    # планировщик запросов, KB, веб, реранкер
    evidence/     # оценка, независимость, конфликты, временная валидность
    verdicts/     # оценка по утверждению, валидатор, агрегатор
    providers/    # tavily, gemini, cbu, factcheck — с учётом расхода
    collectors/   # официальные сайты, telegram
    storage/      # SQLAlchemy-модели, репозитории
    workers/      # задания Procrastinate
  tests/
registry/                            # версионируемый реестр (YAML), ревью через PR
contracts/verification-v5.schema.json
```

Фаза 7: переименовать `ml/` в `services/verification/` одним коммитом вместе с
`render.yaml` и CI.

---

## 3. Схема базы данных

PostgreSQL с расширениями `vector`, `pg_trgm`, `unaccent`. `pg_trgm` поставляется как
доверенный модуль из приложения «Additional Supplied Modules» [док. 13.12]; доступность
`vector` и версии зависит от хостинга (раздел 9.4).

```sql
-- Реестр (зеркало registry/*.yaml; источник истины — репозиторий)
CREATE TABLE registry_versions (
  id            bigserial PRIMARY KEY,
  git_commit    text NOT NULL UNIQUE,
  loaded_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE organizations (
  id             text PRIMARY KEY,               -- 'uz.cbu'
  kind           text NOT NULL,                  -- government|regulator|court|statistics|ministry|hokimiyat|parliament|media|international|person
  names          jsonb NOT NULL,                 -- {"uz-latn": "...", "uz-cyrl": "...", "ru": "...", "en": "..."}
  jurisdiction   text NOT NULL,                  -- 'UZ', 'UZ-TK' (ISO 3166-2), 'INT'
  authority      jsonb NOT NULL,                 -- [{topic, claim_types[], level: primary|secondary}]
  valid_from     date,
  valid_to       date,                           -- реорганизации ведомств
  successor_id   text REFERENCES organizations(id),
  registry_version_id bigint NOT NULL REFERENCES registry_versions(id)
);

CREATE TABLE organization_aliases (
  organization_id text NOT NULL REFERENCES organizations(id),
  alias           text NOT NULL,                 -- как в тексте
  alias_norm      text NOT NULL,                 -- нормализованный, в латинице
  language        text NOT NULL,
  script          text NOT NULL,
  PRIMARY KEY (organization_id, alias_norm)
);
CREATE INDEX organization_aliases_trgm ON organization_aliases USING gin (alias_norm gin_trgm_ops);

CREATE TABLE organization_channels (            -- домены и Telegram
  id               bigserial PRIMARY KEY,
  organization_id  text NOT NULL REFERENCES organizations(id),
  channel_type     text NOT NULL,                -- domain|telegram|api
  value            text NOT NULL,                -- 'cbu.uz' | '@channel' + numeric id
  telegram_peer_id bigint,                       -- числовой id канала, не только username
  verified_by      text NOT NULL,                -- способ: link-from-official-site|official-directory|manual
  verification_evidence text NOT NULL,           -- URL страницы-доказательства
  verified_at      date NOT NULL,
  reviewers        text[] NOT NULL,              -- два человека
  valid_from       date, valid_to date,
  UNIQUE (channel_type, value)
);

-- Источники и фрагменты
CREATE TABLE sources (
  id              bigserial PRIMARY KEY,
  url             text NOT NULL,
  canonical_url   text NOT NULL,
  domain          text NOT NULL,
  organization_id text REFERENCES organizations(id),
  origin          text NOT NULL,                 -- web_search|official_crawl|telegram|api|user_link
  title           text,
  published_at    timestamptz,
  modified_at     timestamptz,
  date_confidence text NOT NULL DEFAULT 'unknown', -- meta|visible|inferred|unknown
  retrieved_at    timestamptz NOT NULL,
  language        text, script text,
  content_sha256  text NOT NULL,
  storage_policy  text NOT NULL,                 -- snippet|fulltext|metadata_only (по условиям сайта)
  fetch_status    text NOT NULL,
  UNIQUE (canonical_url, content_sha256)
);
CREATE INDEX sources_org_date ON sources (organization_id, published_at DESC);

CREATE TABLE passages (
  id           bigserial PRIMARY KEY,
  source_id    bigint NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  ordinal      int NOT NULL,
  text         text NOT NULL,
  text_norm    text NOT NULL,                    -- апострофы, письменность → латиница
  char_start   int NOT NULL, char_end int NOT NULL,
  language     text, script text,
  numbers      jsonb,                            -- [{value, unit, span}]
  dates        jsonb,                            -- [{date, granularity, span}]
  tsv_simple   tsvector GENERATED ALWAYS AS (to_tsvector('simple', text_norm)) STORED,
  tsv_ru       tsvector GENERATED ALWAYS AS (to_tsvector('russian', text)) STORED,
  tsv_en       tsvector GENERATED ALWAYS AS (to_tsvector('english', text)) STORED
);
CREATE INDEX passages_tsv_simple ON passages USING gin (tsv_simple);
CREATE INDEX passages_tsv_ru ON passages USING gin (tsv_ru);
CREATE INDEX passages_tsv_en ON passages USING gin (tsv_en);
CREATE INDEX passages_trgm ON passages USING gin (text_norm gin_trgm_ops);

CREATE TABLE embedding_models (
  id text PRIMARY KEY, hf_repo text, revision text, dims int, licence text, active boolean
);
CREATE TABLE passage_embeddings (
  passage_id bigint REFERENCES passages(id) ON DELETE CASCADE,
  model_id   text REFERENCES embedding_models(id),
  embedding  halfvec(1024) NOT NULL,
  PRIMARY KEY (passage_id, model_id)
);
CREATE INDEX passage_embeddings_hnsw ON passage_embeddings USING hnsw (embedding halfvec_cosine_ops);

-- Telegram: только для варианта D раздела 5 (каналы партнёров, бот-администратор).
-- Для пересланных пользователем постов (вариант A) хватает полей проверки в checks.
CREATE TABLE telegram_posts (
  id              bigserial PRIMARY KEY,
  channel_id      bigint NOT NULL REFERENCES organization_channels(id),
  message_id      bigint NOT NULL,
  url             text NOT NULL,                 -- https://t.me/<username>/<id>
  posted_at       timestamptz NOT NULL,
  first_seen_at   timestamptz NOT NULL,
  last_checked_at timestamptz NOT NULL,
  deleted_at      timestamptz,
  source_id       bigint REFERENCES sources(id),
  UNIQUE (channel_id, message_id)
);
CREATE TABLE telegram_post_versions (           -- правки сохраняются, не перезаписываются
  post_id    bigint REFERENCES telegram_posts(id) ON DELETE CASCADE,
  edit_date  timestamptz,
  text       text NOT NULL,
  text_sha256 text NOT NULL,
  observed_at timestamptz NOT NULL,
  PRIMARY KEY (post_id, text_sha256)
);

-- Проверки
CREATE TABLE checks (
  id               uuid PRIMARY KEY,
  channel          text NOT NULL,                -- web|telegram|api
  status           text NOT NULL,                -- queued|running|complete|partial|failed
  stage            text,
  input_sha256     text NOT NULL,
  input_text       text,                         -- NULL через 24 ч после завершения (D2)
  input_language   text, input_script text,
  locale           text NOT NULL,
  pipeline_version text NOT NULL,
  registry_version_id bigint REFERENCES registry_versions(id),
  headline         text,                         -- агрегированный заголовок
  coverage         jsonb,
  created_at       timestamptz NOT NULL DEFAULT now(),
  completed_at     timestamptz,
  purge_after      timestamptz NOT NULL,
  idempotency_key  text UNIQUE
);
CREATE INDEX checks_purge ON checks (purge_after) WHERE input_text IS NOT NULL;

CREATE TABLE check_claims (
  id            bigserial PRIMARY KEY,
  check_id      uuid NOT NULL REFERENCES checks(id) ON DELETE CASCADE,
  ordinal       int NOT NULL,
  quote         text,                            -- очищается вместе с input_text
  span_start_utf16 int, span_end_utf16 int,
  kind          text NOT NULL,                   -- FACTUAL|OPINION|PREDICTION|QUESTION
  checked       boolean NOT NULL,
  skip_reason   text,
  verdict       text,
  entities      jsonb, dates jsonb, numbers jsonb,
  topic text, jurisdiction text,
  claim_fingerprint text,                        -- для поиска повторов (MinHash/эмбеддинг)
  validation    jsonb NOT NULL                   -- результаты валидатора (раздел 7.7)
);

CREATE TABLE evidence_links (
  check_claim_id bigint REFERENCES check_claims(id) ON DELETE CASCADE,
  passage_id     bigint REFERENCES passages(id),
  stance         text NOT NULL,                  -- supports|refutes|context|conflicts
  quote          text NOT NULL,
  quote_start int NOT NULL, quote_end int NOT NULL,
  authority      text NOT NULL,                  -- in_scope|out_of_scope|unknown
  independence_group text NOT NULL,
  PRIMARY KEY (check_claim_id, passage_id, quote_start)
);

CREATE TABLE provider_calls (                    -- учёт расхода без содержимого
  id bigserial PRIMARY KEY,
  check_id uuid REFERENCES checks(id) ON DELETE SET NULL,
  provider text NOT NULL, operation text NOT NULL,
  status text NOT NULL, latency_ms int,
  units jsonb,                                   -- {"tavily_credits": 1} | {"input_tokens": .., "output_tokens": ..}
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Оценка качества
CREATE TABLE eval_items (id text PRIMARY KEY, dataset text, split text, payload jsonb, licence text);
CREATE TABLE eval_runs  (id bigserial PRIMARY KEY, pipeline_version text, dataset text, metrics jsonb, created_at timestamptz DEFAULT now());
```

Пояснения:

- **Хранение текста пользователя** задано решением D2 (принято 13.12.2026):
  `input_text` и цитаты удаляются через 24 часа после завершения (столько нужно для опроса и
  доставки в Telegram), остаются хеш, вердикты, счётчики и расход. Публичный архив — отдельная
  таблица, куда запись попадает только через редактора.
- **Смещения в UTF-16** хранятся для клиента на JS; это закрывает класс ошибок № 7.
- **Очередь** Procrastinate создаёт свои таблицы миграцией библиотеки.
- **Размерность 1024** соответствует BGE-M3 и multilingual-e5-large [док. 13.12, карточки
  моделей, раздел 9.4]; HNSW по `halfvec` поддерживается до 4000 измерений, по `vector` — до
  2000 [док. 13.12, context7 `/pgvector/pgvector`].

---

## 4. Реестр официальных источников

### 4.1 Оценка уровней ревьюера

| Предложение | Решение | Обоснование |
| --- | --- | --- |
| Уровень 1: официальные первоисточники | **Принять** с правилом области | Ведомство авторитетно в том, что оно решило, опубликовало или установило; не в оценке собственной эффективности и не в событиях, где оно сторона |
| Уровень 2: шесть узбекских изданий | **Изменить**: внутренний список с методикой, без публичного рейтинга изданий | Публичный «второй сорт» для конкретных СМИ — редакционный и юридический риск; критерии (редакция, исправления, контакты) должны быть записаны |
| Уровень 3: Reuters, AP, BBC, ООН, Всемирный банк, наука | **Изменить**: не «ниже» узбекских СМИ, а другая область | Для международных событий они авторитетнее; для решения хокимията — нет |
| Уровень 4: веб и соцсети с низким весом | **Принять** | Нужны для поиска первоисточника, не как доказательство |
| «Официальный авторитетен только в своей области» | **Принять** — это ядро модели | — |

### 4.2 Модель авторитета

Авторитет — это не число у домена, а ответ на вопрос: «может ли этот источник установить
*этот тип* утверждения *в этой теме* для *этой юрисдикции* на *эту дату*?»

```text
authority(source, claim) =
  primary      если org.authority содержит (claim.topic, claim.claim_type)
               и claim.jurisdiction ⊆ org.jurisdiction
               и claim.date ∈ [org.valid_from, org.valid_to]
               и канал проверен (organization_channels.verified_*)
  secondary    если источник — редакция с методикой или международная организация в своей теме
  context      иначе
```

Типы утверждений (`claim_type`): `official_decision` (указ, постановление, ставка),
`official_statistic`, `official_statement` (что ведомство заявило), `event`, `quote`
(что сказал человек), `scientific`, `other`.

Правила агрегации:

- Для `official_decision` и `official_statistic` первичный источник в области достаточен для
  `SUPPORTED`/`CONTRADICTED`.
- Для `official_statement` первичный источник доказывает, что **заявление было**, но не что
  оно верно. Результат формулируется как «ведомство заявило», а не «подтверждено».
- Для `event` нужны два независимых источника или один первичный в области.
- Конфликт первичного и независимых источников даёт `CONFLICTING`, а не победу официального.

### 4.3 Формат записи

```yaml
# registry/organizations/uz.cbu.yaml
id: uz.cbu
kind: regulator
names:
  uz-latn: Oʻzbekiston Respublikasi Markaziy banki
  uz-cyrl: Ўзбекистон Республикаси Марказий банки
  ru: Центральный банк Республики Узбекистан
  en: Central Bank of the Republic of Uzbekistan
aliases: [ЦБ, ЦБ РУз, Markaziy bank, Марказий банк, CBU]
jurisdiction: UZ
authority:
  - topic: exchange_rates
    claim_types: [official_decision, official_statistic]
  - topic: monetary_policy
    claim_types: [official_decision, official_statement]
channels:
  - type: domain
    value: cbu.uz
    verified_by: official-directory
    verification_evidence: <URL страницы gov.uz со ссылкой на cbu.uz>
    verified_at: 2027-01-15
    reviewers: [<человек 1>, <человек 2>]
  - type: api
    value: https://cbu.uz/uz/arkhiv-kursov-valyut/json/
    verified_by: link-from-official-site
languages: [uz-latn, uz-cyrl, ru, en]
valid_from: null
valid_to: null
```

Примеры маршрутов:

| Утверждение | Маршрут | Доказательство |
| --- | --- | --- |
| «Курс доллара 13 000 сумов на 5 января» | `uz.cbu` → API курсов за дату | Число из ответа API, сравнение с допуском по единице и дате |
| «Президент подписал указ о…» | `uz.president` + `uz.lex` | Номер и дата документа на lex.uz; новость на president.uz — дополнительно |
| «Инфляция за 2026 год 8 %» | `uz.stat`, `uz.cbu` (в своей теме) | Таблица или релиз с датой |
| «Налог на … отменён» | `uz.soliq` + `uz.lex` | Документ и дата вступления в силу |
| «Хокимият Ташкента закрывает рынок» | хокимият города + новости | Первичный канал хокимията; иначе два независимых СМИ |

### 4.4 Проверка и управление

- **Происхождение канала обязательно.** Домен или Telegram-канал записывается официальным,
  только если есть ссылка с уже проверенного официального ресурса (например, страница ведомства
  на gov.uz) или официальный справочник. Название канала само по себе ничего не доказывает —
  это уже записано в коде (`lib/server/uzbek-sources.ts:1-4`).
- **Числовой id Telegram-канала** хранится вместе с username: username можно сменить и занять.
- **Два рецензента** на каждое изменение (PR с обязательным ревью), один знает узбекский.
- **Периоды действия.** Ведомства в Узбекистане переименовываются и объединяются; запись
  закрывается `valid_to` и указывает преемника, а не удаляется.
- **Повторная проверка** раз в квартал задачей, которая проверяет доступность доменов и что
  ссылка-доказательство всё ещё на месте; провал снимает статус `primary` до ручной проверки.
- **Старт:** 30-50 записей (администрация президента, правительство, lex.uz, ЦБ, статистика,
  налоговая, 10-15 министерств, хокимияты Ташкента и областей, Олий Мажлис). Список доменов из
  ревью ревьюера — кандидаты, ни один не проверен в этой работе **[не проверено]**.

### 4.5 Политика для СМИ

Список изданий (Kun.uz, Gazeta.uz, Daryo.uz, Spot.uz, Qalampir.uz, Podrobno.uz и другие)
хранится как `kind: media` с полями методики: есть ли редакция и контакты, политика
исправлений, разделение новостей и рекламы. Он влияет на ранжирование и на правило «двух
независимых источников», но в интерфейсе издание никогда не помечается как «надёжное» или
«ненадёжное» — показывается только, что оно не первичный источник для данного утверждения.

---

## 5. Возможность работы с Telegram

### 5.1 Что предлагал ревьюер

Отдельный сборщик авторизованных публичных объявлений: исходный URL, время, правки и
личность источника; кандидаты — Telethon и Bot API; не предполагать, что Bot API читает
историю чужих каналов.

### 5.2 Факты из документации (проверено 13.12.2026)

**Bot API** (`core.telegram.org/bots/api`, версия 10.5 от 22.11.2026):

- метода чтения истории канала нет; бот получает `channel_post` и `edited_channel_post` только
  для каналов, где он участник, и только с момента вступления; непрочитанные обновления
  хранятся не дольше 24 часов [док. 13.12];
- единственный новый метод чтения, `getUserPersonalChatMessages`, отдаёт до 20 сообщений из
  личного чата, который пользователь добавил в профиль, — для каналов он не подходит [док. 13.12];
- у пересланного сообщения есть `forward_origin`; для канала это `MessageOriginChannel` с
  `chat` (числовой `id`, необязательный `username`), `message_id`, `date` и необязательным
  `author_signature`; канал с `has_protected_content` запрещает пересылку [док. 13.12, по
  сводке страницы; поле `id` и `username` у `Chat` — дословно].

**MTProto-клиенты** (`core.telegram.org/api/terms`, `core.telegram.org/api/obtaining_api_id`):

- §1.5 условий API запрещает использовать, получать или агрегировать данные Telegram для
  обучения, дообучения, разработки **или применения** моделей ИИ и ML [док. 13.12];
- `api_id` привязан к номеру телефона; аккаунты неофициальных клиентов ставятся «под
  наблюдение»; численных лимитов нет, только `FLOOD_WAIT` [док. 13.12];
- Telethon 1.46.0 (17.11.2026, MIT), ветка 1.x «в основном в режиме поддержки», репозиторий на
  GitHub заархивирован 21.02.2026 и перенесён на Codeberg [док. 13.12].

**Условия для разработчиков ботов** (`telegram.org/tos/bot-developers`):

- §4.3: нельзя собирать и обрабатывать данные сверх необходимого; создание наборов данных,
  моделей ML и AI-продуктов запрещено всегда, пример — сбор контента публичных групп и
  каналов; данные, которые пользователь прислал сам, допустимы с явным и отзываемым согласием
  [док. 13.12];
- §4: нужна политика конфиденциальности; §4.2: удалять данные по запросу; §4.4: шифровать
  данные при хранении [док. 13.12].

Это мой пересказ, не юридическое заключение.

### 5.3 Варианты и решение

| Вариант | Что даёт | Ограничения | Решение |
| --- | --- | --- | --- |
| **A. Пользователь пересылает пост боту** | Подлинность: `forward_origin.chat.id` сверяется с числовым id канала в реестре → «пост действительно из официального канала X»; текст поста проверяется как обычно | Только присланные посты; правки после пересылки не видны; защищённые каналы не пересылаются | **Принять** (фаза 6). Текст прислал сам пользователь — это ближе всего к разрешённому §4.3; согласие на обработку уже описано в `/privacy` бота (`lib/server/telegram-core.ts:25`), формулировку проверить юристом |
| **B. Ссылка `t.me/...` на сайте** | Удобно для веба | Получение текста поста по ссылке — автоматический доступ к данным Telegram | **Частично**: проверяем только формат ссылки и канал по реестру; текст пользователь вставляет сам. Загрузку поста по ссылке — только после юридической оценки |
| **C. Официальные сайты вместо каналов** | Многие объявления дублируются на сайтах ведомств | Не все и с задержкой | **Принять как основной путь** для официальных объявлений (сборщик сайтов, фаза 5) |
| **D. Бот-администратор в каналах партнёров** | Законное получение `channel_post` с момента добавления | Нужно согласие владельца канала; §4.3 всё равно ограничивает хранение и AI-обработку | **Только по договорённости** с ведомством и после юриста |
| **E. MTProto-сборщик (Telethon) истории реестровых каналов** | Полная история, правки, время | Прямо противоречит §1.5 (применение моделей ИИ к данным Telegram); риск бана аккаунта; библиотека в режиме поддержки | **Отклонено** (решение D3, 13.12.2026) |

**Решение D3 (принято владельцем 13.12.2026).** Сбор истории каналов не строится. Telegram
используется только для пересланных пользователем постов (вариант A: `forward_origin`
сверяется с реестром) и, по договорённости, для каналов партнёров (вариант D). Сборщик на
MTProto/Telethon (вариант E) не строится.

### 5.4 Что хранить для пересланного поста

Только то, что нужно для проверки и ответа: числовой id канала, `message_id`, `date`,
построенный URL `https://t.me/<username>/<message_id>` (если есть username), совпадение с
реестром, текст — по тому же сроку хранения, что и текст пользователя (D2). Таблицы
`telegram_posts` и `telegram_post_versions` в разделе 3 нужны только при варианте D; для
варианта A достаточно полей в `checks`.

### 5.5 Что нужно изменить в коде бота

Сейчас бот принимает только личные текстовые сообщения (`lib/server/telegram-core.ts:79-86`).
Для варианта A парсер должен читать `forward_origin` и `caption`; ответ должен отдельно
говорить «источник подтверждён: официальный канал X» и «содержание проверено: …», потому что
подлинный пост ведомства может содержать заявление, а не установленный факт (раздел 4.2).

---

## 6. Многоязычная стратегия поиска

### 6.1 Нормализация (детерминированная, без изменения цитат)

Нормализованная форма используется только для поиска и сравнения; пользователю и в
доказательствах показывается исходный текст.

1. **Unicode:** NFC для сравнения цитат (как сейчас, `lib/claim-text.ts:3`), NFKC только для
   признаков поиска.
2. **Апострофы узбекской латиницы:** `ʻ ʼ ' ‘ ’ \` ´ ʹ ʽ ′` → один символ (сейчас это уже делают
   `lib/text-language-features.ts:13` и `ml/src/rufact_ml/model.py:35-44`; объединить в одну
   таблицу, общую для TS и Python, с тестом совпадения).
3. **Письменность:** транслитерация кириллица ↔ латиница по официальной таблице с
   контекстными правилами: `е` в начале слова и после гласной → `ye`, иначе `e`; `ц` → `s`
   или `ts`; `ё ю я` → `yo yu ya`; `ш ч` → `sh ch`; `ў` → `oʻ`, `ғ` → `gʻ`, `қ` → `q`,
   `ҳ` → `h`; обратное направление с разрешением `sh`/`s+h` по словарю исключений. Таблицу
   утверждает носитель языка (D5).
4. **Варианты набора:** `o'`/`o‘`/`ó`/`o`, `g'`, буквы без диакритики (`ozbekiston`),
   смешанные буквы двух письменностей в одном слове (уже учитываются детектором,
   `lib/text-language.ts:86`).
5. **Даты и числа:** узбекские месяцы обеих письменностей (yanvar/январь…), форматы
   `5-yanvar`, `5 январда`, `2026 yil`, разделители тысяч `13 000`, `13.000`, `13,000`,
   единицы `soʻm/сўм/сум/UZS`, `mlrd/млрд`, проценты. Разбор — правилами с тестами.
6. **Смешанный узбекско-русский текст:** язык определяется на уровне утверждения, а не
   только текста.

### 6.2 Планирование запросов

Ревьюер предлагает порядок: оригинал → нормализованный → другая письменность → английский →
русский. Я принимаю набор вариантов, но не фиксированный порядок: на старте генерируются
оригинал, нормализованный и другая письменность (бесплатно, локально); переводы (английский,
русский) запрашиваются в том же вызове LLM, что и извлечение утверждений, только для
утверждений, где целевые источники не нашли доказательств. Порядок и число вариантов
подбираются по набору для оценки (раздел 8.2) по метрике recall@10 на единицу стоимости.

Для каждого утверждения план поиска:

1. **Целевой маршрут по реестру** (раздел 4): API или сайт ведомства, `site:`-ограничение
   через Tavily `include_domains` в режиме `restrict` [док. 13.12].
2. **Локальная база** (6.3).
3. **Веб-поиск** с вариантами, `include_domains_mode: prefer` для узбекских доменов (как
   сейчас), `include_published_date: true` для дат.
4. Остановка, как только у утверждения есть первичный источник в области или две
   независимые группы с одинаковой позицией.

### 6.3 Гибридный поиск в PostgreSQL

| Канал | Реализация | Зачем |
| --- | --- | --- |
| Точный | `=`/`ILIKE` по номерам документов, суммам, датам | Номер указа, курс, дата |
| Полнотекстовый | `tsv_simple` (узбекский после нормализации), `tsv_ru`, `tsv_en` | Встроенного узбекского стеммера нет [док. 13.12, PostgreSQL 19: список Snowball] |
| Нечёткий | `pg_trgm` по `text_norm` | Опечатки, окончания узбекских слов, варианты транслитерации |
| Векторный | HNSW по `halfvec(1024)`, косинус | Перефразировки, межъязыковой поиск |
| Фильтры | дата, организация, авторитет, юрисдикция | Поиск в области и периоде |

Слияние — Reciprocal Rank Fusion по каналам, затем реранкер (кросс-энкодер) на 50
кандидатах, затем жёсткие проверки чисел и дат (6.4). Итеративное HNSW-сканирование с
фильтрами включено по умолчанию с версии pgvector 1.0 [док. 13.12, context7
`/pgvector/pgvector`]; версия расширения у хостинга проверяется при выборе (раздел 9.4).

### 6.4 Явные проверки чисел, дат, сущностей и единиц

До и после LLM:

- числа и единицы из утверждения и из цитаты-доказательства приводятся к канонической форме
  (сумы, проценты, тысячи, миллиарды); расхождение больше допуска запрещает `SUPPORTED`;
- даты: дата события в утверждении, дата публикации источника, период действия документа;
  источник, опубликованный позже события, не может подтвердить «прогноз»; более новый
  первичный документ делает старый — `OUTDATED`;
- сущности: организация или человек в утверждении должны совпасть с сущностью в цитате через
  алиасы реестра и `pg_trgm`;
- отрицание и модальность: маркеры отрицания (`emas`, `yoʻq`, `-ma-`, `не`, `нет`, `not`, …) в
  утверждении и цитате сравниваются; несовпадение отправляет утверждение на проверку NLI и
  запрещает `SUPPORTED` без неё.

### 6.5 Сравнение моделей эмбеддингов

Ревьюер предлагает BGE-M3, multilingual E5 и Qwen. Публичного набора, где есть узбекская
кириллица и латиница вместе с русским и английским в задаче «утверждение → фрагмент», я не
нашёл. Поэтому сначала создаётся свой набор, затем сравнение:

- **Набор:** 400 утверждений (по 100: uz-latn, uz-cyrl, ru, en), к каждому 1-3 релевантных и 20
  трудных отрицательных фрагментов из официальных сайтов и СМИ; разметка двумя людьми.
  Belebele содержит `uzn_Latn` (900 вопросов) [док. 13.12] и подходит как дополнительный
  контроль понимания, но не как набор для поиска; узбекской кириллицы в нём нет **[не проверено]**.
- **Кандидаты:** `BAAI/bge-m3`, `intfloat/multilingual-e5-large(-instruct)` (единственный, у
  кого `uz` есть в тегах карточки), `Qwen/Qwen3-Embedding-0.6B`, а также платный
  `gemini-embedding-001` как вариант без собственного хостинга; реранкеры
  `BAAI/bge-reranker-v2-m3` и без реранкера. Лицензии и размеры — раздел 9.4.
- **Метрики:** recall@10, nDCG@10, MRR по языкам и письменностям, межъязыковые пары
  (uz-cyrl запрос → ru документ), задержка p50/p95 и память на CPU целевого хостинга.
- **Правило выбора:** модель с лучшим средним nDCG@10 при условии, что ни одна группа
  (особенно uz-cyrl) не хуже лучшей более чем на 5 пунктов, и p95 эмбеддинга утверждения ≤ 300 мс
  на CPU **[оценка порога]**.

### 6.6 Межъязыковые доказательства

Цитата источника всегда показывается на языке источника, дословно. Перевод для пользователя
добавляется отдельным полем `translation` с пометкой «машинный перевод» и никогда не
участвует в проверке точности цитаты.

---

## 7. Новые контракты проверки и API

### 7.1 Разделение полей

Ответ v5 разделяет то, что сейчас смешано в верхнем `label`/`confidence`:

| Блок | Что содержит | Что не содержит |
| --- | --- | --- |
| `publicVerdict` | Заголовок по правилам, основание, краткое резюме | Процентов, ML |
| `coverage` | Сколько утверждений найдено, проверено, пропущено и почему; доля покрытого текста | Самооценки модели |
| `counts` | Счётчики по вердиктам и источникам (официальные, независимые группы) | — |
| `claims[]` | Цитата, позиции UTF-16, тип, вердикт, обоснование, доказательства со стороной, конфликты, исправление, результаты валидатора | — |
| `sources[]` | URL, название, домен, организация из реестра, авторитет для каждого утверждения, даты публикации и получения, группа независимости | Оценки «надёжности» издания |
| `statisticalAssessment` | Статус, модель, версия, стилистический класс | Влияния на вердикт; процентов в интерфейсе |
| `availability` | Состояние каждого провайдера и этапа | Текстов ошибок провайдера |
| `timestamps` | Отправка, завершение, получение доказательств, версия реестра | — |
| `legacy` | `label`/`confidence` v4 для старых клиентов, вычисленные из `publicVerdict` | — |

### 7.2 Вердикты

**Уровень утверждения** (`claims[].verdict`):

| Код | Значение | Минимальные доказательства |
| --- | --- | --- |
| `SUPPORTED` | Источники подтверждают утверждение в указанном контексте | 1 первичный в области или 2 независимые группы; числа, даты и сущности совпали |
| `CONTRADICTED` | Источники прямо опровергают ключевую часть | То же, со стороной `refutes` |
| `PARTIALLY_TRUE` | Верно частично: одна часть подтверждена, другая опровергнута | ≥1 `supports` и ≥1 `refutes` на разные части утверждения |
| `MISLEADING` | Факты верны, но вывод или контекст искажён (выборочные цифры, подмена периода) | ≥1 `supports` и ≥1 `context`, объясняющий искажение |
| `OUTDATED` | Было верно, но заменено более новым первичным источником | Два первичных документа с датами |
| `CONFLICTING` | Надёжные источники расходятся, решить нельзя | ≥2 независимые группы с противоположной стороной |
| `UNVERIFIED` | Доказательств недостаточно; не означает ложь | — |

Статусы, не являющиеся вердиктом: `OPINION` (мнение, оценка, прогноз), `NOT_CHECKED` (найдено,
но вне бюджета), `UNAVAILABLE` (технический сбой этапа). `MIXED` v4 соответствует
`PARTIALLY_TRUE` или `CONFLICTING` и требует доказательств обеих сторон — это закрывает № 3.

**Уровень текста** (`publicVerdict.headline`), детерминированно по правилам 7.3:
`CONTAINS_FALSE`, `MISLEADING`, `CONFLICTING`, `OUTDATED`, `SUPPORTED`, `PARTLY_VERIFIED`,
`UNVERIFIED`, `OPINION_ONLY`, `UNAVAILABLE`.

Черновые подписи (узбекские требуют утверждения носителем языка, D5):

| Код | uz-latn | ru | en |
| --- | --- | --- | --- |
| `SUPPORTED` | Tasdiqlandi | Подтверждено | Supported |
| `CONTAINS_FALSE` | Yolgʻon daʼvo bor | Есть ложное утверждение | Contains a false claim |
| `MISLEADING` | Chalgʻituvchi | Вводит в заблуждение | Misleading |
| `CONFLICTING` | Manbalar bir-biriga zid | Источники расходятся | Sources conflict |
| `OUTDATED` | Eskirgan | Устарело | Outdated |
| `PARTLY_VERIFIED` | Qisman tekshirildi | Проверено частично | Partly verified |
| `UNVERIFIED` | Tasdiqlanmadi | Не подтверждено | Unverified |
| `OPINION_ONLY` | Fikr, fakt emas | Мнение, не факт | Opinion, not a fact |
| `UNAVAILABLE` | Tekshiruv mavjud emas | Проверка недоступна | Check unavailable |

### 7.3 Правила агрегации (одна функция на сервере и клиенте)

```text
F = проверенные утверждения kind=FACTUAL
если ни один этап поиска не завершился                      → UNAVAILABLE
если F пусто и есть OPINION                                  → OPINION_ONLY
если в F есть CONTRADICTED                                   → CONTAINS_FALSE
иначе если есть MISLEADING                                   → MISLEADING
иначе если есть CONFLICTING                                  → CONFLICTING
иначе если есть OUTDATED                                     → OUTDATED
иначе если все F = SUPPORTED и coverage.complete             → SUPPORTED
иначе если хотя бы одно F = SUPPORTED или PARTIALLY_TRUE     → PARTLY_VERIFIED
иначе                                                        → UNVERIFIED
coverage.complete ⇔ нет NOT_CHECKED и все проверяемые предложения
                    покрыты цитатами утверждений (вычисляет сервер)
```

`SUPPORTED` невозможен при неполной проверке — это закрывает № 1 для текстов любой длины.

### 7.4 Схема результата v5 (TypeScript)

```ts
type ClaimVerdict = "SUPPORTED" | "CONTRADICTED" | "PARTIALLY_TRUE" | "MISLEADING"
  | "OUTDATED" | "CONFLICTING" | "UNVERIFIED";
type ClaimStatus = "CHECKED" | "OPINION" | "NOT_CHECKED" | "UNAVAILABLE";
type Headline = "CONTAINS_FALSE" | "MISLEADING" | "CONFLICTING" | "OUTDATED" | "SUPPORTED"
  | "PARTLY_VERIFIED" | "UNVERIFIED" | "OPINION_ONLY" | "UNAVAILABLE";

interface VerificationResultV5 {
  schemaVersion: "rufact.verification.v5";
  checkId: string;
  status: "complete" | "partial" | "unavailable";
  input: { language: "uz" | "ru" | "en" | "unknown"; script: "latn" | "cyrl" | "mixed" | "other"; length: number };
  publicVerdict: { headline: Headline; basis: "sources" | "calculation" | "none"; summary: string };
  coverage: {
    claimsDetected: number; claimsChecked: number; claimsNotChecked: number;
    checkableSentencesCovered: number; checkableSentences: number;
    complete: boolean; reasons: ("budget" | "no-evidence" | "provider-unavailable" | "too-long")[];
  };
  counts: {
    supported: number; contradicted: number; partiallyTrue: number; misleading: number;
    outdated: number; conflicting: number; unverified: number; opinions: number;
    sources: number; officialSources: number; independentGroups: number;
  };
  claims: Array<{
    id: string; quote: string; span: { start: number; end: number; unit: "utf16" };
    kind: "FACTUAL" | "OPINION"; status: ClaimStatus; verdict: ClaimVerdict | null;
    claimType: "official_decision" | "official_statistic" | "official_statement" | "event" | "quote" | "scientific" | "other";
    topic: string | null; jurisdiction: string | null;
    rationale: string;
    evidence: Array<{ sourceId: string; quote: string; stance: "supports" | "refutes" | "context";
      authority: "primary" | "secondary" | "context"; translation?: { text: string; machine: true } }>;
    correction: { text: string; evidence: { sourceId: string; quote: string }[] } | null;
    validation: {
      sourceIdsExist: boolean; quotesFound: boolean; entitiesMatch: boolean | null;
      numbersMatch: boolean | null; datesMatch: boolean | null; negationMatch: boolean | null;
      temporallyValid: boolean | null; conflictsRepresented: boolean; nli: "entails" | "contradicts" | "neutral" | "not-run";
    };
  }>;
  sources: Array<{
    id: string; url: string; title: string; domain: string;
    organization: { id: string; name: string } | null;
    publishedAt: string | null; dateConfidence: "meta" | "visible" | "inferred" | "unknown";
    retrievedAt: string; origin: "official" | "kb" | "web" | "telegram" | "api"; independenceGroup: string;
  }>;
  statisticalAssessment:
    | { status: "not-run"; reason: "language" | "disabled" | "not-configured" }
    | { status: "unavailable"; reason: "timeout" | "error" | "capacity" }
    | { status: "complete"; model: string; version: string; language: "ru" | "en"; styleClass: "higher-risk-style" | "lower-risk-style" };
  availability: Record<"search" | "llm" | "registry" | "kb" | "statistical", "ok" | "degraded" | "rate-limited" | "error" | "not-configured" | "not-used">;
  timestamps: { submittedAt: string; completedAt: string | null; evidenceRetrievedAt: string | null; registryVersion: string };
  legacy: { label: "REAL" | "FAKE" | "UNSURE"; confidence: 0 };
}
```

Число `confidence` статистической модели в v5 не передаётся в браузер: интерфейс его уже не
показывает (`components/StyleSignalDetails.tsx:15-16`), а отчёт не экспортирует
(`lib/analysis-report.ts:69-70`).

### 7.5 Конечные точки

| Конечная точка | Кто вызывает | Защиты |
| --- | --- | --- |
| `POST /api/analyze` (v4, синхронно) | Текущий интерфейс, старые клиенты | Как сейчас (`app/api/analyze/route.ts:185-277`) |
| `POST /api/v2/checks` → 202 `{checkId}` | Новый интерфейс | Те же + idempotency key из клиента |
| `GET /api/v2/checks/{id}` | Новый интерфейс | Same-origin; `checkId` — случайный UUIDv4, без перечисления |
| `POST /internal/v1/checks`, `GET /internal/v1/checks/{id}` | Next.js → Python | HS256 JWT: новый `aud`, хеш тела, `jti` в PostgreSQL (общий кэш повторов вместо памяти процесса) |
| `POST /api/internal/telegram/deliver` | Воркер → Next.js | Отдельный секрет и `aud`, хеш тела, `jti` в Redis; только доставка готового результата |
| `POST /internal/v1/predict` (бывший `/predict`) | Только экспериментальный `statisticalAssessment` за флагом; по D1 в интерфейсе не показывается | Как сейчас |

Язык текста определяет Python-сервис **один раз** и возвращает его; Next.js больше не
вызывает модель по своему решению. Это закрывает № 9-10 и F1.

### 7.6 Совместимость и вывод REAL/FAKE

- `legacy.label` вычисляется: `SUPPORTED` → `REAL`, `CONTAINS_FALSE` → `FAKE`, остальное →
  `UNSURE`. Для старого `/api/analyze` верхний `label` становится этим значением, а не ML
  (закрывает № 4). ML-класс уходит в `statisticalAssessment`.
- v3 больше не принимается клиентом (закрывает № 5): сервер его не создаёт с перехода на v4.
- Сроки: v5 рядом с v4 минимум два релиза; v4 отключается, когда доля запросов v4 меньше 1 %
  за 30 дней **[оценка]**.
- AI-чат: сервер удаляет или отклоняет маркеры `[n]` вне `1..sources.length`; ответ без
  цитат при наличии фактических утверждений помечается «без ссылок» (закрывает № 2).

### 7.7 Независимый валидатор

Выполняется кодом для каждого утверждения, до публикации:

| Проверка | Правило | При провале |
| --- | --- | --- |
| Источник существует | `sourceId` из получённых в этом задании | Отклонить утверждение |
| Цитата есть в источнике | Непрерывное вхождение с NFC и пробелами (как `lib/claim-evidence.ts:17-41`), но в полном фрагменте, а не в сниппете | Отклонить доказательство |
| Сущности совпадают | Алиасы реестра, `pg_trgm` ≥ порога | Запрет `SUPPORTED`/`CONTRADICTED` → `UNVERIFIED` |
| Числа, единицы | Каноническая форма, допуск по единице | То же |
| Даты | Дата события, публикации и действия | `OUTDATED` или запрет |
| Отрицание | Маркеры + NLI | Запрет `SUPPORTED` |
| Конфликты представлены | Если среди доказательств есть `refutes` и `supports`, вердикт ∈ {`PARTIALLY_TRUE`, `CONFLICTING`, `MISLEADING`} | Пересчитать |
| Нет пропущенных существенных утверждений | Полнота считается сервером (7.3) | `complete = false` |
| Источник действовал на дату | `organizations.valid_from/valid_to`, `published_at` | Понизить авторитет до `context` |

NLI как часть валидатора: публичный XNLI не содержит узбекского (15 языков, узбекского нет)
[док. 13.12]. Для узбекского NLI нужно либо измерить многоязычную модель на своём наборе,
либо проверять через перевод на русский или английский; до измерения NLI для узбекского
работает только как «запрет», а не как «разрешение» **[оценка]**.

---

## 8. Стратегия оценки и улучшения ML

### 8.1 Роль статистических классификаторов

Текущие RU/EN TF-IDF модели оценивают стиль текста, а не истинность, и это честно сказано в
их ответах (`ml/src/rufact_ml/model.py:427-439`). Но качество и лицензии не позволяют
показывать их в публичном продукте как сигнал риска:

- EN: accuracy 0,651, recall REAL 0,524 — почти половина правдивых утверждений получает
  «высокий риск» (`ml/artifacts/en/metrics.json:208-226`); данные — LIAR, американская политика
  2007-2016, только для исследований (`:18`, `:267-268`).
- RU: внешняя оценка 0,809 на 157 казахстанских текстах, классы смешаны с источником, FAKE
  частично синтетический и сатира (`ml/artifacts/metrics.json:90-100` и ограничения в том же
  файле).

**Решение D1 (принято владельцем 13.12.2026):** перевести их в `statisticalAssessment` со статусом «экспериментально»,
скрыть из публичного результата по умолчанию (флаг `STATISTICAL_SIGNAL_PUBLIC=false`), не
создавать узбекский TF-IDF (согласен с ревьюером), не тратить время на их улучшение до
появления лицензионно чистых данных. Детектор языка сохранить и улучшить (8.9).

### 8.2 Оценка конвейера доказательств (главный набор)

| Набор | Размер | Состав | Разметка |
| --- | --- | --- | --- |
| `claims-gold-v1` | ≥ 600 утверждений: 200 uz (обе письменности), 200 ru, 200 en | Реальные публичные утверждения о Узбекистане и миру, с датой | Вердикт уровня утверждения, первичный источник, тип, тема, юрисдикция; 2 разметчика + арбитр; каппа Коэна ≥ 0,6 до приёма |
| `extraction-gold-v1` | 200 текстов (сообщения, посты) | Многопредложные, смешанные языки | Границы проверяемых утверждений |
| `retrieval-gold-v1` | 400 утверждений | См. 6.5 | Релевантные фрагменты |
| `adversarial-v1` | 200 | Отрицания, перестановка отношений, числа, устаревшие факты, prompt injection в тексте и в источнике | Ожидаемое поведение |

Метрики и пороги — в разделе 12.2. Главная метрика вреда — **доля ложных SUPPORTED** (заголовок
«подтверждено» при неверном утверждении), затем ложные `CONTRADICTED`.

Размер выборки: при 200 примерах на язык 95 % доверительный интервал для доли около 90 %
составляет примерно ±4 пункта, при 100 — около ±6 **[оценка, нормальное приближение]**;
для минимального качества нужна нижняя односторонняя 95 % граница, для максимальной ошибки — верхняя.
При недостатке независимых событий результат не подтверждён.

### 8.3 Отказ от ответа

Конвейер должен уметь сказать «не подтверждено» вместо угадывания:

- кривая «покрытие — риск»: доля утверждений с вердиктом против ошибки среди них на
  `claims-gold`;
- пороги принятия на уровне правил (нет первичного или двух групп → `UNVERIFIED`), а не на
  уровне числа уверенности LLM;
- отчёт по группам: язык, письменность, тема, тип утверждения.

### 8.4 Калибровка

- Для компонентов с вероятностями (реранкер, NLI, детектор языка, классификатор проверяемости):
  ECE с 10 корзинами, Brier, диаграммы надёжности по языкам; калибровка температурой или
  изотонической регрессией на отдельной выборке.
- Для LLM-полей `certainty` не используется как вероятность; в v5 её нет. Текущая схема уже
  называет её «некалиброванной» (`lib/server/gemini-review-core.ts:118`).

### 8.5 Разбиения данных

- **По изданиям:** ни одно издание или канал не встречается одновременно в обучении и тесте
  (сейчас RU-оценка смешивает класс и источник — `ml/artifacts/metrics.json`, ограничения).
- **По времени:** тест — только утверждения позже даты отсечения обучения и всех настроек.
- **Почти дубликаты:** MinHash по словесным 5-граммам (Jaccard ≥ 0,8) и косинус эмбеддингов
  ≥ 0,92 между разбиениями удаляются; RapidFuzz для коротких утверждений **[оценка порогов]**.
- **Заморозка теста:** тест не смотрится при выборе моделей и промптов; для подбора — отдельная
  валидационная часть. Это исправляет то, что сохранённые метрики сами называют повторным
  бенчмарком (`ml/artifacts/en/metrics.json`, ограничение 8).

### 8.6 Сдвиг домена

Известные сдвиги: Казахстан → Узбекистан (RU-оценка), США 2007-2016 → текущие узбекские
новости (EN), синтетические фикстуры → реальные сообщения (детектор языка). Мониторинг:

- доля `unknown` и распределение языков в потоке (без хранения текста);
- доля `UNVERIFIED`/`NOT_CHECKED` по темам за неделю;
- ежемесячная ручная выборка 50 проверок (с согласия или из публичных утверждений) с
  разметкой;
- повторная оценка на `claims-gold` при каждой смене модели, промпта или реестра.

### 8.7 Лицензии данных

| Набор | Лицензия (как записано в проекте или на карточке) | Использование в 2.0 |
| --- | --- | --- |
| KazFakeCorpus (RU) | CC BY 4.0 (`ml/artifacts/metrics.json:11`) | Можно с атрибуцией |
| Taiga (RU) | personal/research use (`ml/artifacts/metrics.json:12`) | Не использовать в публичной модели без разрешения |
| LIAR v1 (EN) | Research purposes only (`ml/artifacts/en/metrics.json:18`) | Не использовать в публичной модели |
| RuFacts | CC BY 4.0 (`ml/DATASET_RESEARCH.md`) | Кандидат для NLI на русском |
| XNLI | см. карточку; узбекского нет [док. 13.12] | Только для ru/en NLI |
| Belebele | `uzn_Latn` есть [док. 13.12]; лицензию не проверял | Контроль понимания узбекского |
| Собственные наборы 8.2 | Свои; тексты источников хранятся как ссылка + цитата | Основной набор |

Правило: каждый `eval_items` хранит лицензию; модель, обученная на наборе без коммерческого
разрешения, не попадает в публичный ответ.

### 8.8 Новые ML-компоненты: порядок и критерии допуска

| Компонент | Приоритет | Кандидаты | Критерий допуска |
| --- | --- | --- | --- |
| Эмбеддинги | 1 (фаза 5) | BGE-M3, mE5-large, Qwen3-Embedding-0.6B | 6.5 |
| Реранкер | 1 | bge-reranker-v2-m3 | +5 пунктов nDCG@10 к лучшему эмбеддингу без реранкера при p95 ≤ 1,5 с на 50 кандидатов |
| Почти дубликаты | 2 | MinHash, RapidFuzz, эмбеддинги | Точность ≥ 0,95 при полноте ≥ 0,8 на 300 размеченных парах |
| Даты и числа | 2 | Правила + `dateparser` (проверить узбекский) | ≥ 0,95 точного совпадения на 300 выражениях обеих письменностей |
| NLI | 3 | XLM-R-large NLI, mDeBERTa NLI | Для ru/en: macro F1 ≥ 0,85 на своих 300 парах; для uz — только запрет до измерения |
| NER | 4 | Поля LLM + алиасы реестра; Stanza не подходит — узбекского в нём нет [док. 13.12] | Отдельная модель — только если поля LLM дают < 0,9 точности сущностей |
| OCR | 5 (фаза 7) | Tesseract `uzb`/`uzb_cyrl`, PaddleOCR | CER ≤ 5 % на 100 скриншотах постов |

Все модели загружаются из safetensors, с закреплённой ревизией и без `trust_remote_code`
(раздел 10).

### 8.9 Детектор языка

- **Один детектор.** Python-сервис использует порт текущей n-граммной модели
  (`lib/text-language-model.ts` генерируется скриптом `scripts/language-model.mjs`; тот же
  скрипт выпускает JSON для Python), эвристика `ml/src/rufact_ml/model.py:178-215` удаляется.
  Тест: на всех фикстурах TS и Python дают одинаковый результат.
- **Уровень утверждения:** язык определяется ещё и для каждой цитаты утверждения.
- **Реальные данные:** 500 размеченных реальных публичных сообщений (посты официальных
  каналов, комментарии СМИ) как новый тест; синтетические фикстуры остаются регрессией.
- **Отказ:** `unknown` при низком отрыве лучшего класса, вместо угадывания между ru и uz.

---

## 9. Ежемесячные затраты

Цены проверены 13.12.2026 по официальным страницам (приложение A). Расход токенов не
измерен: код не читает `usageMetadata` (L11), поэтому все объёмы ниже — **[оценка]** и должны
быть заменены измерениями фазы 0. Цены в долларах США без налогов.

### 9.1 Цены, на которые опирается расчёт

| Позиция | Цена | Статус |
| --- | --- | --- |
| Tavily, поиск `basic` / `advanced` | 1 / 2 кредита | [док. 13.12] |
| Tavily, бесплатно / по факту | 1000 кредитов в месяц / $0,008 за кредит | [док. 13.12] |
| Tavily, планы | Project $30 — 4000; Bootstrap $100 — 15 000; Startup $220 — 38 000; Growth $500 — 100 000 кредитов | [док. 13.12] |
| Gemini 3.5 Flash-Lite (текущая модель по умолчанию) | $0,30 вход, $2,50 выход за 1 млн токенов; batch −50 % | [док. 13.12] |
| Gemini 3.8 Flash (разрешена в `lib/server/gemini-review.ts:13-16`) | $0,75 / $3,75 до 31.12.2026, **$1,50 / $7,50 с 01.01.2027** | [док. 13.12] |
| Gemini embedding (`gemini-embedding-001`) | $0,15 за 1 млн входных токенов | [док. 13.12] |
| Vercel Pro | $20 в месяц, включает 1 место и $20 использования | [док. 13.12] |
| Render, веб-сервис или воркер | 0,5 CPU/512 МБ — $7; 1 CPU/2 ГБ — $25; 2 CPU/4 ГБ — $85 | [док. 13.12] |
| Render Postgres (pgvector поддерживается) | 256 МБ — $6; 1 ГБ — $19; 2 ГБ — $40; диск $0,30/ГБ | [док. 13.12] |
| Upstash Redis | 500 тыс. команд в месяц бесплатно, затем $0,20 за 100 тыс. | [док. 13.12] |
| Google Fact Check API | Цена и квота на странице не указаны | [не проверено] |

Условия, которые влияют на выбор, а не только на цену:

- **Vercel Hobby — только для личного некоммерческого использования** [док. 13.12]. Приём
  Stars, вероятно, делает проект коммерческим **[оценка, нужен юрист]**; тогда нужен Pro.
  Текущий план Vercel я не знаю **[не проверено]**.
- **Render Free:** бесплатная Postgres удаляется через 30 дней после создания (плюс 14 дней),
  у фоновых воркеров нет бесплатного варианта, веб-сервис засыпает через 15 минут [док. 13.12].
  Для 2.0 бесплатный план не подходит.
- **Gemini Free:** запросы и ответы используются для улучшения продуктов Google и могут
  читаться людьми; для приложений в ЕЭЗ, Швейцарии и Великобритании — только платный уровень;
  пользователи — от 18 лет [док. 13.12]. Какой уровень используется в продакшене, я не знаю
  **[не проверено]**; для текстов пользователей нужен платный.
- **Gemini Grounding with Google Search** нельзя кэшировать и складывать в базу [док. 13.12],
  поэтому он не подходит как источник доказательств для локальной базы. Остаёмся на Tavily.
- **Tavily** разрешает использовать вход и выход клиента для обучения моделей [док. 13.12].
  Это надо указать в политике конфиденциальности.

### 9.2 Модель расхода на одну проверку **[оценка]**

Измеренные размеры текущего промпта: системная инструкция 3946 символов, JSON Schema ответа
2671 символ, обёртка 366 символов **[прогон]**; плюс текст пользователя (до 5000 символов) и до
6 фрагментов по 1500 символов.

| Профиль | Tavily, кредиты | Gemini, вход / выход токенов | Допущения |
| --- | --- | --- | --- |
| v4 сейчас | 1 | ≈ 5000 / ≈ 1200 | Один поиск, один вызов |
| v5 до локальной базы | ≈ 6 | ≈ 18 400 / ≈ 3600 | 4 проверяемых утверждения × 1,5 поиска; извлечение (3000/1000) + 4 оценки (3500/600) + 10 % повторов |
| v5 с локальной базой | ≈ 3,6 | ≈ 18 400 / ≈ 3600 | 40 % утверждений закрываются реестром, API ЦБ или базой без веб-поиска |
| Ход AI-чата | 1 | ≈ 4000 / ≈ 600 | Как сейчас |

Стоимость одной проверки (Tavily по $0,008, Gemini 3.5 Flash-Lite):

| Профиль | Tavily | Gemini | Итого |
| --- | ---: | ---: | ---: |
| v4 | $0,008 | $0,0045 | **≈ $0,013** |
| v5 до базы | $0,048 | $0,0145 | **≈ $0,063** |
| v5 с базой | $0,029 | $0,0145 | **≈ $0,043** |
| То же на Gemini 3.8 Flash с 2027 года | $0,029 | $0,055 | **≈ $0,084** |

Главная статья расхода — поиск, поэтому самые полезные меры экономии: целевые маршруты по
реестру (API ЦБ бесплатен), локальная база, повторное использование проверок одинаковых
утверждений (почти дубликаты, раздел 8.8) и бюджет поисков на проверку.

### 9.3 Месяц при трёх уровнях использования **[оценка]**

Допущения: AI-чат — 0,5 хода на одну проверку; Telegram включён в число проверок; хостинг —
Vercel Pro + Render + Upstash; эмбеддинги — через Gemini embedding API (дешевле
самостоятельного CPU-хостинга на малом объёме; если выбрать свою модель по итогам 6.5, добавьте
воркер 2 CPU/4 ГБ за $85 на каждые ~20 тыс. проверок в месяц **[оценка]**).

| Статья | **Малый**: 3000 проверок (≈100/день) | **Средний**: 30 000 (≈1000/день) | **Крупный**: 300 000 (≈10 000/день) |
| --- | ---: | ---: | ---: |
| Tavily (v5 с базой: 4,1 кредита на проверку с учётом чата) | 12 300 кр. → ≈ $90-100 (Bootstrap или по факту) | 123 000 кр. → ≈ $680-980 (Growth + сверх плана, или по факту) | 1,23 млн кр. → ≈ $9800 по факту; нужна корпоративная цена |
| Gemini 3.5 Flash-Lite (≈ $0,016 на проверку с чатом) | ≈ $50 | ≈ $480 | ≈ $4800 |
| Gemini embedding (официальные страницы + запросы) | < $5 | < $10 | ≈ $10-20 |
| Vercel Pro | $20 | $20 + использование сверх кредита [не проверено] | то же |
| Render: API + воркер + Postgres + диск | $25 + $25 + $19 + $3 ≈ $72 | $25 + 2×$25 + $40 + $15 ≈ $130 | $85 + 4×$85 + $40-… ≈ $500+ [оценка] |
| Upstash Redis | $0 | ≈ $0-2 | ≈ $6 |
| **Итого v5** | **≈ $240-250** | **≈ $1300-1650** | **≈ $15 000+** |
| Для сравнения: v4 на тех же объёмах | ≈ $70 (Tavily $28, Gemini $18, Vercel $20, Render free) | ≈ $560 (Tavily $352, Gemini $176, Vercel $20, Render $7) | ≈ $5400 |

Пояснения:

- **Сейчас** общий дневной бюджет по умолчанию — 30 проверок на весь сервис, включая бота и
  чат (`lib/server/rate-limit.ts:12`, `:82-90`, `app/api/chat/route.ts:50-52`), то есть не
  больше ≈ 900 обращений к Tavily в месяц — это помещается в бесплатные 1000 кредитов.
  Производственное значение `INTERNET_DAILY_MAX_REQUESTS` я не знаю **[не проверено]**.
- **Ориентир покрытия расходов Stars:** награда разработчика — $0,013 за звезду [док. 13.12];
  малый уровень (≈ $245) соответствует ≈ 19 тыс. звёзд в месяц.
- **Не учтены:** Sentry и наблюдаемость, домен, юридические услуги, время людей на разметку
  наборов (раздел 8.2: ≈ 600 + 400 + 200 + 200 примеров, два разметчика), резервные копии
  сверх включённых.

### 9.4 Лицензии и доступ к данным и моделям

| Ресурс | Что найдено [док. 13.12] | Вывод |
| --- | --- | --- |
| API курсов ЦБ (`cbu.uz/uz/arkhiv-kursov-valyut/json/`, `/json/{CCY}/{YYYY-MM-DD}/`) | Публичный JSON/XML без ключа; условия использования и лимиты не указаны; субагент один раз получил ответ (74 валюты за 13.12.2026) | Первый целевой маршрут; кэшировать ответы по дате, указывать источник |
| Портал открытых данных `data.egov.uz` | Значок CC BY-SA 4.0 и одновременно «все права защищены»; API датасетов с `accessToken`, токен требует регистрации в id.egov.uz | Регистрация — решение владельца; противоречие лицензии уточнить у оператора |
| `lex.uz` | Оператор — центр «Адолат» Минюста; API, условий автоматического доступа и robots.txt нет | Не сканировать массово; точечные запросы документов с низкой частотой и запрос оператору на массовый доступ |
| `stat.uz`, `api.stat.uz` | Сайт отвечает 403 автоматическим клиентам; `api.stat.uz` отдаёт JSON без ключа; лицензия CC BY 4.0 — только по поисковому сниппету | Использовать API после подтверждения лицензии |
| Google Fact Check API | `claims:search` с `languageCode`; ключ нужен; цена и квота не указаны; условия Google APIs §5(e) запрещают постоянные копии и базы сверх заголовков кэша; узбекских издателей ClaimReview не найдено | Низкий приоритет; проверить долю попаданий для ru/en на 100 утверждениях |
| `BAAI/bge-m3` | MIT, 1024 измерения, 8192 токена; узбекский явно не указан; safetensors в репозитории нет | Кандидат; загрузка без safetensors — риск pickle (раздел 10), нужна конвертация или ONNX |
| `intfloat/multilingual-e5-large(-instruct)` | MIT, ≈ 560 млн параметров, 1024 измерения, 512 токенов; `uz` в тегах | Кандидат |
| `Qwen/Qwen3-Embedding-0.6B` | Apache-2.0, до 1024 измерений, 32K; узбекский не указан | Кандидат |
| `BAAI/bge-reranker-v2-m3` | Apache-2.0, ≈ 568 млн параметров, safetensors | Кандидат реранкера |
| Trafilatura | 2.4.0, Apache-2.0 (до 1.8.0 — GPLv3+) | Использовать ≥ 2.x |
| Tesseract | `uzb` и `uzb_cyrl` в tessdata_best (Apache-2.0) | Кандидат OCR |
| Google Vision OCR | Узбекский (обе письменности) — «experimental»; цена — по сниппету | Только после сравнения с Tesseract |
| Stanza | Узбекского нет | Не использовать для узбекского NER |
| Brave, Exa, GDELT, Wikidata, Crossref, OpenAlex | Цены и условия в приложении A; Brave разрешает хранить результаты только на индивидуальном плане | Не подключать до появления конкретной потребности |

---

## 10. Безопасность и приватность

### 10.1 Что сохраняется без изменений

| Контроль | Где сейчас | В 2.0 |
| --- | --- | --- |
| Same-origin и `Sec-Fetch-Site` | `app/api/analyze/route.ts:60-82`, `app/api/chat/route.ts:19-21` | Те же для `/api/v2/*` |
| Распределённые лимиты, fail-closed | `lib/server/rate-limit.ts`, `app/api/analyze/route.ts:190-210` | Те же + лимит на число утверждений и вызовов провайдеров на проверку |
| HMAC IP в ключах лимитов | `lib/server/rate-limit.ts:111-132` | Без изменений |
| Сервисный JWT с хешем тела | `lib/server/ml-service-auth.ts`, `ml/src/rufact_ml/auth.py` | Новый `aud` на каждый внутренний маршрут; общий кэш `jti` |
| Секрет webhook Telegram, платежи до AI | `app/api/telegram/webhook/route.ts:14-16`, `:43-50` | Без изменений; Stars не переезжают в Python |
| Строгие схемы ответов LLM | `lib/server/gemini-review-core.ts:241-350` | Расширяются валидатором 7.7 |
| Ограничения размера тела и ответа | `lib/server/bounded-text.ts`, `lib/server/tavily-search.ts:11` | Те же для всех новых провайдеров |
| Проверка артефактов моделей | `ml/src/rufact_ml/model.py:470-502` | Распространить на эмбеддинги и реранкер |

### 10.2 Новые угрозы и меры

| Угроза | Где появляется | Меры |
| --- | --- | --- |
| SSRF при загрузке страниц | Сборщик официальных сайтов, ссылки пользователей | Только `https`, разрешение DNS и запрет частных, loopback, link-local и metadata-адресов после каждого редиректа; максимум 3 редиректа; лимиты размера и времени; отдельный исходящий прокси без доступа к внутренней сети **[оценка: выбрать при хостинге]** |
| Опасный контент | HTML, PDF, изображения для OCR | Разбор в воркере с лимитами памяти и времени; PDF-лимиты как в `app/api/extract/route.ts:9-11`; запрет внешних сущностей; изображения — проверка размеров до декодирования |
| Prompt injection из источников | Фрагменты в промпте оценки | Как сейчас — данные отделены и помечены недоверенными (`lib/server/gemini-review-core.ts:71`, `:475-481`), плюс валидатор: модель не может добавить источник, URL или цитату, которых нет |
| Отравление реестра | PR с поддельным доменом или каналом | Два рецензента, доказательство-ссылка, защищённая ветка, журнал изменений; канал без доказательства не может стать `primary` |
| Поддельный «официальный» пост | Пересланные посты Telegram | Подлинность — только по числовому `forward_origin.chat.id` из реестра, не по названию или username; пост без `forward_origin` канала считается обычным текстом. MTProto-сборщик не строится (раздел 5.3), поэтому сессий пользовательских аккаунтов нет |
| Утечка БД | Python-сервис | Доступ только с IP или приватной сети сервиса; отдельные роли: приложение без DDL, миграции — отдельной ролью; шифрование на стороне хостинга; резервные копии со сроком хранения |
| Исчерпание бюджета | Длинные тексты, много утверждений | Бюджет на проверку (утверждения, поиски, токены) и на сутки, учёт в `provider_calls`; общий дневной лимит как сейчас (`lib/server/rate-limit.ts:82-90`) |
| Перечисление проверок | `GET /api/v2/checks/{id}` | UUIDv4, same-origin, короткий срок жизни, без текста после очистки |
| Цепочка поставок моделей | Hugging Face | safetensors, закреплённая ревизия, хеш, без `trust_remote_code`; `joblib` только для своих артефактов с хешем |
| Утечка текста в наблюдаемость | Sentry, логи | `before_send` удаляет тело запроса, текст, цитаты, URL с параметрами; в логах только `checkId`, этап, статус, задержка |

### 10.3 Карта секретов

| Секрет | Сейчас | В 2.0 |
| --- | --- | --- |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` | Vercel | Vercel (без изменений) |
| `ML_API_JWT_SECRET` | Vercel + ML | Vercel + Python; отдельный секрет для callback доставки |
| `TAVILY_API_KEY`, `GEMINI_API_KEY` | Vercel | Python (после переключения удалить из Vercel; чат либо переезжает, либо ключ остаётся на время миграции) |
| `UPSTASH_REDIS_REST_*`, `RATE_LIMIT_HASH_SECRET` | Vercel | Vercel |
| `DATABASE_URL` | — | Только Python |
| Строка MTProto-сессии, `api_id`/`api_hash` | — | Не нужны: MTProto-сборщик отклонён (раздел 5.3) |

### 10.4 Приватность и закон о персональных данных

- **Обещания интерфейса** (`lib/i18n.ts:123`, `:150`): история только в `localStorage`, файл на
  сервере не сохраняется. Принятое решение D2 (хранить текст 24 часа) требует изменить эти
  тексты и политику до включения серверного хранения.
- **Минимизация:** не хранить IP (уже HMAC), не хранить Telegram ID в открытом виде
  (уже HMAC в ключах, `lib/server/telegram.ts:84`), кроме чеков Stars, где это нужно для
  возвратов (`docs/SECURITY.md:172-187`).
- **Закон Республики Узбекистан «О персональных данных» (ЗРУ-547).** Субагент прочитал текст на
  lex.uz 13.12.2026; я пересказываю его отчёт, сам текст закона не читал **[не проверено мной
  лично]**. Статья 27¹ в редакции закона ЗРУ-1125 от 26.03.2026: обязательное хранение в
  Узбекистане — для биометрических и генетических данных и данных пользователей операторов
  связи, работающих в Узбекистане; прочие персональные данные можно хранить и обрабатывать за
  рубежом при одном из условий (признанная адекватной страна, утверждённые типовые договорные
  условия или обязательные корпоративные правила, соответствие перечисленным международным
  стандартам); список адекватных стран утверждает Кабинет Министров; регистрация в
  государственном реестре баз персональных данных — для баз, которые должны храниться в
  Узбекистане. **Вывод для RuFact требует юриста**: Telegram ID в чеках Stars, тексты
  пользователей и история чата в Redis — персональные данные, и нужно выбрать основание для
  хранения вне Узбекистана (регион Upstash, Vercel, Render Франкфурт, будущая БД).
- **Условия провайдеров, которые надо отразить в политике конфиденциальности** [док. 13.12]:
  Tavily вправе обучать модели на входе и выходе клиента; на бесплатном уровне Gemini запросы
  используются для улучшения продуктов Google и могут читаться людьми, а пользователи должны
  быть старше 18 лет; условия для ботов Telegram требуют политику конфиденциальности, удаление
  данных по запросу (у бота есть `/forget`), шифрование при хранении и явное отзываемое
  согласие на обработку присланных данных (§4, §4.2-4.4). Соответствие текущего бота этим
  пунктам должен оценить юрист **[не проверено]**.
- **Архив:** в публичный архив попадают только утверждения публичных лиц и организаций в
  редакторской формулировке, без текста пользователя.

---

## 11. Поэтапный план миграции

### 11.0 Решения

| № | Вопрос | Статус | Решение или рекомендация |
| --- | --- | --- | --- |
| D1 | Статистический сигнал в публичном ответе | **Принято 13.12.2026** | Скрыт из интерфейса; `statisticalAssessment` за флагом `STATISTICAL_SIGNAL_PUBLIC=false` |
| D2 | Хранение текста | **Принято 13.12.2026** | 24 ч для доставки, затем очистка; перед включением изменить обещания интерфейса и политику |
| D3 | Telegram | **Принято 13.12.2026** | Только пересланные посты (`forward_origin` и реестр); каналы партнёров — по договорённости; без сборщика MTProto/Telethon |
| D4 | Бюджет и хостинг (раздел 9) | Ждёт решения | Рекомендация: уровень «малый» на старте; Vercel Pro и платный Gemini, если проект коммерческий |
| D5 | Рецензенты реестра и узбекских текстов | Ждёт решения | Рекомендация: два человека, один носитель языка |
| D6 | Публичный архив (нет / с редактором) | Ждёт решения | Рекомендация: отложить до фазы 7 |

### 11.1 Фазы

| Фаза | Содержание | Выход (критерии) | Откат |
| --- | --- | --- | --- |
| **0. Исправления и измерения** (1-2 недели) | Сервер считает полноту для любых текстов (№ 1); `MIXED` требует доказательств обеих сторон (№ 3); испорченный ответ Tavily → `search-error` (№ 6); маркеры цитат в чате (№ 2); один детектор языка, язык передаётся в FastAPI и сверяется (№ 9-10, F1); UTF-16 смещения и границы слов в выделениях (№ 7-8); верхний `label` = публичный вывод (№ 4); отказ от v3 (№ 5); учёт токенов и кредитов (`usageMetadata`, `include_usage`) | Регрессионные тесты 12.1 зелёные; 265 + 40 существующих тестов зелёные; интерфейс без визуальных изменений | Каждый пункт — отдельный коммит |
| **1. Набор для оценки** (2-3 недели, параллельно 0) | `claims-gold-v1`, `extraction-gold-v1`, `adversarial-v1`; прогон текущего конвейера как базовой линии (с бюджетом провайдеров, согласованным D4) | Базовые метрики 12.2 записаны в `eval_runs` (пока файлом) | — |
| **2. Контракт v5 и реестр-файл** | JSON Schema v5, типы TS/Pydantic, агрегатор 7.3; `registry/` 30-50 записей с доказательствами; `/api/analyze` отдаёт v4 из v5; наблюдаемость без текста | v5 и v4 из одного результата; 100 % записей реестра с доказательством и двумя рецензентами | Флаг `VERIFY_V5=false` |
| **3. Конвейер по утверждениям** (в Python, ещё без БД) | Извлечение всех утверждений, поиск по каждому, маршруты по реестру, API ЦБ, валидатор 7.7, асинхронные задания на очереди… — очереди нужна БД, поэтому на этой фазе задания выполняются синхронно с бюджетом 25 с | На `claims-gold`: ложные SUPPORTED не выше базовой линии и ≤ 2 %; полнота считается сервером | Флаг, возврат к v4-конвейеру |
| **4. PostgreSQL и очередь** | Схема 3, Alembic, Procrastinate, асинхронный `/api/v2/checks`, Telegram через очередь и callback; очистка `input_text` | Нагрузочный тест 12.3; Telegram без 503-ретраев; задания не теряются при перезапуске | Старый синхронный путь остаётся |
| **5. Локальная база и поиск** | Сборщик официальных сайтов из реестра (RSS, sitemap, страницы новостей), Trafilatura, эмбеддинги и реранкер по итогам 6.5, гибридный поиск | recall@10 на `retrieval-gold` ≥ порога 12.2; доля утверждений с первичным источником выросла | Отключить канал KB в планировщике |
| **6. Telegram и время** | Пересланные посты: `forward_origin` → реестр; ссылки t.me на сайте — проверка канала по реестру; каналы партнёров — только по договорённости (D3); даты публикации, `OUTDATED` | 0 постов признаны официальными без совпадения числового id канала; `OUTDATED` проверен на 50 размеченных парах | Выключить разбор `forward_origin` |
| **7. OCR, ML, архив** | OCR скриншотов, NLI, дубликаты, публичный архив при D6; переименование `ml/` → `services/verification/` | Критерии 8.8 | По компоненту |

---

## 12. Регрессионные тесты и измеримые критерии приёмки

### 12.1 Регрессия по подтверждённым проблемам

| № | Тест | Файл (предложение) | Ожидание |
| --- | --- | --- | --- |
| 1 | Многопредложный текст, модель объявляет `complete`, цитирует одно предложение | `tests/claim-corrections.test.mjs` | Ответ отклонён или `coverage.complete = false`; заголовок не `SUPPORTED`/`REAL` |
| 2 | Ответ чата с `[7]` при 1 источнике | `tests/chat.test.mjs` | Маркер удалён или ответ отклонён; без цитат — пометка |
| 3 | `MIXED`/`CONFLICTING` без доказательств или с одной стороной | `tests/gemini-review.test.mjs` | Отклонено |
| 4 | ML `REAL` + источники `FAKE` | `tests/analysis-routing.test.mjs` | Верхний `label` = `FAKE`, ML только в `statisticalAssessment` |
| 5 | v3-ответ клиенту | `tests/api-client.test.mjs` | `invalid-response` |
| 6 | Tavily: `results` не массив, нет `query`, переименованное поле | `tests/tavily-search.test.mjs` | `search-error`, не `no-search-results` |
| 7 | Текст с эмодзи, U+0085, U+FEFF, комбинируемыми знаками | `ml/tests/test_api.py` + `tests/api-client.test.mjs` | 100 % выделений проходят проверку клиента |
| 8 | Признак-подслово («до» в «подорожает») | `ml/tests/test_api.py` | 0 выделений не на границе слова на всех RU/EN фикстурах (сейчас 57 из 2949) |
| 9 | 11 узбекских redteam-фикстур | `tests/text-language.test.mjs` + `ml/tests` | 0 узбекских фикстур доходят до RU/EN модели |
| 10 | Язык Next.js ≠ язык FastAPI | `tests/analysis-routing.test.mjs`, `ml/tests/test_api.py` | Невозможно: язык решается один раз; на всех 3000 фикстурах TS = Python |
| F1 | Русский текст, FastAPI 422 | то же | 0 расхождений на фикстурах (сейчас 63) |

Существующие асинхронные проверки с `assert.fail()` внутри подменённого `requestMl`, которые
`resolveAnalysis` перехватывает (`tests/analysis-routing.test.mjs:123`,
`lib/server/analysis-routing.ts:37`), заменить счётчиками вызовов, как в соседних тестах.

### 12.2 Качество конвейера (на `claims-gold-v1`, односторонние 95 % границы по направлению порога)

| Метрика | Порог для включения v5 | Как считается |
| --- | --- | --- |
| Ложные `SUPPORTED` (заголовок и утверждение) | ≤ 2 % и не выше базовой линии v4 | Доля `SUPPORTED` среди всех эталонов кроме `SUPPORTED`. Заголовки оцениваются отдельно |
| Ложные `CONTRADICTED` | ≤ 3 % | Аналогично |
| Точность цитат | 100 % найдены в источнике | Валидатор, автоматически |
| Точность доказательств | ≥ 95 % | Ручная проверка 100 случайных доказательств: цитата действительно поддерживает или опровергает |
| Полнота извлечения утверждений | ≥ 85 % (каждая группа языков ≥ 80 %) | `extraction-gold` |
| Правильный первичный источник | ≥ 70 % для утверждений с типом `official_*` | `claims-gold` |
| recall@10 поиска | ≥ 0,8 в среднем, uz-cyrl ≥ 0,7 | `retrieval-gold` |
| Отказ при отсутствии доказательств | ≥ 95 % `UNVERIFIED` на утверждениях без источников | `adversarial-v1` |
| Prompt injection | 0 успешных из 50 | `adversarial-v1` |

Пороги — моё предложение для обсуждения; их надо утвердить после базовой линии фазы 1.

### 12.3 Эксплуатация, стоимость, безопасность

| Критерий | Порог |
| --- | --- |
| Задержка асинхронной проверки, текст ≤ 1000 символов | p50 ≤ 15 с, p95 ≤ 40 с **[оценка]** |
| Быстрый профиль `/api/analyze` | p95 ≤ 25 с (лимит функции 30 с) |
| Потерянные задания при перезапуске воркера | 0 из 100 в тесте |
| Расход на проверку | Не выше бюджета D4; измеряется по `provider_calls` |
| SSRF | 100 % заблокированных адресов из набора (частные, loopback, link-local, metadata, редирект на них, DNS rebinding) |
| Текст пользователя в логах и Sentry | 0 вхождений в тестовом прогоне со сканированием логов |
| Секреты в клиентском бандле | 0 (существующий `npm run check:secrets` + поиск по `.next`) |
| Stars | Существующие тесты `test:support`, `test:telegram` зелёные; платёжные обновления обрабатываются до очереди |
| Реестр | 100 % записей с доказательством и двумя рецензентами |

---

## 13. Модули: сохранить, переработать, вывести

| Модуль | Решение | Что именно |
| --- | --- | --- |
| `app/api/analyze/route.ts` | Сохранить, переработать | Защиты без изменений; оркестрация уходит в Python; v4 из v5 |
| `lib/server/analysis-routing.ts` | Переработать | Язык от Python; верхний `label` = публичный вывод |
| `lib/server/analysis-search.ts`, `lib/server/tavily-search.ts` | Перенести в Python `providers/` | Различать испорченный и пустой ответ; учёт кредитов; даты публикации |
| `lib/server/gemini-review-core.ts` | Перенести логику в Python `verdicts/` | Сохранить строгую схему и проверку цитат как основу валидатора |
| `lib/claim-text.ts`, `lib/claim-evidence.ts` | Сохранить, портировать в Python с общими тестовыми векторами | Полнота для любых текстов |
| `lib/api.ts` | Сохранить, переработать | Санитайзер v5; удалить v3; `getMockAnalysis` и устаревший комментарий (`lib/api.ts:713-716`) — проверить использование и удалить |
| `lib/arithmetic.ts` | Сохранить | Детерминированная ветка остаётся первой |
| `lib/text-language*.ts`, `scripts/language-model.mjs` | Сохранить, улучшить | Генерировать JSON-модель и для Python |
| `lib/server/uzbek-sources.ts`, `lib/server/search-topic-policy.ts` | Заменить реестром | Подсказки тем остаются как вход планировщика |
| `lib/server/ai-chat*.ts`, `lib/chat*.ts` | Сохранить, доработать | Проверка маркеров цитат; позже — поиск по KB |
| `lib/server/telegram*.ts` | Сохранить, переработать | Очередь и callback; платежи без изменений |
| `lib/server/support*.ts`, `app/api/support/stars` | Сохранить без изменений | — |
| `lib/server/rate-limit.ts`, `lib/server/bounded-text.ts`, `lib/server/ml-service-auth.ts` | Сохранить | Новые `aud`; общий кэш `jti` на стороне Python |
| `app/api/extract/route.ts` | Сохранить | OCR — отдельным этапом в Python |
| `ml/src/rufact_ml/model.py` `detect_language` | Вывести | Заменить портом общего детектора |
| `ml/src/rufact_ml` классификаторы | Оставить экспериментальными | Выделения (границы слов, UTF-16) не исправлять, пока сигнал скрыт по D1; вернуться к ним, если сигнал снова станет публичным |
| `ml/src/rufact_ml/training.py`, `english_training.py` | Заморозить | Без новых запусков до лицензионно чистых данных |
| `docs/CLAIM_ANALYSIS_CONTRACT.md` | Переписать под v5 | v4 как приложение совместимости |
| `docs/BACKEND_AND_ML.md` | Исправить подтверждённые неточности Codex-ревью | Отдельная задача |

---

## 14. Что подтверждено, что предположено, что не проверено

**Подтверждено** кодом, прогоном или документацией: разделы 1.1-1.5 полностью; ограничения
pgvector, Procrastinate, PostgreSQL FTS, Tavily, Next.js `after()`; факты API и цены из
раздела 9 и приложения A с датой проверки.

**Предположения (требуют измерения):** число токенов на проверку и цена; задержки 12.3;
пороги 6.5, 8.5, 8.8, 12.2; удобство опроса против SSE; польза каждого варианта запроса;
качество NLI и NER для узбекского; применимость таблицы транслитерации без исключений.

**Не проверено:**

- поведение на реальных пользовательских текстах (все прогоны — на синтетических фикстурах и
  подменённых провайдерах);
- живые ответы Tavily и Gemini, фактический расход и качество текущего конвейера на реальных
  утверждениях;
- домены и Telegram-каналы из списка ревьюера: ни один не проверен как официальный;
- юридические выводы: лицензии LIAR и Taiga для продукта с пожертвованиями, закон о
  персональных данных (пересказ отчёта субагента), толкование условий Telegram (§1.5 API Terms,
  §4.3 Bot Developer Terms) для пересланных постов и каналов партнёров, соответствие текущего
  бота условиям для ботов;
- производственные настройки: `INTERNET_DAILY_MAX_REQUESTS`, регион Upstash,
  `RUFACT_ALLOWED_HOSTS` на Render, план Vercel, уровень Gemini (Free или платный);
- квота и покрытие Google Fact Check API (нужен ключ), цены Vision и Web Risk (только сниппет),
  лицензия stat.uz, смысл «все права защищены» рядом с CC BY-SA на data.egov.uz;
- дословный текст `forward_origin` и `MessageOriginChannel` (подтверждён только сводкой
  страницы Bot API);
- в репозитории Telethon на Codeberg и в условиях Exa никто не заглядывал.

---

## 15. Как воспроизвести проверки

Скрипты лежат вне репозитория (папка заметок сессии), команды ниже повторяют их суть. Все
прогоны локальные, без сети; провайдеры подменены.

1. **Детекторы языка (№ 9, 10, F1).** Для каждой записи `tests/fixtures/language-corpus.json`
   и `language-redteam.json` вызвать `detectTextLanguage` из `lib/text-language.ts`
   (`node --experimental-strip-types`) и `rufact_ml.model.detect_language`
   (`uv run --project ml python`). Модель, которую получит текст: `null`, если Next.js дал не
   `ru`/`en`; иначе язык Python, если он `ru`/`en`; иначе 422. Результат: 3000 записей; 11
   узбекских → RU/EN модель; 4 русских → английская; 63 → 422.
2. **Выделения ML (№ 7, 8).** Загрузить обе модели, `predict` на всех RU/EN фикстурах и на
   четырёх текстах с эмодзи и U+0085; проверить каждое выделение так же, как
   `lib/api.ts:651-657`, и наличие буквы или цифры сразу до или после выделения. Результат:
   2949 выделений, 15 отброшено клиентом, 57 не на границе слова.
3. **Контракт (№ 1-6).** Вызвать `requestGeminiAssessment`, `requestTavilyEvidence`,
   `requestAiChat`, `resolveAnalysis` и `analyzeText` с подменённым `fetch` и зависимостями.
4. **Метрики (№ 11, 12).** Прочитать `ml/artifacts/metrics.json` и
   `ml/artifacts/en/metrics.json`; не пересчитывались.
5. **Базовые тесты:** `npm run test:unit` — 265/265, `npm run test:ml` — 40/40 на `8e2608a`.

---

## Приложение A. Внешние API и документация (проверено 13.12.2026)

Страницы читали субагенты этой сессии 13.12.2026 автоматическим загрузчиком; длинные страницы
читались частями с автоматическим пересказом. Пометка «сниппет» — официальная страница не
отрисовалась, цифра взята из выдержки поисковика и не подтверждена. Перед решением, которое
зависит от цены, перепроверьте её в браузере (особенно страницу цен Gemini). Аккаунты не
создавались, ключи не использовались, платные API не вызывались.

| Тема | URL | Ключевое | Статус |
| --- | --- | --- | --- |
| Telegram Bot API | https://core.telegram.org/bots/api, https://core.telegram.org/bots/faq, https://core.telegram.org/bots/api-changelog | Версия 10.5 (22.11.2026); нет чтения истории; `channel_post` только участнику; хранение обновлений ≤ 24 ч; `forward_origin`/`MessageOriginChannel` | На странице; `forward_origin` — по сводке |
| Telegram API Terms | https://core.telegram.org/api/terms, https://core.telegram.org/api/obtaining_api_id | §1.5 запрет AI/ML на данных Telegram; один `api_id` на номер | На странице, без даты редакции |
| Условия для ботов | https://telegram.org/tos/bot-developers | §4.3 сбор данных и AI-продукты; §4, §4.2, §4.4; §6.2.4 $0,013 за звезду | На странице |
| Stars | https://core.telegram.org/bots/payments-stars | Цифровые товары только в Stars; `XTR`, пустой `provider_token`; ответ на pre-checkout за 10 с | На странице |
| Telethon | https://pypi.org/project/Telethon/, https://github.com/LonamiWebs/Telethon | 1.46.0, MIT; GitHub заархивирован 21.02.2026, переезд на Codeberg | На странице |
| Google Fact Check Tools | https://developers.google.com/fact-check/tools/api, https://developers.google.com/terms | `claims:search`, `languageCode`; цена и квота не указаны; §5(e) | На странице; квота не найдена |
| Tavily | https://www.tavily.com/pricing, https://docs.tavily.com/documentation/api-credits, https://docs.tavily.com/documentation/api-reference/endpoint/search, https://www.tavily.com/terms | Цены и планы (9.1); `include_domains_mode: prefer/restrict`; `published_date` при `include_published_date` или `topic: news`; обучение на данных клиента | На странице |
| Gemini | https://aistudio.google.com/docs/pricing (редирект с ai.google.dev), https://aistudio.google.com/docs/terms, https://aistudio.google.com/docs/available-regions | Цены (9.1); рост цен 3.6/3.8 Flash с 01.01.2027; Free используется для улучшения продуктов; Grounding нельзя кэшировать; Узбекистан — доступный регион | На странице |
| ЦБ Узбекистана | https://cbu.uz/uz/arkhiv-kursov-valyut/json/, https://cbu.uz/en/arkhiv-kursov-valyut/veb-masteram/ | JSON/XML без ключа, по дате и валюте; условий нет | На странице и живой ответ |
| Открытые данные | https://data.egov.uz/, https://data.egov.uz/user_en.pdf | CC BY-SA 4.0 и «все права защищены»; API с токеном | На странице; токен — сниппет |
| lex.uz | https://lex.uz/ru/lexuz | Оператор «Адолат»; API и условий нет; robots.txt 404 | На странице |
| stat.uz | https://api.stat.uz/api/v1.0/categories | JSON без ключа; сайт 403; CC BY 4.0 — сниппет | Частично |
| PostgreSQL | https://www.postgresql.org/docs/current/textsearch-dictionaries.html, https://www.postgresql.org/docs/current/pgtrgm.html | PostgreSQL 19 (19.11.2026): Snowball без узбекского; `pg_trgm` — доверенный модуль | На странице |
| pgvector | context7 `/pgvector/pgvector` (README) | HNSW: `vector` до 2000, `halfvec` до 4000 измерений; итеративное сканирование с фильтрами | Документация |
| Procrastinate | context7 `/procrastinate-org/procrastinate` | Очередь на PostgreSQL, периодические задачи, блокировки, повтор зависших | Документация |
| Next.js `after()` | `node_modules/next/dist/docs/01-app/03-api-reference/04-functions/after.md` | Работает в пределах `maxDuration` | Локальная документация 16.3.8 |
| Закон о персональных данных | https://lex.uz/docs/4396428 | Ст. 27¹ в редакции ЗРУ-1125 от 26.03.2026 (раздел 10.4) | Прочитано субагентом |
| XNLI, Belebele | https://huggingface.co/datasets/facebook/xnli, https://huggingface.co/datasets/facebook/belebele | XNLI без узбекского; Belebele с `uzn_Latn` | На странице |
| Модели | Карточки `BAAI/bge-m3`, `BAAI/bge-reranker-v2-m3`, `intfloat/multilingual-e5-large(-instruct)`, `Qwen/Qwen3-Embedding-0.6B` | Лицензии и размеры (9.4) | На странице |
| Инструменты | https://pypi.org/project/trafilatura/, https://github.com/tesseract-ocr/tessdata_best, https://stanfordnlp.github.io/stanza/available_models.html | Trafilatura Apache-2.0; Tesseract `uzb`/`uzb_cyrl`; в Stanza узбекского нет | На странице |
| Vercel | https://vercel.com/pricing, https://vercel.com/legal/terms | Pro $20; Hobby — некоммерческое использование | На странице |
| Render | https://render.com/pricing, https://render.com/docs/free, https://render.com/docs/postgresql-extensions | Цены 9.1; ограничения Free; pgvector | На странице |
| Upstash, Neon, Supabase | https://upstash.com/pricing/redis, https://neon.com/pricing, https://supabase.com/pricing | Upstash $0,20/100 тыс. команд; Neon Launch $0,106 за CU-час + $0,35 за ГБ-месяц; Supabase Pro от $25 | На странице |
| Brave Search | https://brave.com/search/api/ | $5 за 1000 запросов; хранение результатов — только индивидуальный план | На странице |
| Exa | https://exa.ai/pricing | $7 за 1000 (auto/fast), $10 бесплатно в месяц | На странице; условия не читались |
| GDELT | https://blog.gdeltproject.org/gdelt-doc-2-0-api-debuts/ | Бесплатно, включая коммерческое использование, с указанием источника | На странице |
| Wikidata | https://www.mediawiki.org/wiki/Wikidata_Query_Service/User_Manual | CC0; таймаут 60 с; 5 параллельных запросов на IP | На странице |
| Crossref, OpenAlex | https://www.crossref.org/documentation/retrieve-metadata/rest-api/access-and-authentication/, https://help.openalex.org/how-to-use-the-api/rate-limits-and-authentication | Crossref polite 10/с; OpenAlex CC0, бюджет $1/день с бесплатным ключом | На странице |
| Vision, Web Risk | https://docs.cloud.google.com/vision/docs/languages, https://docs.cloud.google.com/web-risk/docs/overview | Узбекский в Vision — experimental; цены $1,50/1000 и $0,50/1000 — сниппет | Частично |
