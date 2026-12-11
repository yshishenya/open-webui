import type {
	PublicLeadMagnetConfig,
	PublicPricingConfig,
	PublicRateCardResponse
} from '$lib/apis/billing';

/** Id of the JSON script the backend injects into `/pricing` and `/features`. */
export const PUBLIC_PRICES_SCRIPT_ID = 'airis-public-prices';

export type InjectedPublicPrices = {
	rate_card: PublicRateCardResponse | null;
	pricing_config: PublicPricingConfig | null;
	lead_magnet: PublicLeadMagnetConfig | null;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Parse the JSON payload the backend puts into the page HTML.
 * Returns null when the payload is missing or malformed so callers fall back to the API.
 */
export const parseInjectedPublicPrices = (
	raw: string | null | undefined
): InjectedPublicPrices | null => {
	if (!raw) return null;
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return null;
	}
	if (!isRecord(parsed)) return null;
	const rateCard = isRecord(parsed.rate_card) && Array.isArray(parsed.rate_card.models);
	if (!rateCard) return null;
	return {
		rate_card: parsed.rate_card as unknown as PublicRateCardResponse,
		pricing_config: isRecord(parsed.pricing_config)
			? (parsed.pricing_config as unknown as PublicPricingConfig)
			: null,
		lead_magnet: isRecord(parsed.lead_magnet)
			? (parsed.lead_magnet as unknown as PublicLeadMagnetConfig)
			: null
	};
};

/** Read the injected payload from the current document (null during SSR/prerender). */
export const readInjectedPublicPrices = (): InjectedPublicPrices | null => {
	if (typeof document === 'undefined') return null;
	return parseInjectedPublicPrices(document.getElementById(PUBLIC_PRICES_SCRIPT_ID)?.textContent);
};
