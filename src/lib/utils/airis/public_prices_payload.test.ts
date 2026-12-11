import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseInjectedPublicPrices } from './public_prices_payload';

const sample = JSON.stringify({
	rate_card: { currency: 'RUB', updated_at: null, models: [{ id: 'm', display_name: 'M' }] },
	pricing_config: { topup_amounts_rub: [500, 1000] },
	lead_magnet: { enabled: true, cycle_days: 30 }
});

describe('parseInjectedPublicPrices', () => {
	it('parses the payload the backend injects', () => {
		const result = parseInjectedPublicPrices(sample);
		expect(result?.rate_card?.models).toHaveLength(1);
		expect(result?.pricing_config?.topup_amounts_rub).toEqual([500, 1000]);
		expect(result?.lead_magnet?.cycle_days).toBe(30);
	});

	it('returns null for missing, broken or incomplete payloads', () => {
		expect(parseInjectedPublicPrices(null)).toBeNull();
		expect(parseInjectedPublicPrices('')).toBeNull();
		expect(parseInjectedPublicPrices('{broken')).toBeNull();
		expect(parseInjectedPublicPrices('[]')).toBeNull();
		expect(parseInjectedPublicPrices('{"rate_card":{}}')).toBeNull();
	});

	it('tolerates missing optional parts', () => {
		const result = parseInjectedPublicPrices('{"rate_card":{"models":[]}}');
		expect(result?.pricing_config).toBeNull();
		expect(result?.lead_magnet).toBeNull();
	});
});

describe('price slot markers contract with the backend', () => {
	const pricing = readFileSync('src/routes/pricing/+page.svelte', 'utf8');
	const features = readFileSync('src/routes/features/+page.svelte', 'utf8');

	it.each(['topups', 'free-limits', 'rates'])('pricing page has the %s slot', (slot) => {
		expect(pricing).toContain(`<div data-airis-slot="${slot}"></div>`);
	});

	it('features page has the models slot', () => {
		expect(features).toContain('<div data-airis-slot="models"></div>');
	});
});
