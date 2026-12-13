# Серверные события активации чата AIRIS

## Meta

- Type: feature
- Status: done
- Owner: Codex
- Branch: codex/feature/server-funnel-events-20261213
- SDD Spec (JSON, required for non-trivial): `meta/sdd/specs/completed/airis-server-funnel-events-202-2026-12-13-2318.json`
- Created: 2026-12-13
- Updated: 2026-12-13

## Context

Выпуск A уже фиксирует первый завершённый ответ на сервере и причины отказа, однако отчёт не видит промежуточные серверные факты, если браузер потерял соединение. План роста требует без текстов и персональных данных записывать принятие запроса, постановку в обработку, начало ответа и показ результата клиенту.

## Goal / Acceptance Criteria

- [x] Записывать `request_accepted`, `request_queued`, `response_started` и `response_shown` только для foreground-операций пользователя.
- [x] Привязывать события к согласию аналитики и текущему окну аналитики.
- [x] Делать повторный вход, повторную обработку и повторный вызов идемпотентными по `airis_operation_id`.
- [x] Не сохранять текст запроса, ответ, email, токены, платёжные идентификаторы или необезличенные ошибки.
- [x] Не менять результат чата при недоступности аналитики.
- [x] Покрыть успешный путь, queued-путь, ошибки и повторы тестами.
- [x] Обновить руководство и статус выпуска A доказанными фактами.

## Non-goals

- Не менять платёжный поток, транспорт SMTP, согласия или производственные переключатели.
- Не считать серверное событие доказательством доставки письма, Inbox, полезности или оплаты.
- Не добавлять клиентский текст в аналитику.

## Scope (what changes)

- Backend:
  - Общий helper в `backend/open_webui/utils/airis/analytics_chat.py`.
  - Тонкие вызовы из `main.py` и `utils/middleware.py` в местах принятия, очереди, начала и показа ответа.
  - Тесты consent/idempotency/content-free.
- Frontend: нет изменений.
- Config/Env: нет изменений.
- Data model / migrations: нет изменений. Используется существующий `airis_analytics_event`.

## Implementation Notes

- Ключ события имеет форму `<operation_id>:<event_name>` и проходит через существующую уникальность события.
- Для queued-сообщения событие записывается после подтверждённого помещения в очередь.
- Для agent-пути `request_accepted` записывается перед `response_started`, чтобы цепочка не начиналась с середины.
- `response_started` записывается перед первым вызовом модели, `response_shown` после отправки клиентского completion-события.
- Для не-stream ответа показ считается после формирования completion payload. Для stream ответа — после первого вывода в клиентский поток.
- Все вызовы helper защищены тайм-аутом и не должны прерывать чат.

## Upstream impact

- Upstream-owned files touched: `backend/open_webui/main.py`, `backend/open_webui/utils/middleware.py`.
- Why unavoidable: только эти тонкие входы видят общий foreground-путь и фактический момент передачи результата.
- Minimization strategy: вся логика остаётся в fork-owned `analytics_chat.py`, в upstream-файлах только короткие guarded hooks.

## Verification

- Targeted backend tests for `analytics_chat` and chat response handlers.
- `git diff --check`.
- Docker Compose backend target set when resources allow.

Executed in the existing local test image:

- `82 passed, 1 skipped` for analytics chat outcomes, funnel reports and task-success regressions, including handler-level `response_shown` coverage.
- `python -m compileall` passed for all changed Python modules.
- `black --check --line-length 120 -S` passed for fork-owned changed modules and tests.
- `main.py` and `utils/middleware.py` retain unrelated pre-existing formatting differences, so they were not reformatted.

## Risks / Rollback

- Risks: промежуточные события могут отсутствовать для старых операций, а provider timeout может оставить только `request_accepted` или `response_started`.
- Rollback plan: revert the documentation and hook commit. Existing first-response and failure events remain unchanged.

## Completion Checklist

- [x] SDD spec activated and completed.
- [x] Tests pass.
- [x] Branch update moved to Done.
- [x] Commit pushed to `origin/codex/feature/server-funnel-events-20261213`.
