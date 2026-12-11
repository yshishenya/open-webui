# Рост конверсии. Выпуск A: измерение

## Meta

- Type: feature
- Status: active
- Owner: Claude (перенос сессии Codex 01a259af)
- Branch: codex/feature/conversion-retention-20261210
- SDD Spec (JSON, required for non-trivial): meta/sdd/specs/pending/conversion-retention-abc-20261-2026-12-10-1304.json
- Created: 2026-12-10
- Updated: 2026-12-11

## Context

План: `meta/memory_bank/specs/work_items/2026-12-10__plan__conversion-retention-growth.md` (этап 0, выпуск A).
Метрика показывает 0 достижений цели первой оплаты, хотя в базе есть подтверждённые зачисления.
Данные прода (только чтение, без персональных данных): все доставки в Метрику в статусе `pending` относятся к
пользователям без `client_id`: `first_payment_confirmed` 1/1, `payment_confirmed` 1/1, `payment_created` 2/2,
`signup_completed` 7/7. `deliver_metrica` откладывал такие доставки на 180 с бесконечно: без терминального статуса
и без видимости в отчёте.

## Goal / Acceptance Criteria

- [x] Доставка в Метрику без `client_id` получает терминальный статус `no_client_id` после окна ожидания (7 суток).
- [x] В окне ожидания доставка остаётся `pending`, с интервалом 900 с, без обращений к Метрике.
- [x] Статус виден в существующем отчёте воронки (группировка `destination/state`), миграция не нужна.
- [x] Серверные исходы ответа: `first_response_received` (из серверного чекпоинта успеха, `origin=server`),
      `request_blocked` (код причины биллинга) и `response_failed` (`error` | `connection_closed`). Идемпотентны по операции,
      только при согласии, без текста запроса, ответа и ошибок.
- [ ] Серверные события «запрос принят / поставлен в обработку / ответ начат / показан клиенту». `first_prompt_submitted`
      по-прежнему отправляет клиент (`Chat.svelte`) и срабатывает также для запросов, которые затем блокируются по балансу.
- [x] Сверка Метрики с ledger одним отчётом: `GET /api/v1/analytics/revenue-reconciliation?start&end` (только админ, `no-store`).
      Деньги берутся только из ledger. По каждой проводке: `recorded` / `missing` / `no_identity` / `no_consent` / `before_cutoff`,
      затем состояние доставки в Метрику, первая оплата, события без проводки (`events_without_ledger`), флаг `consistent`.
      Только агрегаты, без идентификаторов. Интерфейса в админке нет, только API.
- [x] Дубль бесплатной модели убран в проде: отключены `gpt-5.6-luna` и `gpt-oss-20b` (см. «Разбор бесплатной модели»).
- [x] Предупреждение о платной модели и выбор при нехватке средств: сделано и выкачено в прод 2026-12-11
      (спека `2026-12-11__feature__paid-model-paywall-choice.md`). Там же: кнопки «Пополнить баланс» и «Повторить» под отказом
      и три готовые задачи на пустом экране чата.
- [x] Восстановление ответа после разрыва соединения без дубля `first_response_received`: цепочка проверена по коду, инвариант
      «не больше одного события на аккаунт» закреплён тестами (см. «Разбор восстановления ответа»).
- [ ] Живая проверка разрыва: закрытая вкладка, смена мобильной сети и Wi-Fi, обрыв websocket во время ответа (нужен стенд с бэкендом).

## Non-goals

- Эксперименты выпусков B, C, D.
- Изменение тарифов, пакетов пополнения и правил доступа к моделям.
- Повторная отправка исторических событий в Метрику.

## Scope (what changes)

- Backend:
  - `utils/airis/analytics.py`: константы и ветка без `client_id` в `deliver_metrica`.
  - `utils/airis/analytics_chat.py` (новый): `record_response_completed`, `record_chat_failure`, `classify_failure`.
  - `models/task_success.py`: хук после `insert_success` в `record_success` и в `reconcile_success`.
  - `main.py`: хук в блоке `finally` обработки ошибок чата.
  - `utils/airis/analytics_reconciliation.py` (новый) и маршрут в `routers/airis_analytics_reports.py` (+17 строк, fork-owned).
- Frontend: N/A на этом шаге.
- Config/Env: N/A.
- Data model / migrations: N/A (`airis_analytics_delivery.state` это `Text` без CHECK).

## Implementation Notes

- Тесты: `backend/open_webui/test/apps/webui/utils/test_analytics_core.py::test_metrica_without_client_id_waits_then_ends_visibly`.
- Граничный случай: `client_id` может прийти позже через `/context`, поэтому окно ожидания 7 суток. Возобновление уже
  закрытых `no_client_id` не реализовано.
- Известные ограничения: ответ с HTTP-кодом >= 400, пришедший не исключением (путь `get_response_error_detail`),
  классифицируется как `response_failed/error`, а не `request_blocked`.
- Не связано с этим шагом, но замечено: в PostHog 59 доставок в статусе `failed` (12 попыток). Причина не исследована.

## Разбор бесплатной модели (2026-12-11, прод только чтение)

- В проде две активные модели с названием «GPT 6 Luna»: `gpt-6-luna` (базовая) и `gpt-5.6-luna` (`base_model_id = gpt-6-luna`).
  Обе с `meta.lead_magnet = true`, у обеих активные тарифы. Третья бесплатная: `openrouter/openai/gpt-oss-20b`.
  Всего активных моделей 30, видимых в селекторе 18, бесплатных 3.
- `ui.default_models = "gpt-6-luna"`: по умолчанию выбирается бесплатная модель. Автовыбор платной сейчас не происходит.
  Теоретический риск: `Chat.svelte` (~3735) при отсутствии подходящей модели по умолчанию берёт первую доступную.
- Бейдж «Free access eligible» в `ModelItem.svelte` уже есть (по `meta.lead_magnet`), как и скрытие `meta.hidden` в `Selector.svelte`.
  Скрытая модель остаётся рабочей для старых чатов.
- Предупреждения о платной модели до отправки нет. Есть только уведомление после запроса (`billing_reservation.ts`, `reason: paid_model`).
- Выполнено в проде 2026-12-11 по прямому указанию владельца (одна транзакция, проверка числа строк = 2, `/health` = 200, перезапусков 0):
  `gpt-5.6-luna` и `openrouter/openai/gpt-oss-20b` отключены (`model.is_active = false`), строки и тарифы не удалены.
  `gpt-5.6-luna` уже была скрыта (`meta.hidden`) и не использовалась с ноября (1015 старых сообщений, 0 за 14 дней);
  `gpt-oss-20b`: 39 сообщений, 0 за 14 дней. Остальное не тронуто: `gpt-oss-20b` остаётся в списке `model_ids` подключения OpenRouter
  (`openai.api_configs`), но без активной строки модели не попадает в список. Теперь активна одна бесплатная модель `gpt-6-luna`.
  Копия таблицы `model` (189 строк): `/home/yan/airis-backups/model-table-before-20261211.sql` на хосте AIris.
  Откат: `UPDATE model SET is_active = true WHERE id IN ('gpt-5.6-luna','openrouter/openai/gpt-oss-20b');`
- Предупреждение до отправки и выбор при нехватке средств вынесены в отдельную спеку:
  `meta/memory_bank/specs/work_items/2026-12-11__feature__paid-model-paywall-choice.md`.

## Upstream impact

- Upstream-owned files touched: `backend/open_webui/main.py` (+5 строк).
- Why unavoidable: все ошибки чата, включая 402, сходятся только в этом `finally`. Другого общего места нет.
- Minimization strategy: один вызов `safely_record_chat_failure(...)` с ленивым импортом; вся логика в fork-owned
  `analytics_chat.py`. Запись не может уронить чат: таймаут 3 с и перехват всех исключений, кроме отмены.
- Не тронуто: black хотел бы переформатировать два чужих фрагмента `main.py` (~1528, ~1990), они не мои, оставлены.

## Verification

Compose на хосте AIris не использовался: `container_name: airis` и `airis-postgres` совпадают с боевыми контейнерами.
Тесты запускались в одноразовом контейнере из уже загруженного образа, без сети и без прод-переменных,
код worktree смонтирован только для чтения (`/tmp/airis_pytest.sh` на хосте).

- До правок: `test_analytics_core.py` + `test_analytics_payments.py` = 29 passed.
- Связанные наборы (аналитика, отчёты воронки, task_success, task_error_payload, onboarding, chat_dispatch_replay,
  chat_sparse_save, data_retention): 207 passed, 2 skipped.
- Новые: 2 теста в `test_analytics_core.py`, 15 в `test_analytics_chat_outcomes.py`, 7 в `test_analytics_reconciliation.py`.
- Связанные наборы после сверки: 114 passed, 1 skipped (аналитика, платежи, исходы, сверка, отчёты воронки, task_success).
- Мутации сверки (7): тестовые платежи как деньги, игнор согласия, игнор «сирот», окно первой оплаты, один чанк, игнор cutoff,
  «пропуск не дефект». Первый прогон не ловил последнюю: добавлены изолированные тесты на единичный пропуск.
- Мутационная проверка: снятие хука в `record_success`, не-идемпотентный ключ, утечка текста ошибки в свойства и снятие
  предпроверки без блокировки: каждая мутация роняет хотя бы один тест.
- `black --check` чист для моих файлов. `ruff` в образе отсутствует, не запускался.
- Прод, только чтение (SQL, без запуска кода ветки: импорт `open_webui` на проде может запустить миграции).
  25 настоящих зачислений (8 200 ₽); у 15 из них пользователь с согласием, у 10 нет аналитической идентичности.
  Из 15: 4 записаны, 11 до запуска аналитики (`AIRIS_ANALYTICS_ENABLED_AT` = 2026-10-01 19:08 UTC), пропущенных 0.
  Метрика по 4 `payment_confirmed`: 2 доставлены, 1 `unmatched` (Метрика не связала), 1 без `client_id`;
  `first_payment_confirmed` без `client_id`. Вывод: событийная сторона исправна, потери только в Метрике.
- Хук в `main.py` юнит-тестом не покрыт (огромный обработчик): проверена только компиляция. Нужна проверка на стенде:
  тестовый пользователь без баланса -> одно событие `request_blocked` в PostHog.
- Полный backend набор и frontend проверки не выполнялись.

## Task Entry (for branch_updates/current_tasks)

- [ ] **[CONV-A]** Выпуск A: измерение конверсии
  - Spec: `meta/memory_bank/specs/work_items/2026-12-10__feature__conversion-retention-release-a.md`
  - Owner: Claude (перенос сессии Codex 01a259af)
  - Branch: `codex/feature/conversion-retention-20261210`
  - Started: 2026-12-11
  - Summary: Метрика больше не держит доставки без client_id вечно в pending: терминальный статус no_client_id.
  - Tests: 38 passed (analytics core/payments/funnel reports), black чистый.
  - Risks: исторические pending станут no_client_id при первом проходе диспетчера, это ожидаемо.

## Risks / Rollback

- Risks: доставка, закрытая как `no_client_id`, не возобновится, если `client_id` придёт после окна.
- Rollback plan: откат коммита. Строки со статусом `no_client_id` вручную вернуть в `pending`.

## Completion Checklist

- [ ] Остальные пункты выпуска A выполнены
- [ ] SDD: `meta/tools/sdd check-complete <spec_id> --json`, затем `complete-spec`
- [ ] Запись branch update переведена в Done

## Разбор восстановления ответа (2026-12-11)

Что уже работало до этой правки (код, не менялся):

- **Клиент после разрыва** (`Chat.svelte`, `handleSocketConnect`): заново входит в комнату чата, перечитывает чат с сервера (`refreshChat`), запрашивает
  активные запуски (`getRunIdsByChatId`). Если запусков нет, а ответ остался недописанным, грузит чат целиком. Если и после этого ответ не завершён,
  показывает понятное состояние «Connection lost. Please retry.» вместо вечной загрузки.
- **Запрос, потерянный при отправке** (`recoverPendingDispatch`, `getChatDispatch`): сохранённый запрос не уходит дважды, пользователь видит статус
  (принят / неизвестно / не принят).
- **Событие первого ответа:** `first_response_received` хранится в аккаунте один раз (ключ события равен его имени). Браузерная копия после
  серверной получает `accepted=false`, а цель в Метрике срабатывает только при `accepted=true`, поэтому дубля нет в обоих каналах.
- **Сервер видит результат сам:** успех фиксируется по чекпоинту завершённого видимого ответа (текст или файл; пустой, обрезанный, ответ с ошибкой,
  отменённый и фоновая работа не считаются). Ответ только с файлом браузер не засчитывал (ему нужен видимый текст), сервер засчитывает.
- **Сбой записи успеха:** три попытки, затем отметка остаётся в сообщении и подхватывается сверкой каждые 5 минут (`reconcile_success`).

Что добавлено: тесты порядка событий (браузер до сервера, сервер до браузера, чередование: всегда ровно одна запись) и тест «браузер не отчитался,
запись успеха упала, сверка записала ровно одно серверное событие; повторная сверка ничего не добавляет». Мутация (убрать событие из сверки) поймана.
Продуктовый код не менялся.

Не проверено: перечисленные в плане сетевые сценарии вживую. Для них нужен стенд с настоящим бэкендом и сокетом; на проде такие
проверки не делались.
