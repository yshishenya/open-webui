// @vitest-environment jsdom
import { createInstance } from 'i18next';
import { mount, tick, unmount } from 'svelte';
import { get, writable } from 'svelte/store';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { config, machines, mobile, selectedMachineId, showTabs, user } from '$lib/stores';
import { clearChatViews } from '$lib/stores/chatViewStates';
import { machineRequest } from '$lib/apis/machines';
import { DEFAULT_PERMISSIONS } from '$lib/constants/permissions';
import Harness from './fixtures/ChatControlsPaneHarness.svelte';

vi.mock('$lib/apis/machines', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/apis/machines')>()),
	machineRequest: vi.fn().mockResolvedValue({ features: { terminal: true } })
}));
vi.mock('$app/navigation', () => ({ beforeNavigate: vi.fn(), pushState: vi.fn() }));
vi.mock('$app/stores', () => ({
	page: writable({ url: new URL('http://localhost/'), state: {} }),
	navigating: writable(null)
}));

// Mount the real tabs, split layout and drawer; leave their content views out of this test.
vi.mock('$lib/components/chat/Tabs/ChatTab.svelte', () => ({ default: () => {} }));
vi.mock('$lib/components/chat/Tabs/Page.svelte', () => ({ default: () => {} }));
vi.mock('$lib/components/chat/Tabs/Knowledge.svelte', () => ({ default: () => {} }));
vi.mock('$lib/components/chat/Tabs/Embeds.svelte', () => ({ default: () => {} }));
vi.mock('$lib/components/chat/Tabs/VoiceNote.svelte', () => ({ default: () => {} }));
vi.mock('$lib/components/chat/Tabs/Browser.svelte', () => ({ default: () => {} }));
vi.mock('$lib/components/chat/Tabs/Desktop.svelte', () => ({ default: () => {} }));
vi.mock('$lib/components/chat/Tabs/QuickOpen.svelte', () => ({ default: () => {} }));
vi.mock('$lib/components/chat/Tabs/GitBar.svelte', () => ({ default: () => {} }));
vi.mock('$lib/components/chat/Tabs/UntitledFile.svelte', () => ({ default: () => {} }));
vi.mock('$lib/components/chat/XTerminal.svelte', () => ({ default: () => {} }));
vi.mock('$lib/components/chat/MessageInput/CallPanel.svelte', () => ({ default: () => {} }));
vi.mock('$lib/components/chat/Artifacts.svelte', () => ({ default: () => {} }));
vi.mock('$lib/components/chat/PyodideFileNav.svelte', () => ({ default: () => {} }));
vi.mock('$lib/components/chat/FileNav.svelte', () => ({ default: () => {} }));
vi.mock('$lib/components/chat/Overview.svelte', () => ({ default: () => {} }));
vi.mock('$lib/components/comments/CommentsPanel.svelte', () => ({ default: () => {} }));

let viewport: EventTarget & { matches: boolean };
let target: HTMLDivElement;
let component: { openArtifacts: () => void } | undefined;
const originalScroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');

beforeEach(() => {
	clearChatViews();
	mobile.set(false);
	showTabs.set(false);
	selectedMachineId.set(null);
	machines.set([{ id: 'machine-1', url: 'http://machine.test', name: 'Notebook machine' }]);
	config.set({
		status: true,
		name: 'Test',
		version: 'test',
		default_locale: 'en',
		oauth: { providers: {} },
		telegram: { enabled: false, bot_username: '' },
		features: {
			auth: true,
			auth_trusted_header: false,
			enable_signup: false,
			enable_signup_password_confirmation: false,
			enable_login_form: true,
			enable_ldap: false,
			enable_websocket: false,
			enable_billing_subscriptions: false,
			enable_tool_servers: true
		}
	});
	user.set({
		id: 'user',
		name: 'Tester',
		email: 'tester@example.test',
		role: 'user',
		profile_image_url: '',
		permissions: structuredClone(DEFAULT_PERMISSIONS)
	});
	viewport = Object.assign(new EventTarget(), { matches: true });
	vi.stubGlobal('matchMedia', (query: string) =>
		query === '(min-width: 768px)' ? viewport : { matches: query.includes('reduced-motion') }
	);
	Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
		value: vi.fn(),
		configurable: true
	});
	target = document.createElement('div');
	document.body.append(target);
});

afterEach(async () => {
	if (component) await unmount(component);
	component = undefined;
	target.remove();
	clearChatViews();
	if (originalScroll)
		Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', originalScroll);
	else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});

async function mountTabs(): Promise<{ openArtifacts: () => void }> {
	const i18n = createInstance();
	await i18n.init({ lng: 'en', resources: {}, initImmediate: false });
	component = mount(Harness, { target, context: new Map([['i18n', writable(i18n)]]) });
	await vi.waitFor(() =>
		expect(target.querySelector('[role="tab"][aria-label="Test chat"]')).toBeTruthy()
	);
	return component;
}

async function resize(desktop: boolean): Promise<void> {
	viewport.matches = desktop;
	mobile.set(!desktop);
	viewport.dispatchEvent(Object.assign(new Event('change'), { matches: desktop }));
	await tick();
}

const drawer = () => document.querySelector('[role="dialog"][aria-label="Tabs"]');

it('parks the main-only desktop panel on mobile and restores the same panel and draft', async () => {
	await mountTabs();
	const panel = target.querySelector('#controls-container');
	const input = target.querySelector('input')!;
	input.value = 'unfinished draft';
	showTabs.set(true);
	await tick();
	await resize(false);
	expect(get(showTabs)).toBe(false);
	expect(drawer()).toBeNull();
	expect(panel?.classList.contains('hidden')).toBe(true);
	expect(target.querySelector('#chat-container')?.getAttribute('data-full-width')).toBe('false');
	await resize(true);
	expect(target.querySelector('#chat-container')?.getAttribute('data-full-width')).toBe('true');
	expect(target.querySelector('#controls-container')).toBe(panel);
	expect(panel?.classList.contains('hidden')).toBe(false);
	expect(target.querySelector('input')?.value).toBe('unfinished draft');
});

it('moves an open artifact from a desktop split into the drawer and back without remounting its panel', async () => {
	const harness = await mountTabs();
	harness.openArtifacts();
	const artifact = await vi.waitFor(() => {
		const view = target.querySelector<HTMLElement>('[role="tabpanel"]');
		expect(view).toBeTruthy();
		expect(target.querySelector('[aria-label="Split screen"]')?.getAttribute('aria-pressed')).toBe(
			'true'
		);
		return view!;
	});
	const divider = () => target.querySelector('[role="separator"][aria-label="Resize panels"]');
	const initialWidth = Number(divider()?.getAttribute('aria-valuenow'));
	expect(initialWidth).toBeGreaterThan(0);
	divider()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
	await tick();
	expect(Number(divider()?.getAttribute('aria-valuenow'))).toBe(initialWidth + 5);
	await resize(false);
	await vi.waitFor(() => expect(drawer()?.contains(artifact)).toBe(true));
	drawer()?.querySelector<HTMLButtonElement>('[aria-label="Hide tabs"]')?.click();
	await vi.waitFor(() => expect(drawer()).toBeNull());
	expect(get(showTabs)).toBe(false);
	expect(target.contains(artifact)).toBe(true);
	selectedMachineId.set('machine-1');
	await vi.waitFor(() =>
		expect(machineRequest).toHaveBeenCalledWith(
			expect.objectContaining({ selector: 'machine-1' }),
			'/api/config'
		)
	);
	expect(get(showTabs)).toBe(false);
	await resize(true);
	await vi.waitFor(() =>
		expect(target.querySelector('[aria-label="Split screen"]')?.getAttribute('aria-pressed')).toBe(
			'true'
		)
	);
	expect(Number(divider()?.getAttribute('aria-valuenow'))).toBe(initialWidth + 5);
	expect(target.querySelector('[role="tabpanel"]')).toBe(artifact);
	expect(artifact.closest('#controls-container')?.classList.contains('hidden')).toBe(false);
});
