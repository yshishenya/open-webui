# 2026-12-11 codex/feature/conversion-retention-20261210

- [ ] **[CONV-A]** Выпуск A: измерение конверсии
  - Spec: `meta/memory_bank/specs/work_items/2026-12-10__feature__conversion-retention-release-a.md`
  - Owner: Claude (перенос сессии Codex 01a259af)
  - Branch: `codex/feature/conversion-retention-20261210`
  - Started: 2026-12-11
  - Summary: (1) доставки в Метрику без client_id получают терминальный no_client_id вместо вечного pending; (2) серверные исходы ответа first_response_received / request_blocked / response_failed; (3) отчёт сверки ledger / события / Метрика (API). Впереди: маркировка бесплатной модели и восстановление ответа.
  - Tests: 207 passed, 2 skipped в связанных наборах; 17 новых тестов; мутационная проверка; black чистый для моих файлов; ruff не запускался; хук main.py проверен только компиляцией.
  - Risks: закрытая как no_client_id доставка не возобновляется; main.py (upstream-файл) +5 строк.

- [x] **[CONV-A2]** Выбор при нехватке средств
  - Spec: `meta/memory_bank/specs/work_items/2026-12-11__feature__paid-model-paywall-choice.md`
  - Owner: Claude (перенос сессии Codex 01a259af)
  - Branch: `codex/feature/conversion-retention-20261210`
  - Summary: окно «Не хватает денег на балансе»: по умолчанию «Пополнить баланс», второй вариант «Продолжить бесплатно» (только если бесплатный лимит есть); при закончившемся лимите только оплата. Метка бесплатной модели «Бесплатно». События `billing_paywall_topup_click` / `billing_paywall_free_click`. В проде отключены `gpt-5.6-luna` и `openrouter/openai/gpt-oss-20b` (откат в спеке выпуска A).
  - Tests: 34 новых/обновлённых теста, 5 мутаций поймано, полный фронтенд без новых падений; браузер не проверен.
  - Risks: Chat.svelte (апстрим) +~20 строк; кнопка «Продолжить бесплатно» без сквозного теста.

- [x] **[CONV-A3]** Восстановление ответа после разрыва (разбор и тесты)
  - Spec: `meta/memory_bank/specs/work_items/2026-12-10__feature__conversion-retention-release-a.md` (раздел «Разбор восстановления ответа»)
  - Owner: Claude (перенос сессии Codex 01a259af)
  - Branch: `codex/feature/conversion-retention-20261210`
  - Summary: цепочка backend → websocket → сохранение → клиент уже восстанавливает ответ и не дублирует событие; добавлены тесты порядка событий и восстановления через сверку. Продуктовый код не менялся.
  - Tests: 22 passed в `test_analytics_chat_outcomes.py` (7 новых), мутация поймана, black чистый.
  - Risks: живые сетевые сценарии (вкладка, смена сети, обрыв сокета) не проверены.

- [x] **[CONV-A4]** Кнопки «Пополнить баланс» и «Повторить» под отказом из-за баланса или лимита
  - Spec: `meta/memory_bank/specs/work_items/2026-12-11__feature__paid-model-paywall-choice.md`
  - Owner: Claude (перенос сессии Codex 01a259af)
  - Branch: `codex/feature/conversion-retention-20261210`
  - Summary: под ответом с ошибкой биллинга (последнее сообщение) два действия: пополнить (или «Лимиты и автопополнение» для лимитных отказов) и повторить. Компонент `BillingErrorActions.svelte`, тонкий хук в `ResponseMessage.svelte`.
  - Tests: 2 новых теста компонента, полный фронтенд без новых падений.
  - Risks: апстрим-файл `ResponseMessage.svelte` (небольшой блок), тип `error` в `chat_history.ts` расширен.

- [x] **[CONV-A5]** Три готовые задачи на пустом экране чата
  - Spec: `meta/memory_bank/specs/work_items/2026-12-10__feature__conversion-retention-release-a.md`
  - Owner: Claude (перенос сессии Codex 01a259af)
  - Branch: `codex/feature/conversion-retention-20261210`
  - Summary: письмо, документ, план вместо пустых подсказок; если админ задал свои подсказки, они сохраняются. Модуль `first_task_scenarios.ts`, хук в `Placeholder.svelte`.
  - Tests: 5 новых тестов.
  - Risks: эксперимента нет, все новые пользователи видят сценарии: сравнивать долю первой задачи до и после 2026-12-11.

## CONV-A6: локальный образ релиза A (2026-12-11)

Spec: meta/memory_bank/specs/work_items/2026-12-10__feature__conversion-retention-release-a.md

- Образ: `airis-local/open-webui:conversion-a-fa5bc34fb5` (id `e8cc23b0f32d`, linux/amd64). В GHCR не отправлялся, на сервер не выкатывался.
- Почему не по обычному рецепту: GitHub Actions выключены, VM Docker Desktop на 8 ГБ не тянет `vite build` (ResourceExhausted даже при куче 6 ГБ), а `files.pythonhosted.org` с Mac не отвечает.
- Как собран: фронтенд собран на Mac под Node 22.24 (статика Pyodide/wasm из прод-образа, sha256 сошлись), затем слой поверх прод-образа `upstream0140-80cfd0118c7b…`: заменены `/app/build` и `/app/backend`. Зависимости Python те же, что в проде: между `80cfd0118c` и веткой нет изменений в requirements/lock/package/Dockerfile.
- Проверено: Метрика `111392024` в собранном фронтенде; `WEBUI_BUILD_HASH` и `version.json` = `fa5bc34fb5…`; 607 `.py` файлов backend идентичны коммиту; от прода отличаются 10 `.py`; запуск без сети на SQLite — все миграции до `a14020261209`, `/health` = `{"status":true}`, перезапусков 0.
- Не проверено: сравнение фронтенда с чистой сборкой внутри Docker (Node 22.24 на Mac, а не `node:22-alpine`); работа с настоящей БД и платежами; живые сценарии оплаты и обрыва соединения.

## CONV-A7: выкат релиза A в прод (2026-12-11)

Spec: meta/memory_bank/specs/work_items/2026-12-10__feature__conversion-retention-release-a.md

- Выкачено: `ghcr.io/yshishenya/open-webui:conversion-a-fa5bc34fb5` (коммит `fa5bc34fb555…`) через `scripts/deploy_guarded.sh --no-pull`. В GHCR образ не публиковался: собран на сервере слоем поверх прод-образа из файлов Mac-образа; дерево из 5907 файлов совпало по хешу с проверенным образом.
- Compose-файлы: `docker-compose.yaml`, `docker-compose.prod.yml`, `/opt/projects/airis-analytics-runtime/compose.yaml` (без третьего файла аналитика бы отвалилась). На сервер добавлен `scripts/check_metrica_image.sh`.
- Бэкап: `/opt/backups/airis/20261211T164809Z-conversion-a-fa5bc34fb5` (dump, globals, данные приложения, `env.before-tag-update`). Откат: образ `airis:rollback-20261211T164809Z-conversion-a-fa5bc34fb5`.
- Итог: шлюз миграций пройден (новых миграций нет, версия `a14020261209`), контейнер healthy, перезапусков 0, снаружи `version.json` = `fa5bc34fb5`, логи без ошибок. В `.env` на сервере `WEBUI_DOCKER_TAG` обновлён на новый тег.
- Не сделано: PR 393 остаётся черновиком и не влит в `airis_b2c`; живые сценарии оплаты и обрыва соединения; проверка хука `main.py` (один `request_blocked`) на реальном пользователе без баланса; сборка не по рецепту гайда (фронтенд собран на Mac).
