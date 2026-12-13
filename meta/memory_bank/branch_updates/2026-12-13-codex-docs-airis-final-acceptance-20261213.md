### Done

- [x] **[DOCS][AIRIS][ACCEPTANCE]** Record the final technical acceptance boundary and owner-group closure
  - Spec: `meta/memory_bank/specs/work_items/2026-12-13__docs__airis-final-acceptance-closure.md`
  - Owner: Codex
  - Branch: `codex/docs/airis-final-acceptance-20261213`
  - Done: 2026-12-13
  - Summary: Recorded the safe closure of only the former owner group, the unchanged foreign production campaign, and the latest frontend result of 277 files and 3026 passing tests. Kept external A/B gates open.
  - Tests: Full frontend Vitest in Docker with temporary bash, 277 files and 3026 tests passed. Existing exact-source backend and onboarding evidence retained with their limits.
  - Risks: Full A/B still requires independent users, real mail and payment evidence. No production code or foreign campaign settings changed.

### Done (follow-up)

- [x] **[DOCS][AIRIS][LIVE-CHECK]** Refresh the post-closure server boundary and build evidence
  - Spec: `meta/memory_bank/specs/work_items/2026-12-13__docs__airis-final-acceptance-closure.md`
  - Owner: Codex
  - Branch: `codex/docs/airis-final-acceptance-20261213`
  - Done: 2026-12-13
  - Summary: Ran the read-only live check, confirmed the foreign expanded campaign and internal health, removed temporary prepared-static assets, corrected the documented Vite heap failure, and recorded the unavailable registry tag for a disposable exact-source run.
  - Tests: SELECT-only database check and container health check. A read-only `docker pull` returned `manifest unknown`. No writes, sends, consent changes, payment actions, or production restarts.
  - Risks: Exact-source candidate image remains unbuilt because Docker memory and the 2048 MiB Vite heap were insufficient. Existing source/image evidence and external A/B gates remain separately bounded.
