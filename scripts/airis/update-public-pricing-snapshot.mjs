#!/usr/bin/env node
// Refreshes the public pricing snapshot that prerendered pages (/pricing, /features)
// show to crawlers and to visitors before live data arrives.
// Run before a frontend release whenever rates, top-up amounts or free limits changed:
//   node scripts/airis/update-public-pricing-snapshot.mjs
//   npx prettier --write src/lib/data/public-pricing-snapshot.json
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const baseUrl = (process.env.AIRIS_PUBLIC_BASE_URL ?? 'https://chat.airis.you').replace(/\/$/, '');
const target = fileURLToPath(
	new URL('../../src/lib/data/public-pricing-snapshot.json', import.meta.url)
);

const fetchJson = async (path) => {
	const response = await fetch(`${baseUrl}/api/v1/billing/public/${path}`, {
		signal: AbortSignal.timeout(20_000)
	});
	if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
	return response.json();
};

const [pricingConfig, leadMagnet, rateCard] = await Promise.all([
	fetchJson('pricing-config'),
	fetchJson('lead-magnet'),
	fetchJson('rate-cards')
]);

if (!Array.isArray(rateCard?.models) || rateCard.models.length === 0) {
	throw new Error('rate-cards: no models, snapshot not updated');
}
if (!Array.isArray(pricingConfig?.topup_amounts_rub)) {
	throw new Error('pricing-config: no top-up amounts, snapshot not updated');
}

const snapshot = {
	captured_at: new Date().toISOString().slice(0, 10),
	pricing_config: pricingConfig,
	lead_magnet: leadMagnet,
	rate_card: {
		...rateCard,
		// The provider is not shown on public pages; keep it out of the static bundle.
		models: rateCard.models.map((model) => {
			const copy = { ...model };
			delete copy.provider;
			return copy;
		})
	}
};

await writeFile(target, `${JSON.stringify(snapshot, null, '\t')}\n`, 'utf8');
console.log(`Snapshot updated: ${snapshot.rate_card.models.length} models, ${target}`);
