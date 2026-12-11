# 2026-12-11 codex/feature/conversion-retention-20261210

- [ ] **[CONV-A]** Выпуск A: измерение конверсии
  - Spec: `meta/memory_bank/specs/work_items/2026-12-10__feature__conversion-retention-release-a.md`
  - Owner: Claude (перенос сессии Codex 01a259af)
  - Branch: `codex/feature/conversion-retention-20261210`
  - Started: 2026-12-11
  - Summary: (1) доставки в Метрику без client_id получают терминальный no_client_id вместо вечного pending; (2) серверные исходы ответа first_response_received / request_blocked / response_failed; (3) отчёт сверки ledger / события / Метрика (API). Впереди: маркировка бесплатной модели и восстановление ответа.
  - Tests: 207 passed, 2 skipped в связанных наборах; 17 новых тестов; мутационная проверка; black чистый для моих файлов; ruff не запускался; хук main.py проверен только компиляцией.
  - Risks: закрытая как no_client_id доставка не возобновляется; main.py (upstream-файл) +5 строк.
