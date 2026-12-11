import { describe, expect, it } from 'vitest';

import {
	PRICING_SNAPSHOT_DATE,
	snapshotLeadMagnetConfig,
	snapshotPricingConfig,
	snapshotRateCard
} from './public_pricing_snapshot';

describe('public pricing snapshot', () => {
	it('is dated', () => {
		expect(PRICING_SNAPSHOT_DATE).toMatch(/^\d{4}-\d{2}-\d{2}$/);
	});

	it('lists models with a name and at least one rate', () => {
		const rateCard = snapshotRateCard();
		expect(rateCard.currency).toBe('RUB');
		expect(rateCard.models.length).toBeGreaterThan(0);
		for (const model of rateCard.models) {
			expect(model.display_name.trim()).not.toBe('');
			expect(model.capabilities.length).toBeGreaterThan(0);
			expect(Object.values(model.rates).some((rate) => typeof rate === 'number' && rate > 0)).toBe(
				true
			);
		}
	});

	it('does not ship provider names in the static bundle', () => {
		for (const model of snapshotRateCard().models) {
			expect(model).not.toHaveProperty('provider');
		}
	});

	it('has top-up amounts and free limits', () => {
		const config = snapshotPricingConfig();
		expect(config.topup_amounts_rub.length).toBeGreaterThan(0);
		expect(config.topup_amounts_rub.every((amount) => Number.isInteger(amount) && amount > 0)).toBe(
			true
		);
		expect(config.free_limits.text_in).toBeGreaterThan(0);
		expect(snapshotLeadMagnetConfig().cycle_days).toBeGreaterThan(0);
	});

	it('returns independent copies', () => {
		const first = snapshotRateCard();
		first.models.length = 0;
		expect(snapshotRateCard().models.length).toBeGreaterThan(0);
	});
});
