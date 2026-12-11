# Цены в исходном коде страниц /pricing и /features (из базы)

## Meta

- Type: feature
- Status: in_review
- Owner: Claude
- Branch: codex/feature/public-prices-in-html-20261211
- Plan: `meta/memory_bank/specs/work_items/2026-12-10__plan__conversion-retention-growth.md`
- Продолжение: `2026-12-11__bugfix__seo-basics-mobile-wallet.md` (раздел «Не вошло»)
- Created: 2026-12-11

## Зачем

Поисковик и клиенты без скриптов видели на `/pricing` и `/features` пустые места: цены грузились только из браузера. Владелец продукта требует, чтобы цены брались из базы автоматически и нигде не дублировались.

## Что сделано

- Страницы остаются пререндеренными. В них стоят пустые метки: `<div data-airis-slot="topups|free-limits|rates|models"></div>`.
- При каждом запросе `/pricing` и `/features` сервер подставляет в метки текст и таблицу из тех же трёх публичных функций, что и API (`pricing-config`, `lead-magnet`, `rate-cards`). Копии цен нигде нет.
- В `<head>` добавляется `<script id="airis-public-prices" type="application/json">` с теми же данными. Браузер берёт цены оттуда сразу, без «Загружаем…», а затем обновляет их из API как раньше.
- Кеш на сервере — 60 секунд. При ошибке базы до 10 минут отдаются прошлые данные; если их нет — отдаётся обычный файл без цен (страница работает как раньше).
- Ответ с `Cache-Control: no-cache`, только GET/HEAD.

## Upstream impact

- `backend/open_webui/main.py` — 7 строк в `SPAStaticFiles.get_response` + 1 импорт.
- Остальное — файлы форка: `backend/open_webui/utils/airis/public_pricing_html.py`, `src/lib/utils/airis/public_prices_payload.ts`, `src/routes/pricing`, `src/routes/features`.

## Проверки

- `pytest open_webui/test/util/test_public_pricing_html.py` — 29 тестов (форматирование денег, экранирование, слоты, JSON в `<script>`, повторная подстановка, кеш, устаревшие данные, ответ без файла/данных).
- `vitest` `public_prices_payload.test.ts` — читалка данных и совпадение меток на страницах.
