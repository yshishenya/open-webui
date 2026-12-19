# Work Item: Welcome OG/Twitter/JSON-LD and llms.txt

- **Date:** 2026-12-20
- **Type:** feature (small SEO improvement)
- **Branch:** `codex/feature/welcome-og-llms-txt`
- **Base:** `airis_b2c`

## Goal

Bring over the two safe, still-missing SEO items from the August 2026 local archive onto current `airis_b2c` (`f1e6151fce`):

1. Rich link preview (`og:image`, `summary_large_image`) and Schema.org JSON-LD (`Organization`, `WebSite`, `WebPage`) on `/welcome`.
2. Updated `static/llms.txt` aligned with the December 2026 `sitemap.xml` routes, plus `Allow: /llms.txt` in `static/robots.txt`.

## Scope

- `src/routes/welcome/+page.svelte` — add `author`, `og:image*` pointing to existing `/landing/airis-hero@2x.png` (2400×1395), `twitter:*` large image card, and JSON-LD built with the same escaping pattern as `src/lib/utils/airis/intent_pages.ts`.
- `static/llms.txt` — concise Russian overview and links to all current public pages in `sitemap.xml`.
- `static/robots.txt` — add `Allow: /llms.txt`.

## Out of Scope

- `allowTerminalFileLinks` (modifies upstream `MarkdownInlineTokens.svelte`, separate review needed).
- `email.py` retry guard, `FileNav.svelte` dotfile hiding, `Other sign-in methods` i18n key (already solved or unused in `f1e6151fce`).
- Production deployment (no merge/deploy performed here).

## Upstream Impact

None. Only fork-owned files are modified or added.

## Validation

- Live asset checks: `/landing/airis-hero@2x.png` (`200 image/png`, `2400 x 1395`), `/static/favicon.svg` (`200 image/svg+xml`).
- `contact`/`privacy`/`terms` verified for `support@airis.you`.
- Local `node_modules` is absent after workspace cleanup; validation relies on GitHub Actions PR checks (`Lint Frontend`, `Airis Branch Policy`, `SDD Validate`, `Security`).
