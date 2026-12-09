// @vitest-environment node
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { parse } from 'svelte/compiler';
import ts from 'typescript';
import { expect, it, vi } from 'vitest';

const source = readFileSync('src/routes/+layout.svelte', 'utf8');
const instance = parse(source).instance!;
const ast = ts.createSourceFile(
	'layout.js',
	source.slice(instance.content.start, instance.content.end),
	ts.ScriptTarget.Latest,
	true
);
function callback(name: string): string {
	for (const node of ast.statements)
		if (
			ts.isExpressionStatement(node) &&
			ts.isCallExpression(node.expression) &&
			node.expression.expression.getText(ast) === name
		)
			return node.expression.arguments[0].getText(ast);
	throw new Error('Missing actual ' + name);
}
it.each(['resolve', 'reject', 'pending tether'] as const)(
	'root teardown releases bootstrap resources with %s',
	async (mode) => {
		let resolve!: (value: object) => void, reject!: (error: Error) => void;
		const waiting = new Promise<object>((yes, no) => {
			resolve = yes;
			reject = no;
		});
		const stopTether = vi.fn();
		let finishTether!: (cleanup: () => void) => void;
		const initializeTether = vi.fn(() =>
			mode === 'pending tether'
				? new Promise<() => void>((resolve) => {
						finishTether = resolve;
					})
				: Promise.resolve(stopTether)
		);
		const originalFetch = vi.fn(async () => ({ status: 200 }));
		const window = {
			fetch: originalFetch,
			innerWidth: 1000,
			addEventListener: vi.fn(),
			removeEventListener: vi.fn()
		};
		const document = {
			visibilityState: 'hidden',
			addEventListener: vi.fn(),
			removeEventListener: vi.fn()
		};
		const unsubscribe = vi.fn(),
			set = vi.fn();
		const context = {
			rootDestroyed: false,
			rootCleanups: [] as (() => void)[],
			window,
			document,
			localStorage: { locale: 'en' },
			$user: null,
			$socket: null,
			$page: { url: new URL('https://fixture.test/c/one') },
			BroadcastChannel: undefined,
			bc: null,
			tokenTimer: null,
			BREAKPOINT: 768,
			windowMessageEventHandler: vi.fn(),
			storageEventHandler: vi.fn(),
			initializeTether,
			stopTether: () => {},
			theme: { set },
			mobile: { set },
			user: { subscribe: () => unsubscribe },
			clearDisconnectToastTimer: vi.fn(),
			initI18n: vi.fn(),
			isPublicMarketingRoute: () => false,
			getBackendConfig: vi.fn(() => waiting),
			config: { set },
			WEBUI_NAME: { set },
			chatEventHandler: vi.fn(),
			channelEventHandler: vi.fn(),
			console: { log: vi.fn(), error: vi.fn() },
			clearInterval: vi.fn()
		};
		const api = runInNewContext(
			`({mount:${callback('onMount')},destroy:${callback('onDestroy')}})`,
			context
		) as { mount: () => Promise<void>; destroy: () => void };
		const pending = api.mount();
		expect(initializeTether).toHaveBeenCalledOnce();
		if (mode === 'pending tether') {
			api.destroy();
			finishTether(stopTether);
			await pending;
			expect(stopTether).toHaveBeenCalledOnce();
			expect(window.fetch).toBe(originalFetch);
			expect(window.addEventListener.mock.calls.map(([name]) => name)).toEqual([
				'vite:preloadError'
			]);
			expect(window.removeEventListener.mock.calls).toEqual(window.addEventListener.mock.calls);
			expect(document.addEventListener).not.toHaveBeenCalled();
			expect(context.getBackendConfig).not.toHaveBeenCalled();
			return;
		}
		await vi.waitFor(() => expect(context.getBackendConfig).toHaveBeenCalledOnce());
		expect(window.fetch).not.toBe(originalFetch);
		expect(window.addEventListener.mock.calls.map(([name]) => name)).toEqual([
			'vite:preloadError',
			'message',
			'storage',
			'pagehide',
			'pageshow',
			'resize',
			'beforeunload'
		]);
		expect(document.addEventListener.mock.calls.map(([name]) => name)).toEqual([
			'touchstart',
			'touchmove',
			'touchend',
			'visibilitychange'
		]);
		api.destroy();
		expect(window.fetch).toBe(originalFetch);
		expect(unsubscribe).toHaveBeenCalledOnce();
		expect(stopTether).toHaveBeenCalledOnce();
		expect(window.removeEventListener.mock.calls).toEqual(
			window.addEventListener.mock.calls.toReversed()
		);
		expect(document.removeEventListener.mock.calls).toEqual(
			document.addEventListener.mock.calls.toReversed()
		);
		set.mockClear();
		if (mode === 'resolve') resolve({ name: 'late' });
		else reject(new Error('late'));
		await expect(pending).resolves.toBeUndefined();
		expect(set).not.toHaveBeenCalled();
	}
);
