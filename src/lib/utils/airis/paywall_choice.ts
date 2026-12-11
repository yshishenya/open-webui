import type { LeadMagnetInfo } from '$lib/apis/billing';
import { hasFreeTextQuota } from '$lib/utils/airis/billing_ui';

/**
 * What the "not enough money" window offers.
 *
 * - `choice`: the model is paid, a free limit is left and a free model exists. Top-up is the
 *   default, "continue for free" is the second option.
 * - `paid_no_free_limit`: the model is paid and the free limit is over. Only top-up.
 * - `paid_only`: the model is paid, a free limit is left but there is no free model to offer.
 *   Only top-up, and we must not claim the limit is over.
 * - `free_limit_over`: the chosen model is the free one and its limit is over. Only top-up.
 */
export type PaywallState = 'choice' | 'paid_no_free_limit' | 'paid_only' | 'free_limit_over';

export type PaywallModel = {
	id: string;
	name?: string | null;
	info?: { meta?: { lead_magnet?: unknown; hidden?: boolean | null } | null } | null;
};

export type PaywallChoice = {
	state: PaywallState;
	freeModelId: string | null;
	freeModelName: string | null;
	/** Unix seconds when the free limit renews, only when it is known. */
	freeResetAt: number | null;
};

export const isFreeAccessModel = (model: PaywallModel | null | undefined): boolean =>
	Boolean(model?.info?.meta?.lead_magnet);

const pickFreeModel = (
	models: readonly PaywallModel[],
	blockedModelId: string | null
): PaywallModel | null =>
	models.find(
		(model) => isFreeAccessModel(model) && !model.info?.meta?.hidden && model.id !== blockedModelId
	) ?? null;

/**
 * Decide what to show after a request was refused for lack of money.
 * `freeInfo` is `null` when the free limit could not be loaded; then we only offer payment,
 * because a free button that may not work would mislead the user.
 */
export const resolvePaywallChoice = (options: {
	blockedModelId: string | null;
	models: readonly PaywallModel[];
	freeInfo: LeadMagnetInfo | null;
}): PaywallChoice => {
	const { blockedModelId, models, freeInfo } = options;
	const blockedModel = models.find((model) => model.id === blockedModelId) ?? null;
	const freeResetAt = freeInfo?.enabled && freeInfo.cycle_end ? freeInfo.cycle_end : null;

	if (isFreeAccessModel(blockedModel)) {
		return { state: 'free_limit_over', freeModelId: null, freeModelName: null, freeResetAt };
	}

	if (!hasFreeTextQuota(freeInfo)) {
		return { state: 'paid_no_free_limit', freeModelId: null, freeModelName: null, freeResetAt };
	}

	const freeModel = pickFreeModel(models, blockedModelId);
	if (!freeModel) {
		return { state: 'paid_only', freeModelId: null, freeModelName: null, freeResetAt: null };
	}
	return {
		state: 'choice',
		freeModelId: freeModel.id,
		freeModelName: freeModel.name || freeModel.id,
		freeResetAt: null
	};
};

/** Short message shown under the refused reply in the chat. */
export const paywallInlineMessageKey = (
	blockedModelId: string | null,
	models: readonly PaywallModel[]
): 'Free limit is over' | 'Not enough money on your balance' =>
	isFreeAccessModel(models.find((model) => model.id === blockedModelId))
		? 'Free limit is over'
		: 'Not enough money on your balance';
