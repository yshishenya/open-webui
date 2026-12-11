<script lang="ts">
	import { getI18nLocale } from '$lib/utils/airis/i18n_locale';
	import { getContext, tick } from 'svelte';
	import { goto } from '$app/navigation';
	import Modal from '$lib/components/common/Modal.svelte';
	import type {
		BillingBlockedDetail,
		BillingBlockedInsufficientFunds
	} from '$lib/utils/airis/billing_block';
	import { buildBillingBalanceHref } from '$lib/utils/airis/billing_block';
	import { getLeadMagnetInfo, reconcileTopup } from '$lib/apis/billing';
	import type { LeadMagnetInfo } from '$lib/apis/billing';
	import { paymentReturnState, type PaymentReturnState } from '$lib/utils/airis/billing_ui';
	import {
		isFreeAccessModel,
		resolvePaywallChoice,
		type PaywallChoice,
		type PaywallModel
	} from '$lib/utils/airis/paywall_choice';
	import { trackFunnelEvent } from '$lib/utils/airis/funnelAnalytics';

	const i18n = getContext('i18n');

	export let open = false;
	export let detail: BillingBlockedDetail | null = null;
	export let returnTo: string | null = null;
	/** The chat's models and the one that was refused; used to offer a free alternative. */
	export let models: PaywallModel[] = [];
	export let blockedModelId: string | null = null;
	export let onContinueFree: ((modelId: string) => void) | null = null;
	let checkingPayment = false;
	let paywall: PaywallChoice | null = null;
	let paywallRequest = 0;
	let primaryButton: HTMLButtonElement | null = null;
	let checkedPaymentState: PaymentReturnState = 'idle';
	$: if (!open || detail) checkedPaymentState = 'idle';
	$: paymentProcessing =
		detail?.error === 'insufficient_funds' &&
		(Boolean(detail.auto_topup_payment_id) ||
			['created', 'pending', 'succeeded', 'unknown', 'failed'].includes(
				detail.auto_topup_status ?? ''
			));
	// A refused free model is known right away, so the title does not change after the limit loads.
	$: freeModelRefused = isFreeAccessModel(models.find((model) => model.id === blockedModelId));
	$: dialogTitle = $i18n.t(
		detail?.error === 'daily_cap_exceeded'
			? 'Daily cap reached'
			: detail?.error === 'max_reply_cost_exceeded'
				? 'Max reply cost limit reached'
				: freeModelRefused
					? 'Free limit is over'
					: 'Not enough money on your balance'
	);

	const loadPaywall = async (): Promise<void> => {
		const request = ++paywallRequest;
		paywall = null;
		let freeInfo: LeadMagnetInfo | null = null;
		try {
			freeInfo = await getLeadMagnetInfo(localStorage.token);
		} catch {
			freeInfo = null;
		}
		if (request !== paywallRequest) return;
		paywall = resolvePaywallChoice({ blockedModelId, models, freeInfo });
	};

	const focusPrimaryButton = async (): Promise<void> => {
		await tick();
		// The focus trap moves focus on its own timer; ours must run after it.
		setTimeout(() => primaryButton?.focus(), 0);
	};

	const syncPaywall = (active: boolean): void => {
		if (active) {
			void loadPaywall();
			void focusPrimaryButton();
		} else {
			paywallRequest += 1;
			paywall = null;
		}
	};
	$: syncPaywall(open && detail?.error === 'insufficient_funds');

	type Translate = (key: string, values?: Record<string, string | null>) => string;

	const withResetDate = (t: Translate, text: string, resetAt: number | null): string =>
		resetAt ? `${text} ${t('Free limit renews {{time}}.', { time: formatDate(resetAt) })}` : text;

	const buildPaywallText = (t: Translate, choice: PaywallChoice | null): string => {
		if (!choice) return '';
		switch (choice.state) {
			case 'choice':
				return t(
					'This model is paid. Top up your balance or continue for free: {{model}} will answer.',
					{ model: choice.freeModelName }
				);
			case 'paid_no_free_limit':
				return withResetDate(
					t,
					t('This model is paid, and the free limit is over. Top up your balance to continue.'),
					choice.freeResetAt
				);
			case 'paid_only':
				return t('This model is paid. Top up your balance to continue.');
			case 'free_limit_over':
				return withResetDate(t, t('To continue, top up your balance.'), choice.freeResetAt);
		}
	};
	$: paywallText = buildPaywallText($i18n.t, paywall);

	const handleTopupClick = (): void => {
		void trackFunnelEvent('billing_paywall_topup_click');
		void handleNavigate(topupHref);
	};

	const continueFree = (): void => {
		const modelId = paywall?.freeModelId;
		if (!modelId || !onContinueFree) return;
		void trackFunnelEvent('billing_paywall_free_click');
		open = false;
		onContinueFree(modelId);
	};

	const checkExistingPayment = async (): Promise<void> => {
		if (checkingPayment || detail?.error !== 'insufficient_funds') return;
		const paymentId = detail.auto_topup_payment_id;
		if (!paymentId) {
			await handleNavigate('/billing/history?filter=topups');
			return;
		}
		checkingPayment = true;
		const checkedDetail = detail;
		try {
			const result = await reconcileTopup(localStorage.token, paymentId);
			if (open && detail === checkedDetail) checkedPaymentState = paymentReturnState(result);
		} catch {
			if (open && detail === checkedDetail) checkedPaymentState = 'unknown';
		} finally {
			checkingPayment = false;
		}
	};

	const formatMoney = (
		kopeks: number | null,
		currency: string | null,
		locale: string = getI18nLocale($i18n)
	): string => {
		if (kopeks === null || currency === null) {
			return $i18n.t('—');
		}
		const amount = kopeks / 100;
		try {
			return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(amount);
		} catch (error) {
			console.warn('Invalid currency code:', currency, error);
			return `${amount.toFixed(2)} ${currency}`.trim();
		}
	};

	const formatDateTime = (
		timestamp: number | null,
		locale: string = getI18nLocale($i18n)
	): string => {
		if (!timestamp) return $i18n.t('Never');
		return new Date(timestamp * 1000).toLocaleString(locale, {
			year: 'numeric',
			month: 'short',
			day: 'numeric',
			hour: '2-digit',
			minute: '2-digit'
		});
	};

	// The free limit renews on a day, the exact minute would only add noise.
	const formatDate = (timestamp: number, locale: string = getI18nLocale($i18n)): string =>
		new Date(timestamp * 1000).toLocaleDateString(locale, { day: 'numeric', month: 'long' });

	const handleNavigate = async (href: string): Promise<void> => {
		open = false;
		await goto(href);
	};

	$: insufficientFundsDetail =
		detail?.error === 'insufficient_funds' ? (detail as BillingBlockedInsufficientFunds) : null;
	$: currency = insufficientFundsDetail?.currency ?? null;
	$: requiredKopeks = insufficientFundsDetail?.required_kopeks ?? null;
	$: availableKopeks = insufficientFundsDetail?.available_kopeks ?? null;
	$: topupHref =
		detail?.error === 'insufficient_funds'
			? buildBillingBalanceHref({
					returnTo,
					focus: 'topup',
					requiredKopeks,
					src: 'chat_blocked'
				})
			: buildBillingBalanceHref({ returnTo, focus: 'limits', src: 'chat_blocked' });
	$: autoTopupHref = buildBillingBalanceHref({
		returnTo,
		focus: 'auto_topup',
		src: 'chat_blocked'
	});
	$: showAutoTopupCTA =
		detail?.error === 'insufficient_funds' &&
		(insufficientFundsDetail?.auto_topup_status === 'missing_payment_method' ||
			insufficientFundsDetail?.auto_topup_status === 'missing_config' ||
			insufficientFundsDetail?.auto_topup_status === 'invalid_amount' ||
			insufficientFundsDetail?.auto_topup_status === 'fail_limit');
</script>

<Modal
	bind:show={open}
	ariaLabel={dialogTitle}
	size="sm"
	containerClassName="p-3"
	className="bg-white/95 dark:bg-gray-900/95 backdrop-blur-sm rounded-4xl"
>
	{#if detail}
		<div class="p-5" data-testid="billing-blocked-modal">
			<div class="flex items-start justify-between gap-3">
				<div>
					{#if detail.error === 'insufficient_funds'}
						<h2 class="text-lg font-semibold">{dialogTitle}</h2>
						{#if paywall}
							<div class="text-sm text-gray-700 dark:text-gray-200 mt-1" data-testid="paywall-text">
								{paywallText}
							</div>
						{/if}
					{:else if detail.error === 'daily_cap_exceeded'}
						<h2 class="text-lg font-semibold">{$i18n.t('Daily cap reached')}</h2>
						<div class="text-sm text-gray-500 mt-1">
							{$i18n.t('Set limits to control spending')}
						</div>
					{:else}
						<h2 class="text-lg font-semibold">{$i18n.t('Max reply cost limit reached')}</h2>
						<div class="text-sm text-gray-500 mt-1">
							{$i18n.t('Set limits to control spending')}
						</div>
					{/if}
				</div>
				<button
					type="button"
					aria-label={$i18n.t('Close')}
					class="text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 transition min-h-11 min-w-11 px-2 -my-1"
					on:click={() => (open = false)}
				>
					&times;
				</button>
			</div>

			<div class="mt-4 space-y-2 text-sm text-gray-700 dark:text-gray-200">
				{#if detail.error === 'insufficient_funds'}
					{#if requiredKopeks !== null && availableKopeks !== null}
						<p class="text-xs text-gray-500" data-testid="paywall-amounts">
							{$i18n.t('Needed: up to {{required}}. On balance: {{available}}.', {
								required: formatMoney(requiredKopeks, currency, getI18nLocale($i18n)),
								available: formatMoney(availableKopeks, currency, getI18nLocale($i18n))
							})}
						</p>
					{/if}
					<p class="text-xs text-gray-500">
						{$i18n.t('Only the cost of the reply is charged. Top-ups stay on your balance.')}
					</p>

					{#if insufficientFundsDetail?.auto_topup_status === 'created' || insufficientFundsDetail?.auto_topup_status === 'pending'}
						<div
							class="mt-3 rounded-xl border border-amber-500/20 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200"
						>
							{$i18n.t('Top-up is processing')}
							<span class="mx-1">•</span>
							{$i18n.t('This may take a minute')}
						</div>
					{:else if showAutoTopupCTA}
						<div
							class="mt-3 rounded-xl border border-amber-500/20 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200"
						>
							{$i18n.t('Enable auto-topup, then make one top-up to save your payment method')}
							<span class="mx-1">•</span>
							{$i18n.t("We don't store card details")}.
						</div>
					{/if}
					{#if checkedPaymentState !== 'idle'}
						<p role="status" class="mt-3 text-sm" data-testid="existing-payment-result">
							{$i18n.t(
								checkedPaymentState === 'success'
									? 'Balance credited. Return to the chat and send your request again.'
									: checkedPaymentState === 'pending'
										? 'Payment is processing. Check this payment again shortly.'
										: checkedPaymentState === 'uncredited'
											? 'Payment confirmed; balance credit is still being checked.'
											: checkedPaymentState === 'canceled'
												? 'Payment canceled. No balance credit was confirmed.'
												: 'Could not check the payment result. Check the same payment again.'
							)}
						</p>
					{/if}
				{:else if detail.error === 'daily_cap_exceeded'}
					<div class="flex items-center justify-between gap-3">
						<span class="text-gray-500">{$i18n.t('Daily cap')}</span>
						<span class="font-medium">
							{formatMoney(detail.daily_cap_kopeks ?? null, 'RUB', getI18nLocale($i18n))}
						</span>
					</div>
					<div class="flex items-center justify-between gap-3">
						<span class="text-gray-500">{$i18n.t('Reserved by other requests')}</span>
						<span class="font-medium" data-testid="daily-reserved">
							{formatMoney(detail.daily_reserved_kopeks ?? null, 'RUB', getI18nLocale($i18n))}
						</span>
					</div>
					<div class="flex items-center justify-between gap-3">
						<span class="text-gray-500">{$i18n.t('Reserve needed for this request')}</span>
						<span class="font-medium">
							{formatMoney(detail.required_kopeks, 'RUB', getI18nLocale($i18n))}
						</span>
					</div>
					<p class="text-xs text-gray-600 dark:text-gray-300">
						{$i18n.t(
							'The daily cap includes spending, active reserves and this new reserve. Adding money does not raise the daily cap.'
						)}
					</p>
					<div class="flex items-center justify-between gap-3">
						<span class="text-gray-500">{$i18n.t('Spent today')}</span>
						<span class="font-medium">
							{formatMoney(detail.daily_spent_kopeks ?? null, 'RUB', getI18nLocale($i18n))}
						</span>
					</div>
					{#if detail.daily_reset_at}
						<div class="flex items-center justify-between gap-3">
							<span class="text-gray-500">{$i18n.t('Resets at')}</span>
							<span class="font-medium"
								>{formatDateTime(detail.daily_reset_at ?? null, getI18nLocale($i18n))}</span
							>
						</div>
					{/if}
				{:else}
					<div class="flex items-center justify-between gap-3">
						<span class="text-gray-500">{$i18n.t('Max reply cost')}</span>
						<span class="font-medium">
							{formatMoney(detail.max_reply_cost_kopeks ?? null, 'RUB', getI18nLocale($i18n))}
						</span>
					</div>
					<div class="flex items-center justify-between gap-3">
						<span class="text-gray-500">{$i18n.t('Reserved before starting the reply')}</span>
						<span class="font-medium"
							>{formatMoney(detail.required_kopeks ?? null, 'RUB', getI18nLocale($i18n))}</span
						>
					</div>
				{/if}
			</div>

			<div
				class="mt-5 flex gap-2 {detail.error === 'insufficient_funds'
					? 'flex-col-reverse sm:flex-row sm:flex-wrap sm:justify-end'
					: 'flex-wrap justify-end'}"
			>
				{#if paymentProcessing}
					<button
						type="button"
						class="min-h-11 px-3 py-1.5 rounded-xl border border-gray-300 dark:border-gray-700 text-sm focus-visible:ring-2"
						on:click={() => handleNavigate(topupHref)}
					>
						{$i18n.t('Make an additional top-up')}
					</button>
				{/if}
				{#if showAutoTopupCTA}
					<button
						type="button"
						class="min-h-11 px-3 py-1.5 rounded-xl border border-gray-200 dark:border-gray-800 text-gray-600 dark:text-gray-300 transition text-sm font-medium hover:bg-gray-100 dark:hover:bg-gray-800 focus:outline-none focus:ring-2 focus:ring-black/10 dark:focus:ring-white/20"
						on:click={() => handleNavigate(autoTopupHref)}
					>
						{$i18n.t('Manage limits & auto-topup')}
					</button>
				{/if}
				{#if paywall?.state === 'choice' && onContinueFree}
					<button
						type="button"
						class="min-h-11 px-3 py-1.5 rounded-xl border border-gray-200 dark:border-gray-800 text-gray-700 dark:text-gray-200 transition text-sm font-medium hover:bg-gray-100 dark:hover:bg-gray-800 focus:outline-none focus:ring-2 focus:ring-black/10 dark:focus:ring-white/20"
						data-testid="paywall-continue-free"
						on:click={continueFree}
					>
						{$i18n.t('Continue for free')}
					</button>
				{/if}
				<button
					type="button"
					bind:this={primaryButton}
					class="min-h-11 px-3 py-1.5 rounded-xl bg-black text-white dark:bg-white dark:text-black transition text-sm font-medium focus:outline-none focus:ring-2 focus:ring-black/10 dark:focus:ring-white/20"
					disabled={checkingPayment}
					on:click={() =>
						paymentProcessing
							? checkExistingPayment()
							: detail?.error === 'insufficient_funds'
								? handleTopupClick()
								: handleNavigate(topupHref)}
				>
					{#if paymentProcessing}
						{checkingPayment ? $i18n.t('Checking payment') : $i18n.t('Check payment')}
					{:else if detail.error === 'insufficient_funds'}
						{$i18n.t('Top up balance')}
					{:else}
						{$i18n.t('Manage limits & auto-topup')}
					{/if}
				</button>
			</div>
		</div>
	{/if}
</Modal>
