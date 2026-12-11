import snapshot from '$lib/data/public-pricing-snapshot.json';
import type {
	PublicLeadMagnetConfig,
	PublicPricingConfig,
	PublicRateCardResponse
} from '$lib/apis/billing';

/**
 * Public pricing data captured at build time (see
 * `scripts/airis/update-public-pricing-snapshot.mjs`).
 *
 * Prerendered pages start from it, so crawlers and first paint get real model
 * names, rates and limits instead of "unavailable" placeholders. Live data from
 * the public API replaces it as soon as it loads.
 */
export const PRICING_SNAPSHOT_DATE: string = snapshot.captured_at;

export const snapshotRateCard = (): PublicRateCardResponse => structuredClone(snapshot.rate_card);

export const snapshotPricingConfig = (): PublicPricingConfig =>
	structuredClone(snapshot.pricing_config);

export const snapshotLeadMagnetConfig = (): PublicLeadMagnetConfig =>
	structuredClone(snapshot.lead_magnet);
