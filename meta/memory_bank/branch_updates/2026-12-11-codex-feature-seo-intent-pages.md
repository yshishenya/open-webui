### Done

- [x] **[SEO]** Посадочные страницы под поисковые запросы
  - Spec: `meta/memory_bank/specs/work_items/2026-12-11__feature__seo-intent-pages.md`
  - Owner: Claude
  - Branch: `codex/feature/seo-intent-pages`
  - Started: 2026-12-11
  - Done: 2026-12-11
  - Summary: Шесть публичных страниц на одном шаблоне (`/claude`, `/chatgpt`, `/gemini`, `/neyroseti`, `/ai-dlya-tekstov`, `/ai-dlya-koda`). Тексты и факты лежат в одном файле `src/lib/utils/airis/intent_pages.ts`. Страницы пререндерятся, размечены как FAQPage, ссылаются друг на друга; ссылки на них стоят на `/welcome` и `/features`, адреса добавлены в `sitemap.xml` и `robots.txt`.
  - Tests: Docker: новые и связанные тесты 33 из 33; весь набор фронтенда — 271 файл из 272, 2989 тестов из 2999. Не прошёл один файл `tests/guarded-deploy-scope.test.ts` (10 тестов): ему нужен `bash`, которого нет в контейнере `node:22-alpine`; файл в ветке не менялся. ESLint и Prettier по изменённым файлам — без замечаний; ESLint по всему репозиторию — 778 ошибок в чужих файлах. `npm run check` в Docker с кучей по умолчанию (2 ГБ) упал по памяти, с `NODE_OPTIONS=--max-old-space-size=5632` прошёл: 0 ошибок, 32 предупреждения в 16 чужих файлах, в изменённых файлах замечаний нет. Сборка `npm run build:vite` на Mac прошла; в сыром HTML всех шести страниц есть заголовок, описание, canonical, один H1, шесть H2, весь текст и один блок JSON-LD. В браузере страницы проверены на ширине 1024 и 375.
  - Risks: На прод не выкатывалось. В сыром HTML пока два `<title>` (общий из `src/app.html` и заголовок страницы): общий убирает соседняя ветка `codex/bugfix/seo-basics-mobile-wallet-20261211`. Ставки на страницах — снимок на 2026-12-11. Способы оплаты в ЮKassa по коду не проверяются. Подробности и открытые вопросы — в спецификации.
