<script lang="ts">
	import { getContext } from 'svelte';
	import { goto } from '$app/navigation';
	import {
		buildBillingBalanceHref,
		type BillingBlockedErrorCode
	} from '$lib/utils/airis/billing_block';
	import { trackFunnelEvent } from '$lib/utils/airis/funnelAnalytics';

	const i18n = getContext('i18n');

	/** Why the reply was refused, as stored on the message. */
	export let kind: BillingBlockedErrorCode;
	export let returnTo: string | null = null;
	export let onRetry: () => void | Promise<void>;

	$: needsMoney = kind === 'insufficient_funds';
	$: href = needsMoney
		? buildBillingBalanceHref({ returnTo, focus: 'topup', src: 'chat_blocked_inline' })
		: buildBillingBalanceHref({ returnTo, focus: 'limits', src: 'chat_blocked_inline' });

	const openBilling = async (): Promise<void> => {
		if (needsMoney) void trackFunnelEvent('billing_paywall_topup_click');
		await goto(href);
	};
</script>

<div class="mb-2 flex flex-wrap gap-2" data-testid="billing-error-actions">
	<button
		type="button"
		class="min-h-9 rounded-xl bg-black px-3 py-1 text-sm font-medium text-white transition focus:outline-none focus:ring-2 focus:ring-black/10 dark:bg-white dark:text-black dark:focus:ring-white/20"
		data-testid="billing-error-open"
		on:click={openBilling}
	>
		{needsMoney ? $i18n.t('Top up balance') : $i18n.t('Manage limits & auto-topup')}
	</button>
	<button
		type="button"
		class="min-h-9 rounded-xl border border-gray-200 px-3 py-1 text-sm font-medium text-gray-700 transition hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-black/10 dark:border-gray-800 dark:text-gray-200 dark:hover:bg-gray-800 dark:focus:ring-white/20"
		data-testid="billing-error-retry"
		on:click={() => onRetry()}
	>
		{$i18n.t('Retry')}
	</button>
</div>
