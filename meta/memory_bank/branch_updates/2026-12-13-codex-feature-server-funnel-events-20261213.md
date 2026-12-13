### Done

- [x] **[CONV-A][SERVER-EVENTS]** Add consent-bound server activation milestones
  - Spec: `meta/memory_bank/specs/work_items/2026-12-13__feature__airis-server-funnel-events.md`
  - Owner: Codex
  - Branch: `codex/feature/server-funnel-events-20261213`
  - Done: 2026-12-13
  - Summary: Added idempotent content-free events for accepted, queued, started and shown foreground chat operations and exposed them in the funnel report.
  - Tests: 82 analytics, funnel-report and task-success tests passed, 1 existing PostgreSQL skip, including handler-level `response_shown` coverage.
  - Risks: Live external pilot, calendar windows, provider delivery and financial acceptance remain separate.
