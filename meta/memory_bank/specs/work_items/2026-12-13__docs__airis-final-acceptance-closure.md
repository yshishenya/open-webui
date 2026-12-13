# Итог технической приёмки AIRIS и закрытие owner-наблюдения

## Meta

- Type: docs / operational acceptance
- Status: done — технический этап; полная приёмка A/B открыта
- Owner: Codex
- Branch: codex/docs/airis-final-acceptance-20261213
- SDD Spec (JSON, required for non-trivial): N/A — документация и проверки без изменения приложения, схемы или зависимостей
- Created: 2026-12-13
- Updated: 2026-12-13

## Context

Собственное owner-only наблюдение уже достигло исходной границы и было закрыто по прямому решению пользователя. В рабочей копии оставалась необходимость проверить последний технический результат и отделить его от внешней приёмки. Чужой расширенный production-запуск сохранён без изменений.

## Goal / Acceptance Criteria

- [x] Зафиксировать закрытие только прежней группы с сохранением истории, очереди и денег.
- [x] Повторно выполнить полный frontend-тест в контейнере с доступным `bash`.
- [x] Зафиксировать точный production runtime, образ, исходник, здоровье и эффективные переключатели.
- [x] Сохранить границы доказательств существующего browser onboarding E2E и не выдать испытательные фикстуры за внешнюю приёмку.
- [x] Зафиксировать незавершённые условия A.01–A.09 и B.01–B.06.
- [ ] Получить независимых участников, физический телефон, реальные VK/Yandex-входы, внешний Inbox/Reply-To/отписку, второго оператора, реальный платёж и подтверждённый чек.

## Non-goals

- Не включать B и не расширять состав.
- Не останавливать чужой production-запуск и не менять его согласия, адресатов, транспорт или пароль.
- Не выполнять диагностику Proton/HOSTKEY по прямому решению пользователя.
- Не подтверждать деньги или полезность за пользователя.
- Не выдавать локальные SMTP, модель и платёжные фикстуры за внешний результат.

## Scope (what changes)

- Backend: нет изменений.
- Frontend: нет изменений.
- Config/Env: нет изменений.
- Data model / migrations: нет изменений.
- Documentation: этот work item и branch update с результатами проверки.

## Implementation Notes

- Закрытая owner-группа: `b2bb2ba1-5edc-43b2-bee0-3c7af34408e5`.
- Перед закрытием заново сверены часы, образ, health, эффективные переключатели и состав.
- Снимки до и после показали только добавление `closed_at`. Сохранены 5969 завершённых проходов, 6 наблюдений, 13 событий, 175 записей очереди, 0 `Payment`, 0 `LedgerEntry`, 3 `TaskSuccess` и кошелёк.
- Автоматизация `airis` удалена через штатный `automation_update`. Повторный список автоматизаций пуст.
- Production использует чужой расширенный запуск на образе `ghcr.io/yshishenya/open-webui:prices-f1e6151fce`, image ID `sha256:e073803332f6812e2931329bdf70999bc1c23b37f286e412857ca0f9dacdb990`, source endpoint `7424b588365c13ca87c6c06f62e62b302151cae1`, health `healthy`, `/health=200`, `restart count=0`, `OOMKilled=false`. Его `queue/A/B/product=true`, `dry-run=false`, `pilot_only=false`, scope пустой. Эти настройки не менялись.

## Verification

- Frontend full suite in Docker with temporary `apk add --no-cache bash`:
  `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm --no-deps airis-frontend sh -lc "apk add --no-cache bash >/dev/null && npm run test:frontend"`
  — **277 test files, 3026 tests passed, exit 0**.
- Svelte check from the preceding exact-source verification: `0 errors, 32 warnings` with `NODE_OPTIONS=--max-old-space-size=4096`.
- Backend AIRIS target set from the preceding exact-source verification: `251 passed, 2 skipped`. The source was unchanged, so the complete set was not repeated.
- Existing current-image onboarding evidence remains accepted for source `59d2abfb30c4837b079d4e7bf0d42746744ba9c2` and image digest `sha256:1f131329b3ee06fbe1b0fa296c0b98a6a38daf651ba9c15ad977a2007bebd0ae`: 32/32 browser cases passed in Chromium and Firefox at 390×844. It uses local provider, payment and SMTP fixtures and therefore does not close external A/B gates.
- A fresh image build from `f1e6151fce` was attempted with `USE_SLIM=true`. The ordinary build stopped with Docker Desktop `ResourceExhausted: cannot allocate memory`. A second attempt prepared the listed Pyodide and ONNX WASM assets in a temporary container and passed `static/.airis-production.sha256`, then Vite stopped with `FATAL ERROR: Reached heap limit` at `NODE_MAX_OLD_SPACE_SIZE=2048`. The generated assets and lockfile were removed after the attempt. No application source was changed.
- A fresh SELECT-only server check at `2026-12-13T20:08:15Z` found the former owner scope closed with one member, 5969 completed runs and no failed runs. The live production environment is a different expanded campaign with `queue/A/B/product=true`, `dry-run=false`, `pilot_only=false`, an empty observation scope, 139 members, 40 payments and 12003 ledger entries. The container is healthy and its internal `/health` returned 200. This campaign was preserved unchanged.
- A read-only attempt to pull the live image tag for a disposable exact-source browser run returned registry error `manifest unknown`. No local test stand was started and no production image or container was changed.
- Closure evidence: `/Users/yshishenya/.codex/private-artifacts/airis-observation-stop-20261213/RESULT.md`, `closure-result.txt`, `runtime.txt`, `owner-facts.txt`, `automation-result.json`.

## Upstream impact

- Upstream-owned files touched: none.
- Why unavoidable: N/A.
- Minimization strategy: documentation-only change in a dedicated worktree.

## Remaining acceptance gates

The product implementation and local technical paths are covered by existing evidence, but full A/B acceptance remains incomplete. The following require real external evidence:

- independent voluntary pilot and independent usefulness assessment
- physical-phone path `guide → login → prepared example → explicit send → answer → reopen saved chat`
- applicable fresh VK and Yandex sign-ins
- delivery folder, headers, `Reply-To`, unsubscribe and support reply
- confirmed access for the second support operator
- real payment, provider receipt and confirmed ledger credit
- real 24h, 72h and 14d windows for the applicable cohort
- mature cohort denominators and report

## Risks / Rollback

- Risks: Full A/B remains blocked by external evidence. The current production runtime belongs to another expanded campaign and must not be stopped by this branch.
- Rollback plan: Documentation-only commit can be reverted. The closed owner group and preserved records are not deleted. The foreign production launch remains untouched.

## Completion Checklist

- [x] Mandatory project docs and AIRIS runbook read.
- [x] Current foreign checkout preserved.
- [x] Technical checks recorded with exact commands and limits.
- [x] Branch update entry added.
- [x] Work item committed and pushed to the dedicated branch.
- [ ] Full user, mail, social-login, second-operator and financial acceptance.
