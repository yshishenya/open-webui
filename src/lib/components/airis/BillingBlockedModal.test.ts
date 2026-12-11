// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, unmount } from 'svelte';

import BillingBlockedModal from './BillingBlockedModal.svelte';
import type { BillingBlockedDetail } from '$lib/utils/airis/billing_block';

const mocks = vi.hoisted(() => ({
	gotoMock: vi.fn(),
	reconcileTopup: vi.fn(),
	getLeadMagnetInfo: vi.fn(),
	trackFunnelEvent: vi.fn(),
	i18nStore: {
		locale: 'en',
		t: (key: string, values?: Record<string, string>) =>
			key.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => values?.[name] ?? ''),
		subscribe: (
			run: (value: {
				locale: string;
				t: (key: string, values?: Record<string, string>) => string;
			}) => void
		) => {
			run(mocks.i18nStore);
			return () => undefined;
		}
	}
}));

vi.mock('$app/navigation', () => ({ goto: mocks.gotoMock }));
vi.mock('$lib/apis/billing', () => ({
	reconcileTopup: mocks.reconcileTopup,
	getLeadMagnetInfo: mocks.getLeadMagnetInfo
}));
vi.mock('$lib/utils/airis/funnelAnalytics', () => ({ trackFunnelEvent: mocks.trackFunnelEvent }));
vi.mock('focus-trap', () => ({
	createFocusTrap: () => ({
		activate: vi.fn(),
		deactivate: vi.fn(),
		pause: vi.fn(),
		unpause: vi.fn()
	})
}));

const createContext = (): Map<string, unknown> => new Map([['i18n', mocks.i18nStore]]);

const insufficientFunds = (
	overrides: Partial<Extract<BillingBlockedDetail, { error: 'insufficient_funds' }>> = {}
): BillingBlockedDetail => ({
	error: 'insufficient_funds',
	available_kopeks: 0,
	required_kopeks: 2500,
	currency: 'RUB',
	auto_topup_status: null,
	auto_topup_payment_id: null,
	message: null,
	...overrides
});

describe('BillingBlockedModal', () => {
	let mounted: Record<string, unknown> | null = null;

	beforeEach(() => {
		mocks.gotoMock.mockReset();
		mocks.reconcileTopup.mockReset();
		mocks.getLeadMagnetInfo.mockReset();
		mocks.getLeadMagnetInfo.mockResolvedValue(null);
		mocks.trackFunnelEvent.mockReset();
		document.body.innerHTML = '';
	});

	afterEach(async () => {
		if (mounted) {
			await unmount(mounted);
		}
		mounted = null;
		document.body.innerHTML = '';
	});

	const renderModal = (
		detail: BillingBlockedDetail,
		returnTo: string | null = '/c/123',
		extra: Record<string, unknown> = {}
	) => {
		const target = document.createElement('div');
		document.body.appendChild(target);
		mounted = mount(BillingBlockedModal, {
			target,
			context: createContext(),
			props: { open: true, detail, returnTo, ...extra }
		});
		return document.body;
	};

	it('shows the shortfall and routes a blocked reply to a contextual top-up', async () => {
		const root = renderModal(insufficientFunds({ available_kopeks: 500, required_kopeks: 2500 }));
		await Promise.resolve();

		expect(
			root.querySelector(
				'[role="dialog"][aria-modal="true"][aria-label="Not enough money on your balance"]'
			)
		).toBeTruthy();
		expect(root.querySelector('button[aria-label="Close"]')).toBeTruthy();
		const amounts = root.querySelector('[data-testid="paywall-amounts"]')?.textContent ?? '';
		expect(amounts).toContain('25');
		expect(amounts).toContain('5');

		const topUp = [...root.querySelectorAll('button')].find((button) =>
			button.textContent?.includes('Top up balance')
		) as HTMLButtonElement | undefined;
		expect(topUp).toBeTruthy();
		topUp?.click();
		await Promise.resolve();

		expect(mocks.gotoMock).toHaveBeenCalledWith(
			'/billing/balance?src=chat_blocked&return_to=%2Fc%2F123&focus=topup&required_kopeks=2500'
		);
	});

	it('drops an untrusted return path from the payment CTA', async () => {
		const root = renderModal(insufficientFunds(), 'https://evil.example/steal');
		await Promise.resolve();

		const topUp = [...root.querySelectorAll('button')].find((button) =>
			button.textContent?.includes('Top up balance')
		) as HTMLButtonElement | undefined;
		topUp?.click();
		await Promise.resolve();

		expect(mocks.gotoMock).toHaveBeenCalledWith(
			'/billing/balance?src=chat_blocked&focus=topup&required_kopeks=2500'
		);
		expect(mocks.gotoMock.mock.calls[0]?.[0]).not.toContain('evil.example');
	});

	it.each(['created', 'pending', 'succeeded', 'unknown', 'failed'])(
		'checks the same %s auto-payment without creating a second payment',
		async (status) => {
			mocks.reconcileTopup.mockResolvedValue({
				payment_id: 'auto-1',
				credited: false,
				provider_status: 'pending'
			});
			const root = renderModal(
				insufficientFunds({ auto_topup_status: status, auto_topup_payment_id: 'auto-1' })
			);
			await Promise.resolve();
			const check = [...root.querySelectorAll('button')].find(
				(button) => button.textContent?.trim() === 'Check payment'
			);
			expect(check).toBeTruthy();
			expect(root.textContent).not.toContain('Top up balance');
			check?.click();
			await vi.waitFor(() =>
				expect(mocks.reconcileTopup).toHaveBeenCalledWith(undefined, 'auto-1')
			);
			await vi.waitFor(() =>
				expect(root.querySelector('[role="status"]')?.textContent).toContain(
					'Payment is processing'
				)
			);
			expect(mocks.gotoMock).not.toHaveBeenCalled();
		}
	);

	it.each([
		[{ credited: true }, 'Balance credited.'],
		[{ credited: false, provider_status: 'succeeded' }, 'balance credit is still being checked'],
		[{ credited: false, provider_status: 'canceled' }, 'Payment canceled.'],
		[null, 'Could not check the payment result']
	])(
		'distinguishes the known outcome without claiming credit from provider status alone',
		async (result, expected) => {
			mocks.reconcileTopup.mockResolvedValue(result);
			const root = renderModal(
				insufficientFunds({ auto_topup_status: 'created', auto_topup_payment_id: 'auto-1' })
			);
			await Promise.resolve();
			[...root.querySelectorAll('button')]
				.find((button) => button.textContent?.trim() === 'Check payment')
				?.click();
			await vi.waitFor(() =>
				expect(root.querySelector('[role="status"]')?.textContent).toContain(expected)
			);
			expect(mocks.gotoMock).not.toHaveBeenCalled();
		}
	);

	it('offers a safe history lookup when the pending payment ID is absent', async () => {
		const root = renderModal(insufficientFunds({ auto_topup_status: 'pending' }));
		await Promise.resolve();
		[...root.querySelectorAll('button')]
			.find((button) => button.textContent?.trim() === 'Check payment')
			?.click();
		await vi.waitFor(() =>
			expect(mocks.gotoMock).toHaveBeenCalledWith('/billing/history?filter=topups')
		);
		expect(mocks.reconcileTopup).not.toHaveBeenCalled();
	});

	it('requires an explicit additional-payment action to navigate to top-up', async () => {
		const root = renderModal(
			insufficientFunds({ auto_topup_status: 'pending', auto_topup_payment_id: 'auto-1' })
		);
		await Promise.resolve();
		[...root.querySelectorAll('button')]
			.find((button) => button.textContent?.trim() === 'Make an additional top-up')
			?.click();
		await vi.waitFor(() =>
			expect(mocks.gotoMock).toHaveBeenCalledWith(expect.stringContaining('focus=topup'))
		);
		expect(mocks.reconcileTopup).not.toHaveBeenCalled();
	});

	it.each([0, 10000])(
		'explains spending plus holds and a new reserve for a cap of %i without offering top-up',
		async (cap) => {
			const root = renderModal({
				error: 'daily_cap_exceeded',
				daily_cap_kopeks: cap,
				daily_spent_kopeks: 2000,
				daily_reserved_kopeks: 7000,
				daily_reset_at: 1800000000,
				required_kopeks: 2000
			});
			await Promise.resolve();
			expect(root.querySelector('[role="dialog"][aria-label="Daily cap reached"]')).toBeTruthy();
			expect(root.querySelector('[data-testid="daily-reserved"]')?.textContent).toContain('70');
			expect(root.textContent).toContain('Reserve needed for this request');
			expect(root.textContent).toContain('Adding money does not raise the daily cap');
			expect(root.textContent).toContain('Resets at');
			expect(root.textContent).not.toContain('Top up balance');
		}
	);

	describe('paywall choice', () => {
		const PAID = { id: 'gpt-5', name: 'GPT 5', info: { meta: {} } };
		const FREE = {
			id: 'gpt-6-luna',
			name: 'GPT 6 Luna',
			info: { meta: { lead_magnet: { enabled: true } } }
		};
		const freeInfo = (input: number, output: number) => ({
			enabled: true,
			cycle_start: 1_790_000_000,
			cycle_end: 1_792_592_000,
			usage: {},
			quotas: {},
			remaining: { tokens_input: input, tokens_output: output },
			config_version: 1
		});
		const find = (root: HTMLElement, text: string) =>
			[...root.querySelectorAll('button')].find((button) => button.textContent?.trim() === text) as
				| HTMLButtonElement
				| undefined;

		it('puts top-up first and focused, and offers the free model as the second choice', async () => {
			mocks.getLeadMagnetInfo.mockResolvedValue(freeInfo(500, 500));
			const onContinueFree = vi.fn();
			const root = renderModal(insufficientFunds(), '/c/123', {
				models: [PAID, FREE],
				blockedModelId: 'gpt-5',
				onContinueFree
			});
			await vi.waitFor(() => expect(find(root, 'Continue for free')).toBeTruthy());

			const text = root.querySelector('[data-testid="paywall-text"]')?.textContent ?? '';
			expect(text).toContain('This model is paid.');
			expect(text).toContain('GPT 6 Luna will answer.');
			await vi.waitFor(() => expect(document.activeElement).toBe(find(root, 'Top up balance')));

			find(root, 'Continue for free')?.click();
			expect(onContinueFree).toHaveBeenCalledWith('gpt-6-luna');
			expect(mocks.trackFunnelEvent).toHaveBeenCalledWith('billing_paywall_free_click');
			expect(mocks.gotoMock).not.toHaveBeenCalled();
		});

		it('tracks the top-up click and still routes to the balance page', async () => {
			mocks.getLeadMagnetInfo.mockResolvedValue(freeInfo(500, 500));
			const root = renderModal(insufficientFunds(), '/c/123', {
				models: [PAID, FREE],
				blockedModelId: 'gpt-5',
				onContinueFree: vi.fn()
			});
			await vi.waitFor(() => expect(find(root, 'Continue for free')).toBeTruthy());
			find(root, 'Top up balance')?.click();
			await vi.waitFor(() => expect(mocks.gotoMock).toHaveBeenCalled());
			expect(mocks.trackFunnelEvent).toHaveBeenCalledWith('billing_paywall_topup_click');
			expect(mocks.gotoMock.mock.calls[0]?.[0]).toContain('focus=topup');
		});

		it('offers only payment when the paid model is blocked and the free limit is over', async () => {
			mocks.getLeadMagnetInfo.mockResolvedValue(freeInfo(0, 0));
			const root = renderModal(insufficientFunds(), '/c/123', {
				models: [PAID, FREE],
				blockedModelId: 'gpt-5',
				onContinueFree: vi.fn()
			});
			await vi.waitFor(() =>
				expect(root.querySelector('[data-testid="paywall-text"]')?.textContent).toContain(
					'the free limit is over'
				)
			);
			expect(root.querySelector('[data-testid="paywall-text"]')?.textContent).toContain(
				'Free limit renews'
			);
			expect(find(root, 'Continue for free')).toBeUndefined();
			expect(find(root, 'Top up balance')).toBeTruthy();
		});

		it('offers only payment when the free model itself is blocked', async () => {
			mocks.getLeadMagnetInfo.mockResolvedValue(freeInfo(0, 0));
			const root = renderModal(insufficientFunds(), '/c/123', {
				models: [PAID, FREE],
				blockedModelId: 'gpt-6-luna',
				onContinueFree: vi.fn()
			});
			expect(root.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe(
				'Free limit is over'
			);
			await vi.waitFor(() =>
				expect(root.querySelector('[data-testid="paywall-text"]')?.textContent).toContain(
					'To continue, top up your balance.'
				)
			);
			expect(find(root, 'Continue for free')).toBeUndefined();
		});

		it('offers only payment when the free limit cannot be loaded', async () => {
			mocks.getLeadMagnetInfo.mockResolvedValue(null);
			const root = renderModal(insufficientFunds(), '/c/123', {
				models: [PAID, FREE],
				blockedModelId: 'gpt-5',
				onContinueFree: vi.fn()
			});
			await vi.waitFor(() =>
				expect(root.querySelector('[data-testid="paywall-text"]')).toBeTruthy()
			);
			expect(find(root, 'Continue for free')).toBeUndefined();
		});

		it('never shows accounting jargon', async () => {
			mocks.getLeadMagnetInfo.mockResolvedValue(freeInfo(500, 500));
			const root = renderModal(insufficientFunds({ available_kopeks: 500 }), '/c/123', {
				models: [PAID, FREE],
				blockedModelId: 'gpt-5',
				onContinueFree: vi.fn()
			});
			await vi.waitFor(() => expect(find(root, 'Continue for free')).toBeTruthy());
			const text = root.querySelector('[data-testid="billing-blocked-modal"]')?.textContent ?? '';
			for (const word of ['Reserved', 'Shortfall', 'wallet', 'quota']) {
				expect(text.toLowerCase()).not.toContain(word.toLowerCase());
			}
		});
	});
});
