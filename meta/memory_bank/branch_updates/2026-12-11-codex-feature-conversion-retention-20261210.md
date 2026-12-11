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
