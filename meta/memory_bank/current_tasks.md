# Current Tasks

This file tracks active development tasks for the Airis project.

**Worktree/branch rule:** do **not** edit this file on non-integration branches (`feature/*`, `bugfix/*`, `refactor/*`, `docs/*`, `codex/*`). Use `meta/memory_bank/branch_updates/*` and consolidate on the integration branch per `meta/memory_bank/guides/task_updates.md`.

For non-trivial work items, each entry should include a `Spec:` link to a work item spec under `meta/memory_bank/specs/work_items/` (see `meta/memory_bank/specs/README.md`).

**Entry format rule (copy/paste safe):**

- Use the same bullet structure as `meta/memory_bank/branch_updates/_template.md`.
- Keep entries short; detailed design/implementation notes live in the work item spec.
- Minimum fields per entry:
  - `Spec: ...`
  - `Owner: ...`
  - `Summary: ...`
  - `Done:` (for completed) or `Started:` (for in progress)

---

## Recently Completed (Last 7 Days)

- [x] **[RELEASE] Open WebUI 0.14.0 и регистрация Airis**
  - Spec: `meta/memory_bank/specs/work_items/2026-12-09__feature__upstream-v0.14.0.md`
  - Spec: `meta/memory_bank/specs/work_items/2026-12-09__feature__email-signup-and-social-login.md`
  - Owner: Codex
  - Branch: `airis_b2c`
  - Summary: Обновлено хранение истории чатов. Развёрнута регистрация с подтверждением адреса и выбором подписки. Проверены данные при миграции, публичная версия и здоровье сервиса. [Релиз и результаты проверок](https://github.com/yshishenya/open-webui/releases/tag/v2026.12.10.1)
  - Done: 2026-12-10

- [x] **[BUG][BILLING]** Raise wallet top-up minimum to 500 RUB
  - Spec: `meta/memory_bank/specs/work_items/2026-08-06__bugfix__billing-topup-minimum-500-rub.md`
  - Owner: Codex
  - Branch: `airis_b2c`
  - Done: 2026-08-06
  - Summary: Removed the 100 RUB top-up preset from backend defaults, env templates, local etalon config, and the frontend fallback; the available presets are now 500/1000/2000 RUB.
  - Tests: Focused backend tests attempted but blocked during collection by missing existing `aiosmtplib` in the Docker image; `python -m py_compile backend/open_webui/env.py`; `git diff --check`.
  - Risks: Low (preset/configuration-only; existing whitelist validation remains unchanged).

- [x] **[BUG][CHAT][PROD]** Restore missing chat runtime state after upstream merge
  - Spec: `meta/memory_bank/specs/work_items/2026-08-06__bugfix__chat-runtime-state-recovery.md`
  - Owner: Codex
  - Branch: `airis_b2c`
  - Done: 2026-08-06
  - Summary: Restored the missing OAuth pending state and shared chat request queue handling, then deployed immutable image `airis:c7c200151` through the guarded backup/migration workflow.
  - Tests: Focused Vitest 1/1; full frontend Vitest 22 files/93 tests; linux/amd64 image identity; verified production backup; hard Alembic gate; authenticated browser old-chat load and message submit; public/container/database health and count checks.
  - Risks: Medium (shared chat runtime and production container rollout); mitigated by current upstream state reuse, retained rollback image, verified database/data backup, unchanged schema/counts, and no volume deletion.

- [x] **[BUG][CHAT][PROD]** Recover chat loading and message entry after client-side response errors
  - Spec: `meta/memory_bank/specs/work_items/2026-08-05__bugfix__chat-loader-error-recovery.md`
  - Owner: Codex
  - Branch: `airis_b2c`
  - Done: 2026-08-05
  - Summary: Preserved chat API failures instead of swallowing them, added loader recovery, and deployed `airis:020f83e03` through a guarded backup/migration/health workflow.
  - Tests: Full frontend Vitest suite (21 files, 92 tests); local linux/amd64 image smoke test; production backup SHA256/`pg_restore --list`/tar verification; hard Alembic gate; public health/version; public chat GET; DB revision/counts; image/volume/restart checks.
  - Risks: Medium (shared chat loader and app-container recreate); mitigated by automatic rollback, retained previous image, verified backup, transactional migration gate, and no volume deletion.

- [x] **[BUG][DEPLOY][PROD]** Force production clients to detect the current frontend build
  - Spec: `meta/memory_bank/specs/work_items/2026-08-05__bugfix__frontend-build-version-cache-bust.md`
  - Owner: Codex
  - Branch: `airis_b2c`
  - Done: 2026-08-05
  - Summary: Replaced production's `dev-build` frontend version marker with immutable `fb13512cd`, allowing stale tabs to detect the new bundle and reload instead of remaining on the chat loader.
  - Tests: Guarded production backup with SHA256/`pg_restore --list`/tar verification; hard Alembic gate; production `/health`; public version marker; PostgreSQL user/chat counts; image/volume/restart checks.
  - Risks: Low-Medium (short app-container recreate; previous image retained for rollback and no database/volume changes).

- [x] **[OPS][DEPLOY][PROD]** Guarded rollout of latest `airis_b2c` image with verified backup and migration gate
  - Spec: `meta/memory_bank/specs/work_items/2026-08-05__refactor__guarded-airis-deploy.md`
  - Owner: Codex
  - Branch: `airis_b2c`
  - Done: 2026-08-05
  - Summary: Built `c48a79e8b` from the latest origin source, rehearsed Alembic against a restored PostgreSQL copy, verified application health, and deployed to production without removing persistent volumes.
  - Tests: `bash -n scripts/deploy_guarded.sh`; guarded production backup with SHA256/`pg_restore --list`/tar verification; isolated restore + `alembic upgrade head`; isolated candidate `/health`; production `/health`; production DB revision and user count; production image/volume/restart checks.
  - Risks: Medium (schema migration and container recreate); mitigated by immutable image, pre/post backup, hard migration gate, health gate, preserved previous image, and no automatic database downgrade.

- [x] **[REFACTOR][DEV][DOCKER]** Make default local stack match prod container layout
  - Spec: `meta/memory_bank/specs/work_items/2026-03-27__refactor__dev-default-prod-like-compose.md`
  - Owner: Codex
  - Branch: `airis_b2c`
  - Done: 2026-03-27
  - Summary: Switched the default local Docker helper to the single app-container shape used in production (`postgres + airis`), while keeping the split Vite HMR stack as explicit `docker:up:hmr` / `docker:up:dev`.
  - Tests: `npm run docker:down`; `npm run docker:up`; `docker compose -f docker-compose.yaml ps`; `curl -sS -o /dev/null -w '%{http_code}\n' http://localhost:3000/health`; `docker compose -f docker-compose.yaml -f docker-compose.prod.yml config --services`; `npm run docker:down`; `npm run docker:up:hmr`; `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml ps`; `curl -sS -o /dev/null -w '%{http_code}\n' http://localhost:3000`; `curl -sS -o /dev/null -w '%{http_code}\n' http://localhost:8081/health`; `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm --no-deps airis-frontend sh -lc 'echo profile-run-ok'`; `npm run docker:down && npm run docker:up`
  - Risks: Low (dev tooling only; team members now need the explicit HMR helper when they want split frontend/backend dev).

- [x] **[BUG][DEV]** Normalize dev compose UI entrypoint
  - Spec: `meta/memory_bank/specs/work_items/2026-03-27__bugfix__dev-compose-single-ui-entrypoint.md`
  - Owner: Codex
  - Branch: `airis_b2c`
  - Done: 2026-03-27
  - Summary: Added a standard `npm run docker:up:dev` command that publishes the editable Vite frontend on `3000` and keeps the backend API on `8081`, avoiding confusion with the baked UI from the backend image.
  - Tests: `npm run docker:up:dev`; `curl -sS -o /dev/null -w '%{http_code}\n' http://localhost:3000`; `curl -sS -o /dev/null -w '%{http_code}\n' http://localhost:8081/health`
  - Risks: Low (dev-only launch helper).

- [x] **[BUG][UI]** Restore user menu click actions
  - Spec: `meta/memory_bank/specs/work_items/2026-03-27__bugfix__user-menu-click-actions.md`
  - Owner: Codex
  - Branch: `airis_b2c`
  - Done: 2026-03-27
  - Summary: Restored `UserMenu` interactions by explicitly marking dropdown content/items as `no-drag-region` and adding a regression test for action and route selections.
  - Tests: `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm --no-deps airis-frontend sh -lc "if [ ! -e node_modules/.bin/vitest ]; then npm ci --legacy-peer-deps; fi; npm run test:frontend -- --run src/lib/components/layout/Sidebar/UserMenu.test.ts"`; `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm --no-deps airis-frontend sh -lc "if [ ! -e node_modules/.bin/eslint ]; then npm ci --legacy-peer-deps; fi; npx eslint src/lib/components/layout/Sidebar/UserMenu.svelte src/lib/components/layout/Sidebar/UserMenu.test.ts"`
  - Risks: Low (localized menu interaction fix in a shared component).

- [x] **[BUG][UI][BILLING]** Unify header billing chip height with adjacent buttons
  - Spec: `meta/memory_bank/specs/work_items/2026-03-12__bugfix__header-billing-access-height-unify.md`
  - Owner: Codex
  - Branch: `airis_b2c`
  - Done: 2026-03-12
  - Summary: Reduced the header billing chip to a single `34px` outlined pill with `card + amount + divider + plus`, removing the separate circular top-up button and aligning its height with neighboring navbar controls. Preview deployed to demo only.
  - Tests: `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm --no-deps airis-frontend sh -lc "if [ ! -e node_modules/.bin/vitest ]; then npm ci --legacy-peer-deps; fi; npm run test:frontend -- --run src/lib/components/airis/HeaderBillingAccess.test.ts"`; `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm --no-deps airis-frontend sh -lc "if [ ! -e node_modules/.bin/eslint ]; then npm ci --legacy-peer-deps; fi; npx eslint src/lib/components/airis/HeaderBillingAccess.svelte src/lib/components/airis/HeaderBillingAccess.test.ts"`; `git diff --check -- src/lib/components/airis/HeaderBillingAccess.svelte src/lib/components/airis/HeaderBillingAccess.test.ts`; `docker build -t airis:header-billing-height-unify .`; local `WEBUI_IMAGE=airis WEBUI_DOCKER_TAG=header-billing-height-unify docker compose -f docker-compose.yaml -f docker-compose.prod.yml up -d --remove-orphans --no-build --force-recreate`; local `docker inspect airis`; local `curl -sS http://localhost:3000/health`; external `curl -sS https://dev.chat.airis.you/health`
  - Risks: Low-Medium (shared header control layout changed again; mitigated by demo-only preview before prod promotion).

- [x] **[OPS][DEPLOY]** Promote merged release `47ff7292a` to demo/prod
  - Spec: `meta/memory_bank/specs/work_items/2026-03-12__ops__deploy-demo-prod-47ff7292a.md`
  - Owner: Codex
  - Branch: `airis_b2c`
  - Done: 2026-03-12
  - Summary: Built and pushed the merged PR #81 release image, then deployed the same `47ff7292a` tag to both demo and prod for deterministic rollout.
  - Tests: `docker build -t yshishenya/yshishenya:47ff7292a .`; `docker push yshishenya/yshishenya:47ff7292a`; local `WEBUI_IMAGE=yshishenya/yshishenya WEBUI_DOCKER_TAG=47ff7292a docker compose -f docker-compose.yaml -f docker-compose.prod.yml up -d --remove-orphans --no-build --force-recreate`; local `docker inspect airis`; remote `git pull --ff-only`; remote `WEBUI_IMAGE=yshishenya/yshishenya WEBUI_DOCKER_TAG=47ff7292a docker compose -f docker-compose.yaml -f docker-compose.prod.yml pull`; remote `WEBUI_IMAGE=yshishenya/yshishenya WEBUI_DOCKER_TAG=47ff7292a docker compose -f docker-compose.yaml -f docker-compose.prod.yml up -d --remove-orphans --no-build --force-recreate`; external `curl -sS https://dev.chat.airis.you/health`; remote `curl -sS http://localhost:3000/health`; external `curl -sS https://chat.airis.you/health`
  - Risks: Low-Medium (container recreate causes a short availability blip; mitigated by same-tag promotion and post-deploy health checks).

- [x] **[UI][BILLING]** Simplify header wallet chip copy and density
  - Spec: `meta/memory_bank/specs/work_items/2026-03-12__bugfix__header-billing-access-laconic-copy.md`
  - Owner: Codex
  - Branch: `airis_b2c`
  - Done: 2026-03-12
  - Summary: Reduced header billing access to card icon + amount + icon-only `+`, removed visible `Balance` / `Top up` copy, and deployed the same clean release image to demo and prod.
  - Tests: `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm --no-deps airis-frontend sh -lc "if [ ! -e node_modules/.bin/vitest ]; then npm ci --legacy-peer-deps; fi; npm run test:frontend -- --run src/lib/components/airis/HeaderBillingAccess.test.ts"`; `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm --no-deps airis-frontend sh -lc "if [ ! -e node_modules/.bin/eslint ]; then npm ci --legacy-peer-deps; fi; npx eslint src/lib/components/airis/HeaderBillingAccess.svelte src/lib/components/airis/HeaderBillingAccess.test.ts"`; `git diff --check`; demo `docker inspect airis`; demo `curl -sS https://dev.chat.airis.you/health`; prod `docker inspect airis`; prod `curl -sS http://localhost:3000/health`; prod `curl -sS https://chat.airis.you/health`
  - Risks: Low-Medium (shared header UI changed on both environments; mitigated by live deploy verification).

- [x] **[BUG][CHAT][LLM]** Fix `process_chat_response` arity mismatch
  - Spec: `meta/memory_bank/specs/work_items/2026-03-12__bugfix__chat-process-chat-response-arity.md`
  - Owner: Codex
  - Branch: `airis_b2c`
  - Done: 2026-03-12
  - Summary: Restored the `process_chat_response(response, ctx)` contract in the main chat entrypoint so non-streaming LLM requests no longer crash after payload processing.
  - Tests: `docker compose exec -T airis bash -lc "pytest open_webui/test/apps/webui/routers/test_openai_chat_billing.py -q -k test_payg_success_creates_hold_charge_usage_event"`, `docker compose exec -T airis bash -lc "python -m py_compile open_webui/main.py open_webui/test/apps/webui/routers/test_openai_chat_billing.py"`, `git diff --check -- backend/open_webui/main.py backend/open_webui/test/apps/webui/routers/test_openai_chat_billing.py meta/memory_bank/specs/work_items/2026-03-12__bugfix__chat-process-chat-response-arity.md meta/memory_bank/current_tasks.md`
  - Risks: Low-Medium (touches core chat completion path; mitigated by reusing existing middleware context builder and route-level regression coverage).

- [x] **[BUG][DEPLOY][PROD]** Restore prod boot after upstream sync deploy
  - Spec: `meta/memory_bank/specs/work_items/2026-03-11__bugfix__prod-deploy-runtime-import-hotfix.md`
  - Owner: Codex
  - Branch: `airis_b2c`
  - Done: 2026-03-12
  - Summary: Fixed the broken prod image build, restored the import contracts that crashed startup, re-enabled automated prod deploy via SSH deploy key, and added targeted regression tests for the affected modules.
  - Tests: `cd backend && uv pip install --system -r requirements.txt --dry-run`, `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm airis bash -lc "pytest -q open_webui/test/util/test_safe_get.py open_webui/test/util/test_access_control_mutable_default.py"`, `git diff --check`, `scripts/deploy_target.sh --target prod --yes --non-interactive`, prod `docker inspect airis --format "{{json .State.Health}}"`, prod `curl -fsS http://localhost:3000/health`
  - Risks: Medium (runtime/build path touched in upstream-owned files; mitigated by narrow fixes and live prod verification).

- [x] **[BUG][BILLING]** Top-up presets remained old due `.env` override
  - Spec: `meta/memory_bank/specs/work_items/2026-03-05__bugfix__billing-topup-packages-env-override.md`
  - Owner: Codex
  - Branch: `airis_b2c`
  - Done: 2026-03-05
  - Summary: Updated env sources overriding runtime billing presets and restarted service so `/billing/balance` shows `100/500/1000/2000`.
  - Tests: `docker compose up -d airis`, `docker compose exec -T airis python - <<'PY' ... /api/v1/billing/public/pricing-config ... PY` (result: `[100, 500, 1000, 2000]`)
  - Risks: Low (config-only change).

- [x] **[BUG][ACCESS]** Restore access control compatibility for model and prompt flows
  - Spec: `meta/memory_bank/specs/work_items/2026-02-15__bugfix__model-access-control-regression.md`
  - Owner: Codex
  - Branch: `airis_b2c`
  - Done: 2026-02-15
  - Summary: Restore backward compatibility in shared access checks so legacy `access_control` payloads continue to work for prompts/models/billing after upstream sync changes.
  - Tests: `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm airis bash -lc "pytest open_webui/test/apps/webui/routers/test_openai_chat_billing.py -q"`, `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm airis bash -lc "pytest open_webui/test/apps/webui/routers/test_openai_chat_billing.py open_webui/test/apps/webui/routers/test_openai_chat_billing_lead_magnet.py open_webui/test/apps/webui/routers/test_openai_chat_billing_streaming.py -q"`, `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm airis bash -lc "pytest open_webui/test/apps/webui/routers/test_prompts.py open_webui/test/apps/webui/routers/test_users.py -q"`

- [x] **[REFACTOR][CI]** Add full backend pytest gate for `airis_b2c`
  - Spec: `meta/memory_bank/specs/work_items/2026-02-15__refactor__ci-airis-b2c-backend-full-tests.md`
  - Owner: Codex
  - Branch: `airis_b2c`
  - Done: 2026-02-15
  - Summary: Run full backend pytest on PR/push to `airis_b2c` and upload JUnit artifacts for triage.
  - Tests: `npm run docker:test:backend`, GitHub Actions (Backend Tests (airis_b2c))
  - Risks: Low (CI-only)

- [x] **[REFACTOR][OPS]** Cleanup `.env`: sync with `.env.example`, remove unused, add clear comments
  - Spec: `meta/memory_bank/specs/work_items/2026-02-10__refactor__env-cleanup-clarify.md`
  - Owner: Codex
  - Done: 2026-02-10
  - Summary: Re-structure `.env` for the current deployment (no Ollama, OpenAI via UI, dev overlay used, SMTP enabled); drop overlay-only vars; add RU comments.

- [x] **[BUG][UI][BILLING][ADMIN]** Admin wallet adjustment: RU copy + RUB deltas
  - Spec: `meta/memory_bank/specs/work_items/2026-02-10__bugfix__admin-wallet-adjustment-ui-rub-input.md`
  - Owner: Codex
  - Branch: `codex/bugfix/admin-wallet-adjustment-rub-input`
  - Done: 2026-02-10
  - Summary: Перевести и упростить wallet-корректировку в админке: понятные подписи + ввод суммы в рублях с конвертацией в копейки для API.
  - Tests: `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm --no-deps airis-frontend sh -lc "npm run test:frontend -- --run src/lib/utils/airis/admin_billing_user_wallet.test.ts"`, `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm --no-deps airis-frontend sh -lc "npx eslint src/lib/components/admin/Users/UserList/EditUserModal.svelte src/lib/utils/airis/admin_billing_user_wallet.ts src/lib/utils/airis/admin_billing_user_wallet.test.ts"`
  - Risks: Low-Medium (операторский UX на финансовой операции)

- [x] **[BUG][SDD][AI-CONFIG]** SDD fidelity-review: prefer gpt-5.2-codex + OpenCode (Kimi free)
  - Spec: `meta/memory_bank/specs/work_items/2026-02-10__bugfix__sdd-fidelity-review-model-fallbacks.md`
  - Owner: Codex
  - Branch: `codex/bugfix/admin-wallet-adjustment-rub-input`
  - Done: 2026-02-10
  - Summary: Настроен приоритет `codex` → `opencode` для `sdd-fidelity-review`, с моделью `gpt-5.2-codex` и `openrouter/moonshotai/kimi-k2.5:free` (fallback на `opencode/big-pickle` при 401).
  - Tests: `python -m py_compile` (Codex/OpenCode providers), `opencode models`, `meta/tools/sdd list-review-tools --json`
  - Risks: Low (config/tooling-only)

- [x] **[REFACTOR][ENV]** Audit + document `.env`/`.env.example` variables
  - Spec: `meta/memory_bank/specs/work_items/2026-02-10__refactor__env-files-audit-and-documentation.md`
  - Owner: Codex
  - Branch: `airis_b2c`
  - Done: 2026-02-10
  - Summary: Упорядочить и прокомментировать `.env*`, сверить переменные с кодом/compose и починить passthrough для Compose.
  - Tests: `docker compose -f docker-compose.yaml config`
  - Risks: Low (config/docs-only; tiny Compose env passthrough changes)

- [x] **[BUG][AUTH]** VKID one-click login + Telegram icon hitbox + official Yandex/VK icons on `/auth`
  - Spec: `meta/memory_bank/specs/work_items/2026-02-09__bugfix__auth-vkid-direct-login-telegram-hitbox-yandex-icons.md`
  - Owner: Codex
  - Branch: `codex/bugfix/auth-vkid-direct-login`
  - Done: 2026-02-09
  - Summary: Fix Telegram icon click area, make VK/OK/Mail one-click via `VKID.Auth.login`, and swap in official icons (including Yandex).
  - Tests: `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm --no-deps airis-frontend sh -lc "npm run test:frontend -- --run"`, `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm --no-deps -e NODE_OPTIONS=--max-old-space-size=4096 airis-frontend sh -lc "npm run build:vite"`
  - Risks: Low-Medium (auth UX flow touches; verify Telegram click-through and VKID popup behavior on mobile).

- [x] **[UI][BILLING][ADMIN]** Admin: user wallet balance adjustment
  - Spec: `meta/memory_bank/specs/work_items/2026-02-09__feature__admin-user-wallet-balance-edit.md`
  - Owner: Codex
  - Branch: `airis_b2c`
  - Done: 2026-02-09
  - Summary: Add admin-only wallet snapshot and balance adjustment from Edit User modal with ledger+audit tracking.
  - Tests: `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml exec -T airis bash -lc "pytest -q open_webui/test/apps/webui/routers/test_admin_billing_wallet_adjust.py open_webui/test/apps/webui/utils/test_wallet_service.py::TestWalletService::test_adjust_balances_updates_wallet_and_creates_adjustment_entry open_webui/test/apps/webui/utils/test_wallet_service.py::TestWalletService::test_adjust_balances_idempotent_by_key open_webui/test/apps/webui/utils/test_wallet_service.py::TestWalletService::test_adjust_balances_requires_reason_and_non_zero_delta open_webui/test/apps/webui/routers/test_billing_subscription.py"`, `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml -f .codex/docker-compose.codex.yaml run --rm --no-deps pytools "python -m pip install -U pip >/dev/null && python -m pip install -q 'ruff>=0.1' && ruff check backend/open_webui/routers/admin_billing.py backend/open_webui/utils/wallet.py backend/open_webui/models/audit.py backend/open_webui/test/apps/webui/routers/test_admin_billing_wallet_adjust.py backend/open_webui/test/apps/webui/utils/test_wallet_service.py"`, `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm --no-deps airis-frontend sh -lc "npm run test:frontend -- --run src/lib/utils/airis/admin_billing_user_wallet.test.ts"`, `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm --no-deps airis-frontend sh -lc "npx eslint src/lib/apis/admin/billing.ts src/lib/components/admin/Users/UserList/EditUserModal.svelte src/lib/utils/airis/admin_billing_user_wallet.ts src/lib/utils/airis/admin_billing_user_wallet.test.ts"`
  - Risks: Medium (financial adjustments); mitigated with admin-only access, ledger idempotency, and audit logs.

- [x] **[BUG][AUTH][UI]** Fix `/auth` social providers row (Telegram/VKID/OK/Mail)
  - Spec: `meta/memory_bank/specs/work_items/2026-02-09__bugfix__auth-social-providers-ui.md`
  - Owner: Codex
  - Branch: `codex/bugfix/auth-social-providers-ui`
  - Done: 2026-02-09
  - Summary: Make Telegram one-click from icon row, expose OK/Mail icons, suppress VKID init error toast, and switch to non-white VK icon.
  - Tests: `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm --no-deps airis-frontend sh -lc "npm run test:frontend -- --run"`, `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm --no-deps -e NODE_OPTIONS=--max-old-space-size=4096 airis-frontend sh -lc "npm run build:vite"`
  - Risks: Low (UI-only; verify provider buttons in prod/mobile).

- [x] **[BUG][AUTH]** Fix provider icon aspect ratio on `/auth`
  - Spec: `meta/memory_bank/specs/work_items/2026-02-09__bugfix__auth-provider-icon-aspect-ratio.md`
  - Owner: Codex
  - Branch: `bugfix/auth-provider-icons-object-fit`
  - Done: 2026-02-09
  - Summary: Ensure Telegram/VK/GitHub icons render without stretching by using `object-contain`.
  - Tests: `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm --no-deps airis-frontend sh -lc "npm run test:frontend -- --run"`
  - Risks: Low (CSS-only).

- [x] **[UI][AUTH]** Use official provider icons on `/auth`
  - Spec: `meta/memory_bank/specs/work_items/2026-02-09__feature__auth-official-provider-icons.md`
  - Owner: Codex
  - Branch: `codex/feature/auth-provider-official-icons`
  - Done: 2026-02-09
  - Summary: Replace placeholder TG/VK icons with official brand assets (Telegram/VK/GitHub) stored locally.
  - Tests: `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm --no-deps airis-frontend sh -lc "npm run test:frontend -- --run"`, `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm --no-deps -e NODE_OPTIONS=--max-old-space-size=4096 airis-frontend sh -lc "npm run build:vite"`
  - Risks: Low (UI-only; verify assets load + icons align on mobile).

- [x] **[BUG][AUTH]** Fix Telegram widget render + simplify auth provider UI
  - Spec: `meta/memory_bank/specs/work_items/2026-02-08__bugfix__telegram-widget-render-auth-ui-simplify.md`
  - Owner: Codex
  - Branch: `bugfix/auth-telegram-widget-ui`
  - Done: 2026-02-08
  - Summary: Fix Telegram widget callback naming (prevents JS syntax error) and simplify `/auth` providers layout (primary button + icon row + expand panels).
  - Tests: `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm --no-deps airis-frontend sh -lc "npm run test:frontend -- --run"`, `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm --no-deps -e NODE_OPTIONS=--max-old-space-size=4096 airis-frontend sh -lc "npm run build:vite"`
  - Risks: Low (auth choice UX tweaks; smoke test Telegram + VK ID expand in prod).

- [x] **[BUG][DEV][DOCKER]** Fix frontend Vite build OOM in Docker builds
  - Spec: `meta/memory_bank/specs/work_items/2026-02-08__bugfix__docker-vite-build-oom.md`
  - Owner: Codex
  - Branch: `codex/bugfix/docker-vite-build-oom`
  - Done: 2026-02-08
  - Summary: Raise Node heap limit for the frontend Docker build stage and disable Vite sourcemaps by default (overrideable) to avoid `vite build` OOM.
  - Tests: `docker build --target build ...`
  - Risks: Low (build-time only; sourcemap output changes in Docker images).

- [x] **[DEPLOY-02]** Deploy script build options + safe tagging
  - Spec: `meta/memory_bank/specs/work_items/2026-02-08__feature__deploy-prod-script-build-options.md`
  - Owner: Codex
  - Branch: `codex/feature/deploy-prod-script-options`
  - Done: 2026-02-08
  - Summary: Add interactive dialog + build options and safe tagging so prod always runs the intended image.
  - Tests: `bash -n scripts/deploy_prod.sh`, `scripts/deploy_prod.sh --dry-run --non-interactive --no-cache --pull --force-recreate`
  - Risks: Low (deploy tooling only)

- [x] **[BUG][AUTH]** Restore Telegram + password reset UI
  - Spec: `meta/memory_bank/specs/work_items/2026-02-08__bugfix__auth-login-providers-password-reset-ui.md`
  - Owner: Codex
  - Branch: `bugfix/auth-login-providers-password-reset`
  - Done: 2026-02-08
  - Summary: Show Telegram + VKID OK/Mail alternatives on `/auth`, add password reset/verify pages, and polish UX (close button + RU copy).
  - Tests: `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm --no-deps airis-frontend sh -lc "npm run test:frontend -- --run"`, `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm --no-deps -e NODE_OPTIONS=--max-old-space-size=4096 airis-frontend sh -lc "npm run build:vite"`
  - Risks: Low (auth UX changes; verify provider buttons + email flow in prod).

- [x] **[BUG]** Guard chat middleware against `null` model capabilities
  - Spec: `meta/memory_bank/specs/work_items/2026-02-07__bugfix__model-info-null-capabilities-guards.md`
  - Owner: Codex
  - Branch: `bugfix/chat-direct-ack-billing-block`
  - Done: 2026-02-07
  - Summary: Prevent `NoneType.get` in background chat task when model `info/meta/capabilities` contains JSON nulls in prod DB.
  - Tests: `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm airis bash -lc "pytest -q open_webui/test/util/test_safe_get.py"`
  - Risks: Low (read-path only; defaults preserve existing behavior).

- [x] **[REFACTOR][UPSTREAM]** Minimize upstream conflict surface (auths/main bootstrap hooks)
  - Spec: `meta/memory_bank/specs/work_items/2026-02-07__refactor__minimize-upstream-conflicts-auth-bootstrap.md`
  - Owner: Codex
  - Branch: `codex/refactor/minimize-upstream-conflicts-auth-bootstrap`
  - Done: 2026-02-07
  - Summary: Extract Airis auth endpoints + app bootstrap into fork-owned modules; keep upstream files as thin hooks to reduce merge conflicts.
  - Tests: `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm -e DATABASE_URL= airis bash -lc "pytest -q open_webui/test/apps/webui/routers/test_auths.py open_webui/test/util/test_telegram_auth.py open_webui/test/apps/webui/routers/test_legal.py"`
  - Risks: Medium (auth routes + config payload)

- [x] **[REFACTOR]** Reduce upstream sync noise (prune qoder wiki + thin hook for billing bootstrap)
  - Spec: `meta/memory_bank/specs/work_items/2026-02-07__refactor__reduce-upstream-sync-noise.md`
  - Owner: Codex
  - Branch: `codex/prune-qoder`
  - Done: 2026-02-07
  - Summary: Prune generated `.qoder` artifacts; extract billing bootstrap into an Airis helper; add `.gitignore` entries to prevent re-adding generated artifacts.
  - Tests: `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm airis bash -lc "pytest -q open_webui/test/util/test_safe_get.py open_webui/test/util/test_task_error_payload.py open_webui/test/util/test_chat_direct_ack.py"`
  - Risks: Low (repo hygiene + startup refactor; no intended runtime behavior changes)

- [x] **[DEV][DOCKER]** Speed up Docker builds by fixing cache busting + avoiding cache-destructive pruning
  - Spec: `meta/memory_bank/specs/work_items/2026-02-07__refactor__docker-build-cache-speed.md`
  - Owner: Codex
  - Branch: `codex/refactor/docker-build-cache`
  - Done: 2026-02-07
  - Summary: Reduce unnecessary rebuilds/downloads by narrowing frontend build COPY inputs, splitting Pyodide fetch, and preserving Docker caches in helper scripts.
  - Tests: `docker build --target build ...` (cache checks: repeat build is cached; changing `BUILD_HASH` keeps `npm ci` + `pyodide:fetch` cached)
  - Risks: Low (build-time only; no runtime logic changes)

- [x] **[BUG]** Chat: direct ack crash + wallet billing blocked modal in task/websocket mode
  - Spec: `meta/memory_bank/specs/work_items/2026-02-06__bugfix__chat-direct-ack-billing-block-modal.md`
  - Owner: Codex
  - Done: 2026-02-06
  - Summary: Harden direct Socket.IO ack contract to avoid `NoneType.get` crashes; show BillingBlockedModal for billing blocks delivered via websocket errors.
  - Tests: `pytest (targeted)` + `vitest (targeted)`
  - Risks: Medium (touches chat UX + error propagation); minimized via additive Airis helpers and thin hooks.

- [x] **[UI][BILLING]** Wallet (/billing/balance) rebuild: clarity-first layout + copy
  - Spec: `meta/memory_bank/specs/work_items/2026-02-06__feature__billing-balance-page-rebuild.md`
  - Owner: Codex
  - Branch: `codex/feature/billing-balance-page-rebuild`
  - Done: 2026-02-06
  - Summary: Make wallet vs free limits explicit, remove misleading low-balance messaging, and reduce desktop scrolling. Follow-up: stabilize top-up return check + E2E selectors.
  - Tests: `npm run docker:test:frontend -- --run src/routes/\\(app\\)/billing/balance/billing-balance.test.ts`, `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml -f .codex/docker-compose.codex.yaml up -d --build airis-e2e`, `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml -f .codex/docker-compose.codex.yaml run --rm --no-deps e2e "npm ci && npm run test:e2e -- e2e/billing_wallet.spec.ts e2e/billing_wallet_recovery.spec.ts e2e/billing_lead_magnet.spec.ts"`
  - Risks: Low-Medium (copy/layout touches; ensure no regressions in top-up flow)

- [x] **[REFACTOR][DOCS][SDD]** Consolidate Airis docs + plans + specs under `meta/`
  - Spec: `meta/memory_bank/specs/work_items/2026-02-06__refactor__airis-docs-sdd-consolidation.md`
  - Owner: Codex
  - Done: 2026-02-06
  - Summary: Move Memory Bank, SDD specs, Airis docs, and process scripts into `meta/`; add SDD wrapper + guardrails; fix path references.
  - Tests: `python3 meta/tools/check_markdown_links.py`, `meta/tools/sdd find-specs --json`, `meta/tools/sdd list-specs --json`, `meta/tools/sdd schema --json`
  - Risks: Medium (large mechanical move; mitigated by wrapper + link checking + grep).

- [x] **[DOCS]** AGENTS: require fresh library docs before new module/component work
  - Spec: `meta/memory_bank/specs/work_items/2026-02-06__docs__agents-md-fresh-docs-rule.md`
  - Owner: Codex
  - Done: 2026-02-06
  - Summary: Add an explicit "docs freshness" rule so new work is based on current official online docs and release notes for the repo's dependency versions.
  - Tests: N/A (docs-only)
  - Risks: N/A

- [x] **[REVIEW]** Code review fixes (auth/telegram): legal gating + redirect hardening
  - Spec: `meta/memory_bank/specs/work_items/2026-02-06__bugfix__code-review-fixes-recent-commits.md`
  - Owner: Codex
  - Done: 2026-02-06
  - Summary: Fix issues found in latest commits: enforce Terms/Privacy acceptance for Telegram signup and sanitize `redirect` to prevent open redirects.
  - Tests: `pytest (targeted)` + `vitest (targeted)` + `ruff (touched files)`
  - Risks: Medium (touches auth + billing UX; security-sensitive surfaces).

- [x] **[AUTH]** Telegram Login Widget auth + account linking
  - Spec: `meta/memory_bank/specs/work_items/2026-02-05__feature__telegram-auth-login-widget.md`
  - Owner: Codex
  - Done: 2026-02-05
  - Summary: Add Telegram Login Widget signin/signup plus account link/unlink, with HMAC verification and operator docs.
  - Tests: `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm airis bash -lc "pytest -q open_webui/test/util/test_telegram_auth.py"`, `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm --no-deps airis-frontend sh -lc "npm run test:frontend -- --run"`
  - Risks: Medium (new auth surface; mitigated by HMAC + TTL/replay checks and unit tests).

- [x] **[BUG]** Landing pricing: show rate cards for provider-only models
  - Spec: `meta/memory_bank/specs/work_items/2026-02-05__bugfix__public-pricing-rate-cards-provider-models.md`
  - Owner: Codex
  - Done: 2026-02-05
  - Summary: Public `/billing/public/rate-cards` merges provider base models with workspace overrides so `/pricing` shows prices.
  - Tests: `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm airis bash -lc "pytest -q open_webui/test/apps/webui/routers/test_billing_public_pricing.py"`
  - Risks: Low (provider model fetch adds some work; failures degrade gracefully).

- [x] **[BUG]** Landing (/welcome) pricing: show model prices (rate-cards)
  - Spec: `meta/memory_bank/specs/work_items/2026-02-05__bugfix__welcome-pricing-rate-cards.md`
  - Owner: Codex
  - Done: 2026-02-05
  - Summary: Add public rate-cards table to the landing pricing section so model prices are visible without leaving `/welcome`.
  - Tests: `npm run test:frontend -- --run`, `npx playwright test e2e/welcome_hero.spec.ts --list`
  - Risks: Low (read-only public fetch; graceful empty/error states).

- [x] **[BILLING][TEST]** Scenario-based billing E2E tests (wallet PAYG + topup + lead magnet)
  - Spec: `meta/memory_bank/specs/work_items/2026-02-05__feature__billing-scenarios-e2e-tests.md`
  - Owner: Codex
  - Done: 2026-02-05
  - Summary: Add deterministic integration tests covering holds/charges/releases, insufficient funds, lead magnet, top-up recovery, and streaming usage.
  - Tests: `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run -T --rm -e DATABASE_URL= airis bash -lc "pytest -q open_webui/test/apps/webui/routers/test_openai_chat_billing.py open_webui/test/apps/webui/routers/test_openai_chat_billing_lead_magnet.py open_webui/test/apps/webui/routers/test_openai_chat_billing_streaming.py"`, `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml -f .codex/docker-compose.codex.yaml up -d airis-e2e`, `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml -f .codex/docker-compose.codex.yaml run --rm --no-deps e2e "npm run test:e2e -- e2e/billing_wallet_recovery.spec.ts"`
  - Risks: Medium (mocks for OpenAI router; guard against brittle coupling to OpenAI router internals)

- [x] **[DOCS]** Documentation + Memory Bank consistency cleanup
  - Spec: `meta/memory_bank/specs/work_items/2026-02-05__docs__docs-memory-bank-consistency-cleanup.md`
  - Owner: Codex
  - Done: 2026-02-05
  - Summary: Align rules/examples (no `Any` in Python snippets), consolidate task updates, standardize compose command snippets, and add sharded Airis docs + solutions log.
  - Tests: N/A (docs-only)
  - Risks: N/A

- [x] **[DOCS][PRICING]** Review ТЗ страницы тарифов (JTBD + гэпы)
  - Spec: `meta/memory_bank/specs/work_items/2026-02-05__docs__pricing-page-tariffs-tz-review.md`
  - Owner: Codex
  - Done: 2026-02-05
  - Summary: Map teammate “Тарифы” draft to current `/pricing`, identify gaps (tokens/moderation/video) and suggest structure/copy improvements.
  - Tests: N/A (docs-only)
  - Risks: Copy must not promise moderation/enforcement without implementation + legal terms.

- [x] **[DOCS][BILLING]** Wallet (/billing/balance) UX audit + improvement backlog
  - Spec: `meta/memory_bank/specs/work_items/2026-02-05__docs__billing-balance-ux-audit.md`
  - Owner: Codex
  - Done: 2026-02-05
  - Summary: Enumerate wallet entry/usage/exit scenarios and propose prioritized UX improvements for `/billing/balance`.
  - Tests: N/A (docs-only)
  - Risks: N/A

- [x] **[DEV]** SDD toolkit: first-time project setup
  - Spec: `meta/memory_bank/specs/work_items/2026-02-05__docs__sdd-toolkit-setup.md`
  - Owner: Codex
  - Done: 2026-02-05
  - Summary: Configure `.claude/` SDD permissions + defaults (git integration is read-only; no auto-commit/branch by default).
  - Tests: `sdd skills-dev setup-permissions check . --json`, `sdd skills-dev start-helper session-summary . --json`
  - Risks: N/A (local dev tooling config only)

- [x] **[LEGAL]** Publish оферта + acceptance tracking
  - Spec: `meta/memory_bank/specs/work_items/2026-02-05__feature__legal-offer-docs-acceptance.md`
  - Owner: Codex
  - Done: 2026-02-05
  - Summary: Canonical `/terms` оферта + `/documents/*` legal pack; versioned acceptance logging and UI gate.
  - Tests: `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm -T airis bash -lc "pytest -q open_webui/test/apps/webui/routers/test_legal.py open_webui/test/apps/webui/routers/test_auths.py"`, `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm --no-deps -T airis-frontend sh -lc "npm run test:frontend -- --run"`
  - Risks: Legal wording must be reviewed by counsel; acceptance gating could affect onboarding if misconfigured.

- [x] **[AUTH]** Yandex OAuth login (hooks + userinfo normalization)
  - Spec: `meta/memory_bank/specs/work_items/2026-02-05__feature__yandex-oauth-login.md`
  - Owner: Codex
  - Done: 2026-02-05
  - Summary: Implement `/api/v1/oauth/yandex/*` thin hooks + normalize Yandex userinfo (email/name/picture) for shared OAuth flow.
  - Tests: `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run -T --rm -e DATABASE_URL= -e WEBUI_SECRET_KEY=secret-key airis bash -lc "pytest -q open_webui/test/apps/webui/routers/test_oauth_yandex.py open_webui/test/apps/webui/utils/test_oauth_yandex_normalization.py"`
  - Risks: Manual smoke test is still required after env+deploy; redirect URI mismatch can block login.

- [x] **[UI]** Admin billing models: audit-first pricing
  - Spec: `meta/memory_bank/specs/work_items/2026-02-04__feature__admin-models-pricing-audit-first.md`
  - Owner: Codex
  - Done: 2026-02-04
  - Summary: Default focus is Text with sortable Input/Output columns; missing prices always sort last; focus switch added for Images/Audio/All; “All” keeps compact summary.
  - Tests: `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm --no-deps airis-frontend sh -lc "npm run test:frontend -- --run src/lib/utils/airis/model_pricing_audit.test.ts src/lib/utils/airis/model_pricing_completeness.test.ts src/lib/utils/airis/rate_cards.test.ts src/lib/utils/airis/admin_billing_models_page_compile.test.ts"`
  - Risks: N/A

- [x] **[BUG]** Rate card XLSX import: provider-only models + i18n placeholders
  - Spec: `meta/memory_bank/specs/work_items/2026-02-03__bugfix__rate-card-xlsx-import-provider-models-i18n.md`
  - Owner: Codex
  - Done: 2026-02-03
  - Summary: Import preview/apply now recognizes provider base models; apply auto-creates missing base model records; i18n placeholders interpolate and Step 2 summary duplication removed.
  - Tests: `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm airis bash -lc "pytest -q open_webui/test/apps/webui/routers/test_admin_billing_rate_card_xlsx.py"`, `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm --no-deps airis-frontend sh -lc "npm run test:frontend -- --run"`

- [x] **[BUG]** Rate card page shows no models for provider-only setup
  - Spec: `meta/memory_bank/specs/work_items/2026-02-03__bugfix__rate-card-no-models.md`
  - Owner: Codex
  - Done: 2026-02-03
  - Summary: Merge provider base models with workspace overrides; auto-create missing base model records on save.
  - Tests: `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run -T --rm --no-deps airis-frontend sh -lc "npm run test:frontend -- --run"`
  - Risks: Creating base model DB entries on explicit admin save may affect access-control enforced environments (mitigated: only on explicit admin save).

- [x] **[BUG]** YooKassa webhook: docs-aligned source verification (IP allowlist)
  - Spec: `meta/memory_bank/specs/work_items/2026-02-03__bugfix__yookassa-webhook-source-verification.md`
  - Owner: Codex
  - Done: 2026-02-03
  - Summary: Add optional IP allowlist verification (per YooKassa incoming notifications docs) and clarify signature verification semantics; keep provider API verification as the main gate.
  - Tests: `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run -T --rm -e DATABASE_URL= -e WEBUI_SECRET_KEY=secret-key airis bash -lc "pytest -q"`
  - Risks: N/A

- [x] **[DEV]** Standardize Codex docs/actions for Docker Compose + remove non-Codex assistant tooling
  - Updated `AGENTS.md` + Memory Bank guides/workflows/specs to use Docker Compose-first test/lint commands.
  - Removed legacy non-Codex assistant config files/folders from the repo.

  - **Owner**: Codex
  - **Done**: 2026-02-02

- [x] **[BILLING][AUDIT]** Проверка корректности списаний (wallet + subscriptions)
  - Закрыта утечка денег: при недооценке токенов списание ограничивалось hold → часть стоимости не списывалась.
  - Усилен preflight: более консервативная оценка токенов (tiktoken + fallback), дефолтный cap для max output tokens.
  - Исправлено применение квот подписки: `plan.quotas` теперь читается по ключу `metric.value`, usage привязан к периоду подписки.
  - Усилена обработка вебхуков YooKassa: верификация по API провайдера + идемпотентность для subscription (без повторного продления).
  - YooKassa: добавлен timeout на HTTP-запросы; парсер вебхуков стал строже (валидирует `event`); опциональная защита вебхука через `YOOKASSA_WEBHOOK_TOKEN` и `?token=...` (не ломает `YOOKASSA_WEBHOOK_SECRET`).
  - Подписки: renewal теперь продлевает от `now`, если подписка просрочена (чтобы пользователь не терял оплаченные дни).
  - Тесты (docker): `pytest -q` — 145 passed.
  - **Owner**: Codex
  - **Done**: 2026-02-02

- [x] **[QA]** Add billing UX tests (unit + e2e)
  - Unit: UnifiedTimeline URL filter sync
  - Unit: Wallet advanced settings auto-expand logic
  - E2E: Wallet hero + advanced collapse + history navigation smoke
  - Note: vitest config now includes SvelteKit plugin + browser conditions for client mounts
  - **Owner**: Codex
  - **Done**: 2026-02-02

- [x] **[DEV]** Add assistant commands + instructions
  - Added project shortcuts and assistant tooling documentation (Codex-first, Docker Compose).
  - **Owner**: Codex
  - **Done**: 2026-02-02

- [x] **[DEV]** Fix Codex worktree Local Environment setup
  - Make setup robust when `$wt` is empty; support Docker-first workflow (no local deps) and provide docker-based Actions. (The earlier failure was from creating venv on system Python 3.9, causing `uvicorn==0.40.0` install to fail.)
  - **Owner**: Codex
  - **Done**: 2026-02-02

- [x] **[UI]** Simplify billing pages UX (Wallet/History/Plans)
  - Hero-first wallet layout with low-balance state, collapsed advanced settings, history URL filters, analytics + i18n/a11y updates
  - Spec: `meta/memory_bank/specs/billing_pages_ux_simplification.md`
  - Note: `npm run check` fails due to pre-existing svelte-check/TypeScript errors (katex-extension, utils/index, admin/Settings/Connections)
  - **Owner**: Codex
  - **Done**: 2026-02-02

- [x] **[DEV]** Align assistant workflow compliance
  - Consolidated workflow compliance guardrails and task-update rules in Memory Bank + `AGENTS.md`.
  - **Owner**: Codex
  - **Done**: 2026-02-02

- [x] **[DEV]** Enforce detailed commit messages with template + hook
  - Added commit message template, commit-msg hook, and setup script
  - **Owner**: Codex
  - **Done**: 2026-02-02

- [x] **[DEV]** Add workflow compliance guardrails for Codex
  - Added workflow compliance gate in AGENTS and new `workflow-compliance` skill
  - **Owner**: Codex
  - **Done**: 2026-02-02

- [x] **[DOCS]** Align task update workflow to avoid branch conflicts
  - Updated AGENTS + Memory Bank workflows/specs to use branch_updates + task_updates guide
  - **Owner**: Codex
  - **Done**: 2026-02-02

- [x] **[BILLING]** Update rate card prices from competitor analysis
  - Built import-ready XLSX with text token_in/out prices from Rec IN/OUT (RUB/1K)
  - Output: `meta/memory_bank/images/rate-cards-all_units_template (2)-filled.xlsx`
  - **Owner**: Codex
  - **Done**: 2026-02-02

- [x] **[BUG]** Fix zero-priced rate cards (import + seed)
  - Updated `meta/memory_bank/images/rate-cards-all_units_template (2)-filled.xlsx` to remove active zero prices (fill missing token/image/audio rates; disable irrelevant modalities).
  - Changed `backend/open_webui/utils/billing_seed.py` to seed default rate cards as inactive (prevents free usage by default).
  - Added regression test: `backend/open_webui/test/apps/webui/utils/test_billing_seed.py`.
  - **Owner**: Codex
  - **Done**: 2026-02-02

- [x] **[UI]** Improve rate card import preview UX
  - Added step-by-step preview/apply layout with prominent preview CTA and counter cards
  - **Owner**: Codex
  - **Done**: 2026-02-02

- [x] **[DEV]** Add interactive dev stack helper
  - New script: `scripts/dev_stack.sh` to run dev compose with HMR/reload and common actions
  - **Owner**: Codex
  - **Done**: 2026-02-02

- [x] **[REFAC]** Minimize upstream diffs for chat billing/prefill
  - Moved welcome preset prefill + OpenAI billing metadata into `src/lib/utils/airis/*`
  - Kept upstream files to thin hooks: `Chat.svelte` (+prefill + include_usage policy), `openai/index.ts` (+body enhancer)
  - Added Vitest coverage for airis helpers; respect explicit `capabilities.usage` flag
  - **Owner**: Codex
  - **Done**: 2026-02-02

- [x] **[BUG]** Fix duplicate dictation button in chat input
  - Removed duplicate `Dictate` render path so only one mic button shows next to Voice mode
  - **Owner**: Codex
  - **Done**: 2026-02-02

- [x] **[BUG][AUTH]** GitHub OAuth не отображается в UI при запуске через `docker-compose.yaml`
  - **Root cause**: переменные `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` не прокидывались в контейнер, поэтому `/api/config` не возвращал `oauth.providers.github`
  - **Fix**: добавлены GitHub OAuth env vars в `docker-compose.yaml`, обновлены `.env.example` и `meta/docs/reference/b2c_implementation.md`
  - **Owner**: Codex
  - **Done**: 2026-02-02

- [x] **[DOCS][ENV]** Привести `.env.example` и `docker-compose.yaml` к одному набору переменных
  - **Problem**: `.env.example` содержал переменные (OpenAI/CORS/SMTP/Scopes), которые не попадали в контейнер через `docker-compose.yaml`
  - **Fix**: добавлен pass-through переменных в `docker-compose.yaml`, расширен `.env.example`, добавлены `scripts/env_diff.sh` и `scripts/validate_env_example.sh` для безопасного сравнения/валидации без вывода секретов
  - **Owner**: Codex
  - **Done**: 2026-02-02

- [x] **[TOOLS][ENV]** Скрипт для безопасной синхронизации `.env` по актуальному `.env.example`
  - **Goal**: обновлять `.env` после pull/апдейтов без потери текущих значений и без утечек секретов
  - **Fix**: добавлен `scripts/sync_env.py` (создаёт `.env.bak.<timestamp>` и печатает только названия ключей), документация в `meta/docs/reference/b2c_implementation.md`
  - **Owner**: Codex
  - **Done**: 2026-02-02

- [x] **[QA]** Fix e2e selectors after billing timeline + welcome hero updates
  - Lead magnet checks scoped to card; history test mocks usage events; preset selectors stabilized
  - **Owner**: Codex
  - **Done**: 2026-02-01

- [x] **[BUG]** Fix wallet timeline + lead magnet UI regressions
  - Lead magnet fetch no longer blocks wallet load; charge entries handled correctly
  - i18n placeholders restored for wallet inputs; models list empty state corrected
  - **Owner**: Codex
  - **Done**: 2026-02-01

- [x] **[AUTH-02]** Add GitHub OAuth env config
  - Added GitHub OAuth variables to local `.env`.
  - **Owner**: Codex
  - **Done**: 2026-02-01
- [x] **[BUG]** Перевести отсутствующие строки на страницах биллинга Airis_b2c
  - RU переводы для admin/user billing + model pricing
  - Добавлены i18n-плейсхолдеры в форме плана, локализация \"Unknown\", валюты, email/телефон и числовые плейсхолдеры
- [x] **[MAINT]** Restore backend static assets

  - Reverted accidental removal of static icons, manifest, loader, and user assets
  - **Owner**: Codex
  - **Done**: 2026-02-01

- [x] **[UI-28]** Implement billing wallet UX redesign (wallet-first)

  - Unified timeline (ledger + usage) with filters and clear labels
  - Merged wallet + settings; lead-magnet model list; auto-topup UX polish
  - Spec: `meta/memory_bank/specs/billing_wallet_ux_redesign.md`
  - **Owner**: Codex
  - **Done**: 2026-02-01

- [x] **[SPEC]** Billing wallet UX redesign

  - Single wallet flow with unified timeline + settings merge (spec only)
  - Spec: `meta/memory_bank/specs/billing_wallet_ux_redesign.md`
  - **Owner**: Codex
  - **Done**: 2026-02-01

- [x] **[DEV-01]** Add Docker dev hot-reload compose

  - Backend: run `start.sh --reload` (avoid `backend/dev.sh` rewriting `DATABASE_URL` inside Docker)
  - Frontend: install deps when node_modules volume is empty (check `node_modules/.bin/vite`; uses `npm ci --legacy-peer-deps`)
  - Added polling env flags for Docker Desktop FS events (`WATCHFILES_FORCE_POLLING`, `CHOKIDAR_USEPOLLING`)
  - Goal: avoid rebuilding the image on every code change
  - **Owner**: Codex
  - **Done**: 2026-02-02

- [x] **[UI-27]** Convert admin model pricing list to responsive table

  - Desktop table with sortable headers + mobile card layout
  - Modalities shown as icon-only pills with tooltips
  - Added i18n strings and tests for modality ordering

- [x] **[BUG]** Fix rate card model save validation

  - Prevent save from aborting on valid effective-to or cost updates
  - Ensure form validation blocks only when input is invalid

- [x] **[BILLING-13][FEATURE]** Redesign rate card create UI for multi-model + multi-modality pricing

  - Added model picker with search + multi-select
  - Added modality cards with unit checkboxes and per-unit pricing
  - Added entry count preview in create form

- [x] **[BILLING-12][FEATURE]** Improve admin rate card table grouping

  - Grouped rows by model with expand/collapse
  - Added model-level selection and delete action
  - Preserved entry-level edit/delete + toggles

- [x] **[BILLING-11]** Add admin rate card deletion (single + bulk)

  - API: delete single entry + bulk delete by model/entry
  - Admin UI: selection + confirmation to avoid accidental deletes
  - Tests for delete endpoints

- [x] **[UI-24]** Перепроверить шрифты и типографику /pricing

  - Уточнены размеры микрокопии и межстрочные интервалы в hero/CTA
  - Добавлены табличные цифры для цен и сумм пополнения
  - Усилен акцент на суммах пополнения: лейбл 12px, чипы 15px на mobile

- [x] **[UI-25]** Fix estimator preset multiplier mismatch

  - Добавлен вариант 1.2x в dropdown, чтобы пресеты совпадали с выбором

- [x] **[UI-23]** Пересобрать /pricing по новому ТЗ + динамический Rate Card

  - Новый порядок секций, обновлённые тексты и CTA-логика
  - Rate Card из бэка (3–50 моделей) + updatedAt на UI
  - Конфиг для сумм пополнения, популярных/рекомендованных моделей
  - Фоллбеки и события аналитики по ТЗ

- [x] **[BUG]** Polish /welcome layout for examples + how callout

  - Prevent study badge from wrapping in examples cards
  - Stack the how-callout CTA under text for cleaner line breaks

- [x] **[BUG]** Fix /welcome landing follow-up issues after review

  - Hide audio examples/features when audio quotas are zero
  - Add tab a11y wiring (aria-controls/tabpanel) + reuse shared navigation helpers
  - Add Vitest coverage for welcome navigation helpers
  - Tests: `npm run test:frontend -- --run`

- [x] **[UI-22]** Обновить блоки /welcome после hero по новому ТЗ

  - Добавлены примеры с табами и пресетами + мобильный \"Показать ещё\"
  - Переписаны секции how/features/usecases/pricing/faq + финальный CTA
  - Добавлены якоря, единые формулировки оплаты и sticky CTA на mobile

- [x] **[BUG]** Stabilize welcome hero CTA + preset prefill after auth

  - Prevent decorative hero layers from intercepting CTA clicks
  - Ensure preset text applies after input mounts during auth redirect
  - Tests: `pytest`, `npm run test:frontend`, `npm run test:e2e`

- [x] **[TOOLS-01]** Create general code review skill

  - Added reusable code review skill with checklist references and templates

- [x] **[ASSETS]** Sync static/static logo assets with new favicon

  - Regenerated favicon/manifest/splash PNGs and ICOs from the new SVG

- [x] **[MAINT]** Clean up pytest warnings (SQLAlchemy/Alembic/Pydantic/deps)

  - Updated deprecated APIs and added targeted pytest warning filters

- [x] **[BUG]** Merge Alembic heads to unblock migrations in tests

  - Added merge migration for ab12cd34ef56 + c9b7a1d4e2f3

- [x] **[BUG]** Replace favicon PNG assets with SVG-converted logo

  - Regenerated favicon PNGs from SVG and aligned model defaults to `/static/favicon.png`

- [x] **[UI-11]** Replace app + landing logo with SVG

  - Swapped brand mark to SVG asset and updated app + landing logo usages

- [x] **[BILLING-10]** Simplify pricing for all modalities (remove factors)

  - Removed platform factor / fixed fee / min charge / rounding rules from rate cards
  - Pricing now uses raw per-unit cost (text uses per 1k tokens)
  - Added migration + updated admin UI and tests

- [x] **[BILLING-09]** Simplify text token pricing (per-1k) + paired input/output entry

  - Store token price as kopeks per 1k tokens and use input+output sum
  - Admin UI captures both token_in and token_out together to avoid partial rate cards

- [x] **[UI-20]** Clarify unit labels and raw cost meaning

  - Unit options now include “price per ...” hints; raw cost label clarified

- [x] **[UI-19]** Show unit as fixed value and add raw cost hints

  - Unit shows as fixed value for single-unit modalities; raw cost now shows per-unit hint

- [x] **[UI-18]** Add unit hints by modality in rate card form

  - Unit dropdown now explains tts/stt/image/text units

- [x] **[UI-17]** Adjust rate card unit by modality

  - Unit now auto-limits to valid options per modality (text/image/tts/stt)

- [x] **[UI-16]** Replace modality input with select

  - Modality field now uses a dropdown with text/image/tts/stt

- [x] **[UI-15]** Remove unused rate card fields from form

  - Hid informational fields (model tier, provider, version, rounding rules, default flag)
  - Kept only pricing + effective period inputs

- [x] **[UI-13]** Rename top-up wording to Russian

  - Replaced top-up labels in wallet/history/chat UI with Russian equivalents

- [x] **[UI-12]** Show fixed top-up amounts on /pricing

  - Added fixed top-up amounts in PAYG explainer block (1 000 / 1 500 / 5 000 / 10 000 ₽)

- [x] **[UI-11]** Add fixed top-up amounts on wallet + landing

  - Updated wallet top-up packages to 1 000, 1 500, 5 000, 10 000 ₽
  - Added fixed top-up amounts callout on the /welcome landing

- [x] **[DEPLOY-01]** Add Docker Hub deploy script (dev -> prod)

  - Added docker-compose.prod.yml to override image on prod
  - Added scripts/deploy_prod.sh for build/push/pull/up via SSH
  - Added .env.deploy to store deploy variables (ignored by git)
  - Added docs/DEPLOY_PROD.md with production deploy steps
  - Added optional prod git pull and post-deploy status output

- [x] **[I18N-01]** Add lead magnet UI strings (en-US, ru-RU)

  - Added translations for lead magnet labels, quotas, and admin config messages

- [x] **[DOCS-11]** Sync Memory Bank status with current implementation

  - Updated landing conversion plan gaps + phase status
  - Updated PAYG lead magnet policy + implementation plan progress

- [x] **[DOCS-09]** Update landing plan + block-by-block wording

  - Aligned plan with PAYG-only messaging, dynamic lead magnet quotas, and 2026 design direction
  - Added copy per block for /welcome, /features, /pricing, /about, /contact, /privacy, /terms

- [x] **[DOCS-10]** Create 2026 public pages plan (per-page wording + imagery)

  - Added `meta/memory_bank/specs/public_pages_2026_plan.md` with step-by-step blocks and copy
  - Included imagery guidance and execution order

- [x] **[UI-04]** Apply 2026 /welcome copy + dynamic free quotas

  - Updated hero copy and benefit chips per 2026 plan
  - Added use-case block and PAYG/free-start wording updates
  - Wired lead-magnet quotas from public settings into /welcome

- [x] **[UI-05]** Strong 2026 redesign pass for /welcome

  - Rebuilt hero layout with deeper visual hierarchy and layered light fields
  - Wrapped sections into card-like “bands” for scan-friendly structure

- [x] **[UI-06]** Strong 2026 redesign pass for /features

  - Rebuilt hero with stacked product collage and clearer CTA emphasis
  - Simplified blocks into card bands: models, capabilities, use-cases, reasons, final CTA

- [x] **[UI-07]** Strong 2026 redesign pass for /pricing

  - Rebuilt hero and PAYG explanation with 2026 visual bands
  - Added dynamic lead-magnet quotas and example cost block

- [x] **[UI-08]** Strong 2026 redesign pass for /about

  - Rebuilt hero with product collage and concise mission/values blocks
  - Removed stats and kept CTA-focused layout

- [x] **[UI-09]** Strong 2026 redesign pass for /contact

  - Rebuilt hero and support cards with 2026 visual bands
  - Simplified support path and preserved minimal form UX

- [x] **[UI-10]** Strong 2026 redesign pass for /privacy and /terms

  - Added summary blocks and 2026 hero layout for legal pages
  - Updated payment language to PAYG and refreshed dates

- [x] **[BUG]** Fix public rate card accuracy

  - Filtered public rate cards by effective date window
  - Corrected token pricing scale (per 1k) and image unit lookup for examples

- [x] **[LANDING-01]** Close Phase 1 conversion updates on /welcome

  - Added problem/solution block, capability grid, segment use cases, pricing preview, and FAQ
  - Split large sections into `WelcomePhaseOneSections` to keep file size within standards

- [x] **[DOCS-08]** Document landing conversion plan from expert reviews

  - Added `meta/memory_bank/specs/landing_conversion_plan.md` with phased roadmap and open questions
  - Updated plan with lead-magnet behavior, PAYG pricing data needs, and owner inputs

- [x] **[UI-03]** Refresh public pages design for AIris brand alignment

  - Updated /welcome, /about, /features, /pricing, /contact, /terms, /privacy
  - Replaced emoji visuals with iconography and product imagery
  - Aligned typography, CTA styles, and neutral palette with in-app UI

- [x] **[BUG]** Fix container crash when SRC_LOG_LEVELS missing keys

  - Defaulted OAuth and OpenGauss log levels to INFO when SRC_LOG_LEVELS lacks MAIN/RAG

- [x] **[BUG]** Fix container crash on missing email-validator

  - Added `email-validator` dependency required by Pydantic `EmailStr`

- [x] **[BUG]** Restore container boot after upstream merge

  - Removed leftover conflict marker in images router and added Alembic merge migration

- [x] **[BUG]** Restore page scrolling after splash screen

  - Scoped `overflow-y: hidden` to the splash state and remove it after load

- [x] **[LEGAL-01]** Add requisites for YooKassa verification

  - Added IP requisites (ИНН/ОГРНИП) to public footer for visibility on all public pages

- [x] **[BUG]** Stabilize backend test fixtures for billing flows

  - Use scoped SQLAlchemy session in billing-related tests
  - Enable image generation flag in image billing tests
  - Avoid extra admin user inflation in users router tests

- [x] **[UX]** Simplify /welcome content density

  - Removed redundant blocks and entry flow section from /welcome
  - Kept concise hero, steps, capabilities, PAYG + free start, and FAQ
  - Replaced hero image with real product screenshot and added framed presentation

- [x] **[UX]** Add /welcome hero visual variants for review

  - Added Spotlight stage and Stacked tilt screenshot treatments in hero
  - Stacked variants are shown sequentially on the same page for selection

- [x] **[TEST]** Stabilize E2E selectors and frontend test discovery

  - Added stable data-testid hooks for chat/user menu and model selection.
  - Updated Playwright specs with fallbacks and fixed Vitest test include/exclude.

- [x] **[BUG]** Free plan cancellation blocks re-subscribe

  - Added free plan activation and resume flow in billing UI and API. (legacy, removed 2026-01-23)

- [x] **[BUG]** Billing dashboard shows infinite spinner and no content

  - Added timeout/error state for billing info load with retry action and safer currency formatting.

- [x] **[BUG]** Prevent duplicate email in Yandex OAuth when merge disabled

  - Added duplicate-email guard aligned with signup/add routes; merges when enabled and blocks when disabled.

- [x] **[BUG]** Billing wallet endpoints returned 404 when wallet disabled

  - Enabled wallet by default in `docker-compose.yaml`, `.env.example`, and `.env` (`ENABLE_BILLING_WALLET=true`).

- [x] **[BILLING-01]** Implement billing system with YooKassa integration

  - Created database models (Plan, Subscription, Usage, Transaction, AuditLog)
  - Implemented backend API (user billing + admin billing)
  - Built frontend UI (plans catalog, dashboard, admin panel)
  - Added quota enforcement middleware
  - Integrated payment webhooks

- [x] **[BILLING-02]** Add audit logging for admin actions

  - Created AuditLog model with action enums
  - Implemented logging in all admin endpoints
  - Added audit log viewer in admin panel

- [x] **[BILLING-05]** Implement B2C monetization (wallet + PAYG)

  - Wallet + rate card models, admin CRUD/sync, topup + webhook credit, hold/settle integration, guardrails + unit tests
  - Frontend wallet UI + pricing + admin model pricing + auto-topup
  - E2E: Playwright wallet tests + admin storage state; `npm run test:e2e` passes (chat tests skipped without models)

- [x] **[DOCS-02]** Set up Memory Bank documentation structure
  - Created comprehensive project documentation
  - Documented tech stack, coding standards, patterns
  - Added workflows for common development tasks

---

## In Progress

### High Priority

- [ ] **[UI][BILLING]** Wallet UX v2: return-to-chat + topup clarity
  - Spec: `meta/memory_bank/specs/work_items/2026-02-05__feature__billing-wallet-ux-v2.md`
  - Owner: Codex
  - Started: 2026-02-05
  - Summary: Improve `/billing/balance` UX and add first-class recovery from chat billing blocks with a safe return-to-chat deep link.
  - Tests: TBD
  - Risks: Medium (touches core chat error UX + billing flow)

- [x] **[AUTH-01]** Verify GitHub OAuth login visibility
  - Confirm backend GitHub OAuth support and prerequisites.
  - Identify conditions for showing the GitHub login button in the UI.
  - **Owner**: Codex
  - **Target**: 2026-02-01

- [x] **[SPEC]** Model management lifecycle + pricing visibility flow

  - Document business rules, states, and acceptance criteria
  - Map code touchpoints and estimate effort
  - **Owner**: Codex
  - **Target**: 2026-01-24

- [x] **[MODEL-01]** Align model visibility + pricing flow

  - Public pricing filters out inactive, access-controlled, and hidden models in `/billing/public/rate-cards`.
  - Modality disabled errors returned explicitly as `{"error": "modality_disabled"}` (covered by backend tests).
  - Model delete deactivates all related rate cards via `RateCards.deactivate_rate_cards_by_model_ids`.
  - **Owner**: Codex
  - **Done**: 2026-01-26

- [x] **[BILLING-15][REFACTOR]** Remove effective from/to from rate cards

  - `effective_from/effective_to` removed from `billing_pricing_rate_card`; `created_at` added for ordering and immutable history.
  - Postgres-safe backfill implemented (DDL separated from backfill to avoid Alembic batch buffering issues).
  - Admin model pricing list supports bulk delete for selected models again.
  - **Owner**: Codex
  - **Done**: 2026-01-26

- [x] **[UI-21]** Обновить hero + header /welcome по новому ТЗ
  - Новый hero с CTA, trust chips и быстрыми пресетами
  - Обновить header (mobile CTA + burger + трекинг событий)
  - Обновить hero визуал под сценарий текст + изображения
  - **Owner**: Codex
  - **Target**: 2026-01-21
- [x] **[UI-26]** Обновить /features по новому ТЗ (возможности)
  - Новый порядок секций, CTA-логика и тексты
  - Пресеты, табы, модели и FAQ по спецификации
  - Динамический список моделей из публичного Rate Card
  - **Owner**: Codex
  - **Target**: 2026-01-22
- [x] **[BILLING-14][FEATURE]** Single-flow rate card editor per model
  - Единый список моделей со статусом и действием Add/Edit
  - Модальные карточки модальностей с сохранением истории (is_active=false)
  - Добавлены утилиты для статусов моделей и индекса rate cards + тесты
  - **Owner**: Codex
  - **Target**: 2026-01-23
- [x] **[BILLING-07]** Define PAYG default + lead magnet access logic

  - Make PAYG the default billing mode without subscription
  - Admin-configurable lead magnet: monthly quotas (tokens, images, TTS, STT) + cycle length (X days)
  - Allowlist models flagged as “free/lead magnet” (only those use trial quotas)
  - Define precedence between lead-magnet limits and paid wallet usage
  - Spec saved: `meta/memory_bank/specs/payg_lead_magnet_policy.md`
  - **Owner**: TBD
  - **Target**: TBD

- [x] **[BILLING-08]** Implement PAYG default + lead magnet access

  - Implemented lead magnet config/state + billing integration (preflight/hold/settle) with fallback to PAYG wallet.
  - Lead magnet eligibility uses selected model ID consistently (handles provider `base_model_id`).
  - User/API/UI flows wired: `/billing/lead-magnet`, `/billing/usage-events`, billing dashboard/history sections.
  - Backend tests cover lead magnet evaluation/consume + billing lead magnet routes.
  - **Owner**: Codex
  - **Done**: 2026-01-26

- [x] **[BILLING-12]** Remove chat estimate UI and endpoint

  - `/billing/estimate` endpoint removed from backend routers; no UI usage in chat/billing routes.
  - Server-side preflight/hold remains to prevent overdraft.
  - Note: client types may still contain legacy `is_estimated/estimate_reason` fields; safe to clean up when convenient.
  - **Owner**: TBD
  - **Done**: 2026-01-26

- [ ] **[BILLING-03]** Test billing system end-to-end

  - Cover plan subscription flow end-to-end (UI -> payment -> webhook -> subscription state)
  - Cover payment processing and webhooks (YooKassa) in an E2E-like environment
  - Cover quota enforcement and billing error surfaces
  - Cover audit logging assertions for admin actions
  - Current state: backend pytest coverage exists for key billing flows; Playwright has wallet/lead-magnet specs but no webhook/subscription E2E coverage yet
  - **Owner**: TBD
  - **Target**: Week of 2025-12-16

- [x] **[BILLING-06]** Split context vs generation billing costs (DB columns + UI)

  - Added usage/ledger columns for input/output costs and rate card IDs
  - Extended estimate response and billing UI breakdowns
  - Updated billing integration tests (19 passed)
  - **Owner**: TBD
  - **Target**: 2025-12-22

- [ ] **[BILLING-04]** Add usage analytics dashboard

  - Show usage trends over time
  - Display quota utilization charts
  - Add cost projections
  - Current state: admin plan analytics page exists but uses demo data; needs real aggregation + queries
  - **Owner**: TBD
  - **Target**: 2025-12-20

- [x] **[UI-02]** Simplify billing UX (wallet-first for B2C)

  - Merge wallet balance, limits, and billing contacts into one screen
  - Reduce billing navigation to Wallet + History (+ Plans when enabled)
  - Simplify history view for non-technical users
  - **Owner**: Codex
  - **Target**: TBD

- [x] **[BUG]** Show user name in header menu for registration flow
  - Enable profile header in chat/channel user menu dropdown to display name
  - Fixes registration E2E expectation on user name visibility
  - **Owner**: Codex
  - **Target**: TBD

### Medium Priority

- [ ] **[UI][AUTH]** Auth page redesign (login screen)
  - Spec: `meta/memory_bank/specs/work_items/2026-02-07__feature__auth-login-redesign.md`
  - Owner: Codex
  - Branch: `codex/feature/auth-login-redesign`
  - Started: 2026-02-07
  - Summary: Redesign `/auth` as a modal-like OLED sheet with provider-first entry and a separate email panel (no SMS); follow up with manual smoke tests on all providers and layouts.
  - Tests: TBD
  - Risks: Low-Medium (touches auth UX; watch for layout regressions in all modes/providers).

- [ ] **[FEATURE-01]** Improve AI model switching UX

  - Add model comparison UI
  - Show model capabilities and pricing
  - Implement model recommendations
  - **Owner**: TBD
  - **Target**: Q1 2026

- [ ] **[FEATURE-02]** Enhance knowledge base with vector search
  - Optimize embedding generation
  - Improve search relevance
  - Add multi-document reasoning
  - **Owner**: TBD
  - **Target**: Q1 2026

### Low Priority

- [ ] **[DOCS-03]** Add API documentation for billing endpoints

  - Document all billing API endpoints (wallet/PAYG/lead-magnet + admin)
  - Add request/response examples and common error cases
  - Update/replace legacy docs that still describe subscription-only flows
  - **Owner**: TBD
  - **Target**: 2026-01-15

- [ ] **[UI-01]** Improve mobile responsiveness
  - Optimize chat interface for mobile
  - Fix billing UI on small screens
  - Test on various devices
  - **Owner**: TBD
  - **Target**: Q1 2026

---

## Backlog

### Features

- **[FEATURE-03]** Multi-user workspaces with shared billing
- **[FEATURE-04]** API platform for third-party integrations
- **[FEATURE-05]** AI agents with multi-step reasoning
- **[FEATURE-06]** Workflow automation builder
- **[FEATURE-07]** Custom model fine-tuning integration
- **[FEATURE-08]** Mobile apps (iOS/Android)

### Technical Improvements

- **[TECH-01]** Add comprehensive test suite (backend + frontend)
- **[TECH-02]** Set up CI/CD pipeline
- **[TECH-03]** Implement caching strategy with Redis
- **[TECH-04]** Add performance monitoring (Prometheus/Grafana)
- **[TECH-05]** Set up error tracking (Sentry)
- **[TECH-06]** Database query optimization
- **[TECH-07]** Add rate limiting per endpoint
- **[TECH-08]** Align frontend dependencies and verify installs
  - Upgrade mismatched TipTap packages (bubble-menu v2 -> v3)
  - Run via Docker Compose:
    - `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm --no-deps airis-frontend sh -lc "npm ci --legacy-peer-deps"`
    - `docker compose -f docker-compose.yaml -f docker-compose.dev.yaml run --rm --no-deps airis-frontend sh -lc "npm run test:frontend"`
  - **Owner**: TBD
  - **Target**: TBD

### Documentation

- **[DOCS-04]** User guide for billing features
- **[DOCS-05]** Developer onboarding guide
- **[DOCS-06]** Deployment guide (Docker/Kubernetes)
- **[DOCS-07]** API reference documentation

---

## Blocked

- [ ] **[OPS][DEPLOY][DEMO]** Restore demo deploy access for `dev.chat.airis.you`
  - Spec: `meta/memory_bank/specs/work_items/2026-03-12__ops__deploy-demo-prod-88138a18d.md`
  - Owner: Codex
  - Branch: `airis_b2c`
  - Started: 2026-03-12
  - Summary: Built and pushed image `yshishenya/yshishenya:88138a18d`; deployed the same tag to prod successfully, but demo deploy is blocked because no authorized local SSH key is available for `yan@dev.chat.airis.you`.
  - Tests: local `docker build -t yshishenya/yshishenya:88138a18d .`, local `docker push yshishenya/yshishenya:88138a18d`, prod remote `docker compose -f docker-compose.yaml -f docker-compose.prod.yml pull`, prod remote `docker compose -f docker-compose.yaml -f docker-compose.prod.yml up -d --remove-orphans --no-build --force-recreate`, prod `docker inspect airis --format "status={{.State.Status}} health={{.State.Health.Status}} restarts={{.RestartCount}}"`, prod `curl -sS http://localhost:3000/health`, demo SSH probes via `~/.ssh/airis_prod`, `~/.ssh/id_rsa`, `~/.ssh/github_ed25519`
  - Blocker: demo host requires a separate authorized SSH key (expected `~/.ssh/airis_demo` or equivalent), which is not present/unlocked in this environment.

---

## Task Workflow

### Status Definitions

- **To Do**: Task defined but not yet started
- **In Progress**: Actively being worked on
- **Blocked**: Waiting on external dependency or decision
- **Done**: Completed and merged to main branch

### Priority Levels

- **High**: Critical for current release or blocking other work
- **Medium**: Important but not urgent
- **Low**: Nice to have, can be deferred

### Task Format

```
- [ ] **[CATEGORY-ID]** Task title
  - Description point 1
  - Description point 2
  - **Owner**: Developer name or TBD
  - **Target**: Completion date or milestone
```

---

## Notes

### Recent Architectural Decisions

1. **Billing System Architecture** (2025-12-10)

   - Chose YooKassa for Russian market support
   - Implemented quota enforcement at middleware level
   - Used Peewee ORM for consistency with existing codebase
   - Added comprehensive audit logging for compliance

2. **Frontend Framework** (2025-12-10)

   - Using Svelte 5 with SvelteKit 2
   - Tailwind CSS 4 for styling
   - TypeScript for type safety
   - Component-based architecture

3. **AI Provider Strategy** (2025-12-10)
   - Multi-provider support (OpenAI, Anthropic, Google, Ollama)
   - Fallback mechanisms for provider failures
   - Quota tracking per provider and model

### Upcoming Decisions Needed

- [ ] Choose monitoring/observability solution
- [ ] Define testing strategy and coverage targets
- [ ] Plan mobile app architecture
- [ ] Decide on internationalization strategy beyond EN/RU

---

**Last Updated**: 2026-01-29
**Project Version**: 0.6.41
**Active Contributors**: 1 (maintainer)
