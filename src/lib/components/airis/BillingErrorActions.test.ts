// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, unmount } from 'svelte';

import BillingErrorActions from './BillingErrorActions.svelte';

const mocks = vi.hoisted(() => ({
	gotoMock: vi.fn(),
	trackFunnelEvent: vi.fn(),
	i18nStore: {
		t: (key: string) => key,
		subscribe: (run: (value: { t: (key: string) => string }) => void) => {
			run(mocks.i18nStore);
			return () => undefined;
		}
	}
}));

vi.mock('$app/navigation', () => ({ goto: mocks.gotoMock }));
vi.mock('$lib/utils/airis/funnelAnalytics', () => ({ trackFunnelEvent: mocks.trackFunnelEvent }));

describe('BillingErrorActions', () => {
	let mounted: Record<string, unknown> | null = null;

	beforeEach(() => {
		mocks.gotoMock.mockReset();
		mocks.trackFunnelEvent.mockReset();
		document.body.innerHTML = '';
	});

	afterEach(async () => {
		if (mounted) await unmount(mounted);
		mounted = null;
	});

	const render = (kind: 'insufficient_funds' | 'daily_cap_exceeded', onRetry = vi.fn()) => {
		mounted = mount(BillingErrorActions, {
			target: document.body,
			context: new Map([['i18n', mocks.i18nStore]]),
			props: { kind, returnTo: '/c/123', onRetry }
		});
		return { onRetry };
	};

	const button = (testId: string) =>
		document.querySelector(`[data-testid="${testId}"]`) as HTMLButtonElement;

	it('offers top-up and retry after a refusal for lack of money', async () => {
		const { onRetry } = render('insufficient_funds');
		expect(button('billing-error-open').textContent?.trim()).toBe('Top up balance');
		button('billing-error-open').click();
		await Promise.resolve();
		expect(mocks.gotoMock).toHaveBeenCalledWith(
			'/billing/balance?src=chat_blocked_inline&return_to=%2Fc%2F123&focus=topup'
		);
		expect(mocks.trackFunnelEvent).toHaveBeenCalledWith('billing_paywall_topup_click');

		button('billing-error-retry').click();
		expect(onRetry).toHaveBeenCalledTimes(1);
	});

	it('sends a limit refusal to the limits, not to a top-up', async () => {
		render('daily_cap_exceeded');
		expect(button('billing-error-open').textContent?.trim()).toBe('Manage limits & auto-topup');
		button('billing-error-open').click();
		await Promise.resolve();
		expect(mocks.gotoMock.mock.calls[0]?.[0]).toContain('focus=limits');
		expect(mocks.trackFunnelEvent).not.toHaveBeenCalled();
	});
});
