// @vitest-environment node
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { parse } from 'svelte/compiler';
import ts from 'typescript';
import { afterEach, expect, it, vi } from 'vitest';
import {
	getConfig,
	updateConfig,
	verifyConnection,
	getImageGenerationModels
} from '$lib/apis/images';
vi.mock('$lib/constants', () => ({ IMAGES_API_BASE_URL: '/api/v1/images' }));
import type { ImageConfig } from '$lib/apis/images';

const configuration = (): ImageConfig => ({
	ENABLE_IMAGE_GENERATION: true,
	ENABLE_IMAGE_PROMPT_GENERATION: false,
	ENABLE_IMAGE_EDIT: true,
	IMAGE_GENERATION_DEFAULT_MODEL: 'fixture',
	IMAGE_EDIT_DEFAULT_MODEL: 'fixture',
	IMAGE_CONNECTIONS: []
});
const deferred = <T>() => {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((done) => {
		resolve = done;
	});
	return { promise, resolve };
};

function component<T>(filename: string, context: object, expose: string): T {
	const source = readFileSync(`src/lib/components/admin/Settings/${filename}.svelte`, 'utf8');
	const script = parse(source).instance!;
	const parsed = ts.createSourceFile(
		filename,
		source.slice(script.content.start, script.content.end),
		ts.ScriptTarget.Latest,
		true
	);
	const body = parsed.statements
		.filter((s) => !ts.isImportDeclaration(s) && !ts.isLabeledStatement(s))
		.map((s) => s.getText(parsed).replace(/^export /, ''))
		.join('\n');
	return runInNewContext(
		ts.transpileModule(body + '\n' + expose, {
			compilerOptions: { target: ts.ScriptTarget.ES2022 }
		}).outputText,
		context
	) as T;
}

function settings() {
	let mount!: () => Promise<void>, destroy!: () => void;
	const dispatch = vi.fn();
	const context = {
		AbortController,
		structuredClone,
		createEventDispatcher: () => dispatch,
		getContext: () => ({}),
		$user: { role: 'admin' },
		$i18n: { t: (s: string) => s },
		localStorage: { token: 'fixture' },
		getConfig: vi.fn(async () => configuration()),
		updateConfig: vi.fn<[string, ImageConfig, AbortSignal], Promise<ImageConfig>>(
			async (_token, config) => config
		),
		getImageConnectionModels: vi.fn(async () => [{ id: 'fixture' }]),
		imageModels: { set: vi.fn() },
		backendConfig: { set: vi.fn() },
		getBackendConfig: vi.fn(async () => ({})),
		toast: { error: vi.fn(), success: vi.fn() },
		onMount: (fn: typeof mount) => {
			mount = fn;
		},
		onDestroy: (fn: typeof destroy) => {
			destroy = fn;
		}
	};
	const api = component<{
		saveHandler(): Promise<void>;
		loadConnectionModels(): Promise<void>;
		saveConnections(connections: ImageConfig['IMAGE_CONNECTIONS']): Promise<void>;
		draft(): ImageConfig | null;
		loading(): boolean;
		models(): { id: string }[];
	}>(
		'Images',
		context,
		'({saveHandler, loadConnectionModels, saveConnections, draft:()=>config, loading:()=>loading, models:()=>connectionModels})'
	);
	return { api, context, dispatch, mount, destroy };
}

afterEach(() => {
	vi.unstubAllGlobals();
	vi.clearAllTimers();
	vi.useRealTimers();
});

it('ignores saves before admin configuration loads and ignores late mount after destruction', async () => {
	const r = settings(),
		pending = deferred<ImageConfig>();
	await r.api.saveHandler();
	expect(r.context.updateConfig).not.toHaveBeenCalled();
	r.context.getConfig.mockReturnValueOnce(pending.promise);
	const loading = r.mount();
	r.destroy();
	pending.resolve(configuration());
	await loading;
	expect(r.api.draft()).toBeNull();
	expect(r.context.getImageConnectionModels).not.toHaveBeenCalled();
});

it('saves connection changes separately while preserving unsaved image settings', async () => {
	const r = settings(),
		pending = deferred<ImageConfig>();
	await r.mount();
	r.api.draft()!.ENABLE_IMAGE_EDIT = false;
	r.context.updateConfig.mockReturnValueOnce(pending.promise);
	const connections = [{ id: 'test' }];
	const saving = r.api.saveConnections(connections);
	await r.api.saveConnections([]);
	await r.api.saveHandler();
	expect(r.context.updateConfig).toHaveBeenCalledTimes(1);
	expect(r.context.updateConfig.mock.calls[0][1]).toEqual({
		...configuration(),
		IMAGE_CONNECTIONS: connections
	});
	pending.resolve({ ...configuration(), IMAGE_CONNECTIONS: connections });
	await saving;
	expect(r.api.draft()).toEqual({
		...configuration(),
		ENABLE_IMAGE_EDIT: false,
		IMAGE_CONNECTIONS: connections
	});
	expect(r.context.toast.success).toHaveBeenCalledOnce();
});

it('retains the draft on a failed save, then permits retry', async () => {
	const r = settings();
	await r.mount();
	r.api.draft()!.ENABLE_IMAGE_EDIT = false;
	r.context.updateConfig.mockRejectedValueOnce(new Error('refused'));
	await r.api.saveHandler();
	expect(r.context.toast.error).toHaveBeenCalledOnce();
	expect(r.api.loading()).toBe(false);
	expect(r.api.draft()?.ENABLE_IMAGE_EDIT).toBe(false);
	expect(r.dispatch).not.toHaveBeenCalled();
	await r.api.saveHandler();
	expect(r.dispatch).toHaveBeenCalledWith('save');
});

it('ignores a save response after destruction', async () => {
	const r = settings(),
		pending = deferred<ImageConfig>();
	await r.mount();
	r.context.updateConfig.mockReturnValueOnce(pending.promise);
	const saving = r.api.saveHandler();
	r.destroy();
	pending.resolve(configuration());
	await saving;
	expect(r.context.updateConfig.mock.calls[0][2].aborted).toBe(true);
	expect(r.context.backendConfig.set).not.toHaveBeenCalled();
	expect(r.context.imageModels.set).not.toHaveBeenCalled();
	expect(r.dispatch).not.toHaveBeenCalled();
});

it('keeps the newest list of connection models', async () => {
	const r = settings(),
		pending = deferred<{ id: string }[]>();
	r.context.getImageConnectionModels.mockReturnValueOnce(pending.promise);
	const old = r.api.loadConnectionModels();
	await r.api.loadConnectionModels();
	pending.resolve([{ id: 'old' }]);
	await old;
	expect(r.api.models()).toEqual([{ id: 'fixture' }]);
});

for (const field of ['headers', 'params', 'workflow', 'editWorkflow']) {
	it.each(['{', '[]', 'null', '42'])(
		`blocks invalid ${field} before verify and submit (%s)`,
		async (value) => {
			const submit = vi.fn(),
				verifyImageConnection = vi.fn();
			const api = component<{
				verifyHandler(): Promise<void>;
				submitHandler(): Promise<void>;
				loading(): boolean;
			}>(
				'Images/ImageConnectionModal',
				{
					onMount: vi.fn(),
					getContext: () => ({}),
					$i18n: { t: (s: string) => s },
					toast: { error: vi.fn() },
					submit,
					verifyImageConnection
				},
				`url='https://fixture.test'; ${field}=${JSON.stringify(value)}; onSubmit=submit; ({verifyHandler,submitHandler,loading:()=>loading})`
			);
			await api.verifyHandler();
			await api.submitHandler();
			expect(submit).not.toHaveBeenCalled();
			expect(verifyImageConnection).not.toHaveBeenCalled();
			expect(api.loading()).toBe(false);
		}
	);
}

function workflow() {
	class Input {
		value = 'workflow.json';
		files: { text(): Promise<string> }[] = [];
	}
	let destroy!: () => void;
	const error = vi.fn();
	const api = component<{
		uploadWorkflow(e: { currentTarget: Input }): Promise<void>;
		value(): string;
	}>(
		'Images/ComfyUIWorkflow',
		{
			getContext: () => ({}),
			$i18n: { t: (s: string) => s },
			toast: { error },
			HTMLInputElement: Input,
			onDestroy: (fn: typeof destroy) => {
				destroy = fn;
			}
		},
		"workflow='{}'; ({uploadWorkflow, value:()=>workflow})"
	);
	return { input: new Input(), destroy, api, error };
}
it.each(['empty', 'unreadable', 'invalid'])('preserves the workflow on %s upload', async (kind) => {
	const r = workflow();
	if (kind !== 'empty')
		r.input.files = [
			{
				text: async () => {
					if (kind === 'unreadable') throw new Error('read failed');
					return '[]';
				}
			}
		];
	await r.api.uploadWorkflow({ currentTarget: r.input });
	expect(r.api.value()).toBe('{}');
	expect(r.error).toHaveBeenCalledTimes(kind === 'empty' ? 0 : 1);
});
it.each(['replaced', 'destroyed'])('ignores a late %s workflow upload', async (kind) => {
	const r = workflow(),
		pending = deferred<string>();
	r.input.files = [{ text: () => pending.promise }];
	const saving = r.api.uploadWorkflow({ currentTarget: r.input });
	expect(r.input.value).toBe('');
	if (kind === 'destroyed') r.destroy();
	else {
		r.input.files = [{ text: async () => '{"current":{}}' }];
		await r.api.uploadWorkflow({ currentTarget: r.input });
	}
	pending.resolve('{"old":{}}');
	await saving;
	expect(r.api.value()).toBe(kind === 'destroyed' ? '{}' : '{"current":{}}');
});
for (const [name, request] of [
	['config', (signal: AbortSignal) => getConfig('fixture', signal)],
	[
		'update',
		(signal: AbortSignal) =>
			updateConfig(
				'fixture',
				{
					ENABLE_IMAGE_GENERATION: true,
					ENABLE_IMAGE_PROMPT_GENERATION: false,
					ENABLE_IMAGE_EDIT: true,
					IMAGE_GENERATION_DEFAULT_MODEL: 'fixture',
					IMAGE_EDIT_DEFAULT_MODEL: 'fixture',
					IMAGE_CONNECTIONS: []
				},
				signal
			)
	],
	[
		'verify',
		(signal: AbortSignal) =>
			verifyConnection(
				'fixture',
				{ engine: 'comfyui', url: 'https://example.test', key: '' },
				signal
			)
	],
	['models', (signal: AbortSignal) => getImageGenerationModels('fixture', signal)]
] as const) {
	it(`does not fetch an already cancelled image ${name} request`, async () => {
		const fetch = vi.fn();
		vi.stubGlobal('fetch', fetch);
		const c = new AbortController();
		c.abort();
		await expect(request(c.signal)).rejects.toMatchObject({ name: 'AbortError' });
		expect(fetch).not.toHaveBeenCalled();
	});
	it(`preserves non-JSON HTTP errors without a mutation retry (${name})`, async () => {
		const fetch = vi.fn(async () => new Response('refused', { status: 503 }));
		vi.stubGlobal('fetch', fetch);
		await expect(request(new AbortController().signal)).rejects.toThrow(
			'Image request failed (503).'
		);
		expect(fetch).toHaveBeenCalledTimes(1);
	});
}
it('keeps the image deadline through reading the response body and removes the abort listener', async () => {
	vi.useFakeTimers();
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string, options: RequestInit) => ({
			ok: true,
			json: () =>
				new Promise<never>((_, reject) =>
					options.signal?.addEventListener('abort', () => reject(options.signal?.reason), {
						once: true
					})
				)
		}))
	);
	const c = new AbortController(),
		remove = vi.spyOn(c.signal, 'removeEventListener');
	const result = getConfig('fixture', c.signal).catch((error: unknown) => error);
	await vi.advanceTimersByTimeAsync(60_000);
	expect(await result).toMatchObject({ name: 'TimeoutError' });
	expect(vi.getTimerCount()).toBe(0);
	expect(remove).toHaveBeenCalledTimes(1);
});
