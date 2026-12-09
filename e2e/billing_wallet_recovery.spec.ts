import { expect, test } from './helpers/billing-ui-local-auth';

const lowBalanceResponse = {
	balance_topup_kopeks: 0,
	balance_included_kopeks: 0,
	included_expires_at: null,
	max_reply_cost_kopeks: null,
	daily_cap_kopeks: null,
	daily_spent_kopeks: 0,
	auto_topup_enabled: false,
	auto_topup_threshold_kopeks: 5000,
	auto_topup_amount_kopeks: 50000,
	auto_topup_fail_count: 0,
	auto_topup_last_failed_at: null,
	currency: 'RUB'
};

const leadMagnetInfoResponse = {
	enabled: true,
	cycle_start: 1710000000,
	cycle_end: 1712592000,
	usage: {
		tokens_input: 0,
		tokens_output: 0,
		images: 0,
		tts_seconds: 0,
		stt_seconds: 0
	},
	quotas: {
		tokens_input: 5000,
		tokens_output: 3000,
		images: 0,
		tts_seconds: 0,
		stt_seconds: 0
	},
	remaining: {
		tokens_input: 5000,
		tokens_output: 3000,
		images: 0,
		tts_seconds: 0,
		stt_seconds: 0
	},
	config_version: 1
};

const leadMagnetModelsResponse = {
	data: [
		{
			id: 'free-model-1',
			name: 'Free Model',
			info: { meta: { lead_magnet: true } }
		}
	]
};

const paidOnlyModelsResponse = {
	data: [
		{
			id: 'paid-model-1',
			name: 'Paid Model',
			info: { meta: { lead_magnet: false } }
		}
	]
};

test.describe('Billing wallet recovery (smoke)', () => {
	test.beforeEach(async ({ page }) => {
		await page.addInitScript(() => {
			localStorage.setItem('locale', 'en-US');
			localStorage.setItem('settings', JSON.stringify({ showChangelog: false }));
		});
		await page.route('**/api/v1/users/user/settings', (route) =>
			route.fulfill({ json: { ui: { showChangelog: false } } })
		);
		await page.route('**/api/v1/billing/summary?*', (route) =>
			route.fulfill({
				json: { currency: 'RUB', topup_kopeks: 19900, spent_kopeks: 500, refund_kopeks: 0 }
			})
		);
		await page.route('**/api/v1/billing/refunds?*', (route) =>
			route.fulfill({ json: { items: [], total: 0 } })
		);
		await page.route('**/api/v1/billing/public/pricing-config', (route) =>
			route.fulfill({ json: { topup_amounts_rub: [500, 1000, 2000] } })
		);
		await page.route('**/api/v1/billing/topup/reconcile', (route) =>
			route.fulfill({ json: { credited: false, provider_status: 'pending' } })
		);

		await page.route('**/api/v1/legal/status', async (route) => {
			await route.fulfill({
				json: {
					needs_accept: false,
					docs: [
						{
							key: 'terms_offer',
							required: true,
							title: 'Terms',
							version: '2026-02-05',
							accepted_version: '2026-02-05',
							url: '/legal/terms'
						},
						{
							key: 'privacy_policy',
							required: true,
							title: 'Privacy',
							version: '2026-02-05',
							accepted_version: '2026-02-05',
							url: '/legal/privacy'
						}
					],
					accepted: {
						terms_offer: '2026-02-05',
						privacy_policy: '2026-02-05'
					}
				}
			});
		});

		await page.route('**/api/models**', async (route) => {
			await route.fulfill({ json: paidOnlyModelsResponse });
		});

		await page.route('**/api/v1/billing/balance', async (route) => {
			await route.fulfill({ json: lowBalanceResponse });
		});
		await page.route('**/api/v1/billing/lead-magnet', async (route) => {
			await route.fulfill({ json: leadMagnetInfoResponse });
		});
		await page.route('**/api/v1/billing/ledger*', async (route) => {
			await route.fulfill({ json: [] });
		});
		await page.route('**/api/v1/billing/usage-events*', async (route) => {
			await route.fulfill({ json: [] });
		});
		await page.route('**/api/v1/users/user/info', async (route) => {
			await route.fulfill({ json: { billing_contact_email: '', billing_contact_phone: '' } });
		});
		await page.route('**/api/v1/billing/topup', async (route) => {
			await route.fulfill({
				json: {
					payment_id: 'pay_1',
					status: 'pending',
					confirmation_url: '/billing/balance?topup=1'
				}
			});
		});
	});

	test('keeps free usage available without payment urgency', async ({ page }) => {
		await page.route('**/api/models**', async (route) => {
			await route.fulfill({ json: leadMagnetModelsResponse });
		});

		await page.goto('/billing/balance');

		const whatsNewDialog = page.getByRole('dialog').filter({ hasText: "What's New" });
		const whatsNewCloseButton = whatsNewDialog.getByRole('button', { name: 'Close' });
		if ((await whatsNewCloseButton.count()) > 0) {
			await whatsNewCloseButton.first().click();
		}

		await expect(page.getByRole('heading', { name: 'Balance and spending' })).toBeVisible();
		await expect(page.getByText('Low balance')).toHaveCount(0);
		await expect(page.getByTestId('wallet-low-balance-hint')).toHaveCount(0);
		await expect(page.getByTestId('topup-proceed')).toBeDisabled();
		await expect(page.locator('[data-testid="topup-preset"][aria-pressed="true"]')).toHaveCount(0);
		const heroHeading = page.getByRole('heading', { name: 'Balance and spending' });
		const heroRow = heroHeading.locator('xpath=../../..');
		await expect(
			heroRow.getByRole('button', { name: 'Top up balance', exact: true })
		).toBeVisible();

		const leadMagnetSection = page.getByTestId('lead-magnet-section');
		await expect(leadMagnetSection.getByText('Free usage', { exact: true })).toBeVisible();

		await expect(page.getByTestId('wallet-low-balance-hint-topup')).toHaveCount(0);
	});

	test('keeps free-limit details collapsed until disclosed', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await page.route('**/api/models**', async (route) => {
			await route.fulfill({ json: leadMagnetModelsResponse });
		});

		await page.goto('/billing/balance');

		const leadMagnetSection = page.getByTestId('lead-magnet-section');
		const limitsButton = leadMagnetSection.locator('button[aria-controls="free-limit-details"]');
		await expect(limitsButton).toHaveAttribute('aria-expanded', 'false');
		await expect(leadMagnetSection.locator('#free-limit-details')).toHaveCount(0);
		await expect(page.getByTestId('topup-proceed')).toBeVisible();
		await expect(page.getByTestId('topup-proceed')).toBeDisabled();

		const hasHorizontalOverflow = await page.evaluate(
			() => document.documentElement.scrollWidth > document.documentElement.clientWidth
		);
		expect(hasHorizontalOverflow).toBe(false);

		await limitsButton.press('Enter');
		await expect(limitsButton).toHaveAttribute('aria-expanded', 'true');
		await expect(leadMagnetSection.locator('#free-limit-details')).toBeVisible();
		await expect(leadMagnetSection.getByText('Input', { exact: true })).toBeVisible();
		await expect(
			leadMagnetSection.getByRole('button', { name: 'Models included (1)', exact: true })
		).toBeVisible();
	});

	test('shows low-balance top-up hint when free models are unavailable and keeps topup wiring', async ({
		page
	}) => {
		await page.goto('/billing/balance');

		await expect(page.getByText('Low balance')).toBeVisible();
		await expect(page.getByTestId('wallet-low-balance-hint-topup')).toBeVisible();
		await expect(page.getByTestId('wallet-low-balance-hint-free')).toHaveCount(0);
		await expect(page.getByTestId('wallet-low-balance-free-limit-link')).toHaveCount(0);

		const topupSection = page.locator('#topup-section');
		const topupRequest = page.waitForRequest('**/api/v1/billing/topup');
		await topupSection.getByTestId('topup-preset').first().click();
		await topupSection.getByTestId('topup-proceed').click();

		const request = await topupRequest;
		const body = JSON.parse(request.postData() ?? '{}');
		expect(body).toHaveProperty('amount_kopeks');
		expect(body).toHaveProperty('return_url');
		const returnUrl = new URL(String(body.return_url));
		expect(['http:', 'https:']).toContain(returnUrl.protocol);
		expect(returnUrl.origin).toBe(new URL(page.url()).origin);
		expect(returnUrl.pathname.endsWith('/billing/balance')).toBeTruthy();
		expect(returnUrl.searchParams.get('topup_return')).toBe('1');
		expect(returnUrl.hash).toBe('');

		await expect(page).toHaveURL(/\/billing\/balance\?topup=1/);
	});
});
