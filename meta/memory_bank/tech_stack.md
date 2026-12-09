# Technology Stack

## Project Overview

**Airis** - a private fork of Open WebUI, a full-featured web interface for Large Language Models (LLMs) with integrated billing system and multi-provider AI support.

---

## Dependency Policy (Important)

- CPU production builds can use `backend/requirements-production.lock` with
  `AIRIS_PRODUCTION_LOCK=true`. The v0.12.5 candidate freezes Python 3.12 linux/amd64
  dependencies by exact version and SHA256. It was installed in a clean Debian 13
  dependency image; application and migration acceptance are still required.
  The compatible native trio is torch 2.9.1, torchvision 0.24.1 and torchaudio 2.9.1.
  The 2.9.1 compatibility exception preserves the tested runtime and the existing
  ARM SIGILL constraint; upgrade all three together in a separate work item.
- Build-time uv is 0.12.10 for the v0.12.5 candidate. Latest stable checked
  2026-10-30 is 0.13.6; keep 0.12.10 to reproduce this resolved and hash-verified
  dependency graph. Upgrade the installer separately after clean-build acceptance. Production builds
  pass immutable Node/Python image digests and use the prepared static manifest to
  avoid fetching newer Pyodide wheels. CUDA and CPU locks are separate; the CPU lock
  rejects CUDA builds. `backend/check_native_audio.py` validates native imports and
  operations that `pip check` cannot validate.

- **Assume fast-moving dependencies**: your built-in knowledge of library APIs may be stale.
- **Source of truth**: repo-pinned versions (lockfiles) + this document.
- **Dependency currency rule**: always validate the latest stable release for any dependency you introduce or replace; default to the latest stable version unless a compatibility exception is explicitly documented.
- **Upgrade path**: when current pinned versions are behind, run upgrades as explicit work items:
  read release notes, update versions incrementally where needed, and run the full verification suite.

- AIRIS mail compatibility exceptions: retain `aiosmtplib==3.0.2` and
  `email-validator==2.2.0` during upstream integration. PyPI latest stable on
  2026-10-30 is 5.1.3 and 2.3.0 respectively. Existing delivery/replay/address
  contracts require separate upgrade acceptance; do not mix those upgrades
  with the upstream migration.

The Open WebUI v0.14.0 integration follows upstream pins for pydantic-monty 1.6.0, asyncssh 2.24.1, icalendar 7.3.0, olefile 0.47 and redis-py 8.2.0. The Airis production CPU lock retains the native Torch trio listed above.

The browser app bridge in @modelcontextprotocol/ext-apps 2.0.4 requires @modelcontextprotocol/client 2.5.0 and Zod 4.6.7 at runtime. These peers are declared explicitly because the production build uses npm ci --legacy-peer-deps.

## Core Stack

### Backend

- **Language**: Python 3.12 (Debian 13/trixie candidate base)
- **Web Framework**: FastAPI 0.163.2 (async-first, high-performance API framework)
- **Server**: Uvicorn 0.54.0 (ASGI server)
- **Async Runtime**: asyncio with async/await patterns

### Frontend

- **Framework**: SvelteKit 2.68.0 (meta-framework for Svelte)
- **Language**: TypeScript 5.9.3
- **UI Library**: Svelte 5.59.2 (reactive UI framework)
- **Build Tool**: Vite 5.4.21
- **Styling**: Tailwind CSS 4.2.1 + PostCSS
- **Node**: 18.13.0 - 22.x.x (required range)

### Database

- **Default**: SQLite (embedded, for development)
- **Production**: PostgreSQL 16-alpine
- **ORM**:
  - SQLAlchemy 2.0.50 (primary)
  - Peewee 3.18.3 (legacy, for backward compatibility)
- **Migrations**: Alembic 1.18.4

### Caching & Sessions

- **Redis**: In-memory data store
  - Session management (starsessions[redis] 2.2.1)
  - Caching (aiocache)
  - Pub/Sub messaging
  - Rate limiting

---

## Data Validation & Serialization

### Python

- **Pydantic 2.13.4**: Runtime data validation and settings management
- **email-validator 2.2.0**: Email validation for `EmailStr`
- Environment variables parsed in `backend/open_webui/env.py` (no Pydantic Settings in this repo)

### TypeScript

- Native TypeScript interfaces for type safety
- Zod validation (implicitly via form validation)

---

## Authentication & Security

### Auth Stack

- **VK ID browser SDK**: external UMD URL pinned to `@vkid/sdk@2.6.9`.
  Verified 2026-10-11 against npm latest stable, official types, changelog and
  original SDK exports. The existing VK/OK/Mail Config/Auth contracts remain;
  releases after 2.6.0 include the vk.ru domain change and crypto-js 4.2.0 fixes.
  `src/lib/utils/airis/vkid.ts` owns loading; failed loads can be retried by the
  next user action, with a 20-second load timeout and no automatic login retry.
- **Telegram login widget**: official `telegram-widget.js?22`; the existing
  global `data-onauth` callback is removed on replacement/destruction and late
  auth/error events are discarded. Backend verification remains authoritative.

- **JWT**: PyJWT 2.13.0 with crypto support
- **OAuth/OIDC**: Authlib 1.7.2
- **JWT Legacy**: python-jose 3.5.0
- **Password Hashing**:
  - bcrypt 5.0.0
  - argon2-cffi 25.1.0
- **Encryption**: cryptography library
- **CORS**: Starlette middleware
- **Sessions**: itsdangerous 2.2.0

---

## HTTP & WebSocket

### Backend

- **HTTP Client**: httpx 0.28.1 (async, with http2, socks, brotli, zstd support)
- **Async HTTP**: aiohttp 3.14.5
- **Sync HTTP (legacy-only; do not use in app code)**: requests 2.34.2 (kept for legacy/third-party compatibility; prefer httpx)
- **WebSocket**: python-socketio 5.16.2 (real-time communication)
- **Compression**: starlette-compress 1.7.1

### Frontend

- **WebSocket**: socket.io-client 4.2.0
- **HTTP**: Native fetch API (async/await)

---

## AI/ML Integrations

### LLM Providers

- **OpenAI**: openai (GPT-4, GPT-3.5, embeddings)
- **Anthropic**: anthropic (Claude models)
- **Google AI**:
  - google-genai 1.56.0
- **Ollama**: Direct integration via HTTP API
- **LangChain**: langchain 1.2.0 + langchain-community 0.4.1

### ML Libraries

- **Tokenization**: tiktoken (OpenAI tokenizer)
- **Embeddings**:
  - sentence-transformers 5.2.0
  - transformers 4.57.3
- **Vector Search**: pgvector 0.4.2 (PostgreSQL extension)
- **Model Context Protocol**: mcp 2.3.0 with httpx2 2.16.0. Both match PyPI
  latest stable checked 2026-10-30. MCP transport uses its own httpx2 Auth,
  AsyncClient and streamable_http_client; legacy provider HTTP remains httpx.
  Python 3.12 is required by the integrated runtime syntax, regardless of lower
  package metadata minima. Official SDK README and httpx2 release history are
  recorded with the integration evidence.

### On-Device AI (Frontend)

- **Transformers.js**: @huggingface/transformers 3.0.0 (browser inference)
- **MediaPipe**: @mediapipe/tasks-vision 0.10.17 (vision tasks)
- **Pyodide**: pyodide 314.0.3 (package-lock.json; Python 3.14, ABI 2026_0)
  - @pyscript/core 0.4.32 (Python in browser). Checked 2026-10-10 against
    installed dependencies and official 314.0.3 worker docs/release notes;
    npm latest stable is 314.0.7. Compatibility exception: preserve the accepted
    prepared static runtime for the Python host bug fix. Upgrade the npm pin and
    prepared assets together in a separate work item, with both worker modes tested.

---

## Payment & Billing

### Payment Gateway

- **Provider**: YooKassa (Russian payment aggregator)
- **Integration**: Custom async client (utils/yookassa.py)
- **Features**:
  - One-time payments
  - Recurring subscriptions
  - Webhook handling with signature verification
  - Multi-currency support (default: RUB)

### Billing System

- **Models**: Plan, Subscription, Usage, Transaction, AuditLog
- **Quotas**: Tokens (input/output), requests, images, audio minutes
- **Enforcement**: Middleware-based quota checks
- **Audit**: Complete admin action logging

---

## Frontend UI Components

### Core UI

- **Component Library**: bits-ui 2.16.3 (headless components)
  - Checked 2026-10-12 against lockfile and official 2.16.3 Switch source/types/
    release notes; latest stable 2.19.5. Preserve 2.16.3 for the concrete API
    contract work; upgrade all bits components separately with interaction checks.
    Switch's native checked/onCheckedChange contract is boolean; the wrapper
    displays nullable OAuth fields as unchecked without writing false on mount.
- **Rich Text Editor**: TipTap 3.17.1 (ProseMirror-based)
  - Extensions: tables, code blocks, images, YouTube, mentions, file handling
- **Code Editor**: CodeMirror 6.0.1
  - Languages: JavaScript, Python, Elixir, HCL
  - Theme: One Dark
- **Markdown**: marked 9.1.0 + turndown 7.2.0 (MD ↔ HTML)
- **Diagrams**: mermaid 11.10.1
- **Math**: katex 0.16.38
- **Charts**: chart.js 4.5.0
- **Maps**: leaflet 1.9.4
- **Drag & Drop**: sortablejs 1.15.6
- **Notifications**: svelte-sonner 0.3.19
- **Tooltips**: tippy.js 6.3.7
- **Zoom/Pan**: panzoom 9.4.3
  - Preview compatibility checked 2026-10-12: PDF.js 6.4.299, KaTeX 0.19.0,
    panzoom 9.4.4 are latest stable. Preserve PDF.js 5.5.207/KaTeX 0.16.38/
    panzoom 9.4.3 for this lifecycle fix; upgrade PDF main/worker/text styles and
    formula/mhchem together in a separate work item with native browser checks.
    DOMPurify 3.4.16 is latest stable; upgrade includes risky-tag and XML hardening
    relevant to the existing SVG style/foreignObject policy.
- **Flow Charts**: @xyflow/svelte 1.5.0
- **Confetti**: svelte-confetti 2.3.2

### Document Processing

- **sql.js**: runtime 1.14.1; **@types/sql.js 1.4.11** (dev-only, exact/latest
  stable checked 2026-10-12) declares the existing Database/SqlValue APIs.
  Existing dependency versions remain unchanged; sql.js 1.14.2 and KaTeX 0.19.0
  upgrades require separate wasm/Markdown acceptance. KaTeX 0.16.38 mhchem is
  a side-effect module; its local declaration exports nothing.

- **PDF**:
  - Frontend: pdfjs-dist 5.5.207 (viewer)
  - Backend: Generate with jsPDF or server-side tools
- **Images**:
  - HEIC conversion: heic2any 0.0.4
  - Screenshot: html2canvas-pro 1.5.11
- **File Saving**: file-saver 2.0.5

### Collaboration

- **Real-time Editing**:
  - Yjs 13.6.27 (CRDT for sync)
  - y-prosemirror 1.3.7 (ProseMirror binding)
  - prosemirror-collab 1.3.1

---

## Code Quality & Testing

The full backend CI test container pins `setuptools==80.10.2` after installing
test requirements. `gcp-storage-emulator==2024.8.3` imports `pkg_resources`,
which is absent from the observed setuptools84.2.1 installation. This test-only
compatibility exception reproduces the successful Python3.12 full suite and does
not change the production lock. Remove it when the storage emulator no longer
requires `pkg_resources`, after running the storage tests and full suite.

### Python

- **Linting**: ruff 0.1+ (fast Python linter; preferred in Docker-first workflow via Codex Actions/`pytools`)
- **Formatting**: black (line length: 88-100)
- **Type Checking**: mypy 1.7+ (strict mode)
- **Testing**:
  - pytest 7.4+
  - pytest-asyncio 0.21+ (async test support)
  - moto 5.1+ (AWS mocks for storage tests)
  - gcp-storage-emulator 2024.8+ (GCS emulator for storage tests)
  - pytest-cov 4.1+ (coverage reporting)
  - pytest-mock (mocking)
- **Coverage target**: 80%+ on critical paths (prefer meaningful assertions; don't chase a number)

### TypeScript/JavaScript

- **Linting**: ESLint 8.56.0 + @typescript-eslint
- **Formatting**: Prettier 3.3.3
- **Testing**: Vitest 1.6.1
- **E2E Testing**: Playwright 1.57.0
- **Type Checking**: svelte-check 4.0.0

### Pre-commit

- black, ruff, mypy hooks
- Prettier, ESLint hooks
- Auto-fix on commit

---

## Background Jobs & Scheduling

- **Scheduler**: APScheduler 3.11.2
- **Tasks**: Periodic cleanup, subscription renewals, usage aggregation
- **Execution**: Restricted Python environment (RestrictedPython 8.1)

---

## Storage & Files

### Backend

- **Async File I/O**: aiofiles
- **Multipart Upload**: python-multipart 0.0.32
- **Storage**: Local filesystem or S3-compatible

### Frontend

- **IndexedDB**: idb 7.1.1 (client-side storage)
- **Blob Handling**: file-saver, heic2any

---

## Logging & Monitoring

### Logging

- **Library**: loguru 0.7.3 (structured logging)
- **Levels**: DEBUG, INFO, WARNING, ERROR, CRITICAL
- **Format**: Structured JSON logs with context
- **Configuration**: Per-module log levels via env vars

### Example:

```python
from loguru import logger

logger.info("Processing payment", user_id=user.id, amount=100)
logger.error("Payment failed", error=str(e), exc_info=True)
```

---

## Development Tools

### Package Management

- **Python**: `uv.lock` + `backend/requirements.txt` (Docker build uses `uv` for speed; local dev may use pip)
- **Node**: npm (see `package.json` engines)

### Containerization

- **Docker**: Multi-stage builds
- **Docker Compose**: Local development setup
- **Base Images**:
  - PostgreSQL: postgres:16-alpine
  - Application: ghcr.io/open-webui/open-webui

### Environment Variables

- Managed via `.env` file
- Loaded by `backend/open_webui/env.py` (env vars parsed at import time)
- Never committed to Git

---

## Database Schema Management

### Migrations

- **Tool**: Alembic 1.18.4
- **Location**: backend/open_webui/migrations/versions/
- **Naming**: `{revision}_{description}.py`
- **Example**: b2f8a9c1d5e3_add_billing_tables.py

### Indexes

- User lookups: user_id, email
- Billing: subscription status, payment status, usage periods
- Performance: created_at, updated_at timestamps

---

## Internationalization (i18n)

### Backend

- Multi-language support for billing (EN/RU)
- Database fields: name, name_ru, description, description_ru

### Frontend

- **Library**: i18next 23.10.0
- **Detection**: i18next-browser-languagedetector 7.2.0
- **Dynamic Loading**: i18next-resources-to-backend 1.2.0
- **Locales**: src/lib/i18n/locales/{en-US,ru-RU}/translation.json
- **Parser**: i18next-parser 9.0.1

---

## Security Best Practices

### Enforced Rules

1. **No secrets in code** - all via environment variables
2. **Input validation** - Pydantic for all inputs
3. **SQL injection prevention** - ORM only, parameterized queries
4. **Password security** - bcrypt/argon2, never plain text
5. **HTTPS only** - all external API calls
6. **CORS configuration** - explicit allowed origins
7. **XSS prevention** - DOMPurify 3.4.16 (exact runtime pin; HTML/MathML/SVG sanitization)
8. **Dependencies** - regular updates and security audits

---

## Performance Optimization

### Backend

- **Async I/O**: All database and HTTP operations async
- **Connection Pooling**:
  - Database: SQLAlchemy pool (configurable size)
  - HTTP: httpx connection pooling
- **Caching**: Redis for frequently accessed data
- **Compression**: Gzip/Brotli middleware
- **Rate Limiting**: Per-user, per-endpoint limits

### Frontend

- **Code Splitting**: Vite automatic chunking
- **Lazy Loading**: Dynamic imports for routes
- **Bundle Size**: Tree-shaking, minimal dependencies
- **Static Assets**: CDN-ready (via adapter-static)

---

## Forbidden Practices

### Backend

1. Synchronous I/O in async code (blocks event loop)
2. Using `Any` type hints (defeats type safety)
3. Raw SQL without parameterization (SQL injection risk)
4. Empty exception handlers (`except: pass`)
5. Storing secrets in code or Git
6. Blocking operations in request handlers

### Frontend

1. Inline styles (use Tailwind classes)
2. Direct DOM manipulation (use Svelte reactivity)
3. Untyped API calls (use TypeScript interfaces)
4. Large bundle imports (lazy load when possible)

---

## Project Structure

```
repo-root/
├── backend/
│   ├── open_webui/
│   │   ├── routers/           # FastAPI endpoints
│   │   ├── models/            # SQLAlchemy/Peewee models
│   │   ├── utils/             # Business logic & services
│   │   ├── internal/          # Infrastructure (DB, config)
│   │   ├── migrations/        # Alembic migrations
│   │   ├── socket/            # WebSocket handlers
│   │   └── storage/           # File storage
│   ├── requirements.txt       # Python dependencies
│   └── start.sh               # Startup script
│
├── src/
│   ├── routes/                # SvelteKit pages
│   │   ├── (app)/             # Protected routes
│   │   │   ├── admin/         # Admin panel
│   │   │   ├── billing/       # User billing
│   │   │   ├── workspace/     # Content management
│   │   │   └── c/[id]/        # Chat page
│   │   ├── auth/              # Authentication
│   │   └── api/               # API routes
│   ├── lib/
│   │   ├── apis/              # API clients
│   │   ├── components/        # Svelte components
│   │   ├── stores/            # Global state
│   │   ├── utils/             # Helper functions
│   │   └── i18n/              # Translations
│   └── app.html               # HTML template
│
├── package.json               # Node dependencies
├── tsconfig.json              # TypeScript config
├── tailwind.config.js         # Tailwind config
├── vite.config.js             # Vite config
├── docker-compose.yaml        # Docker setup
└── .env                       # Environment variables (not in Git)
```

---

## Version Control

### Git Workflow

- **Working integration branch**: `airis_b2c`
- **Main branch policy**: do not use `main` as the default base/PR target for regular feature/bugfix/refactor/docs work; merge into `airis_b2c` first.
- **Branch Naming**:
  - `feature/{description}` - New features
  - `bugfix/{description}` - Bug fixes
  - `hotfix/{description}` - Production fixes
  - `docs/{description}` - Documentation
  - `refactor/{description}` - Code refactoring

### Commit Messages (Conventional Commits)

- `feat:` - New feature
- `fix:` - Bug fix
- `docs:` - Documentation changes
- `style:` - Code style (formatting, no logic change)
- `refactor:` - Code refactoring
- `test:` - Adding or updating tests
- `chore:` - Maintenance tasks

---

## Last Updated

**Date**: 2026-02-05
**Python Version**: 3.12
**Node Version**: 18.13.0 - 22.x.x
**Framework**: FastAPI 0.163.2 + SvelteKit 2.68.0
