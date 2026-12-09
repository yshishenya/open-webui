// @vitest-environment node
import { isDeepStrictEqual } from 'node:util';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { parse } from 'svelte/compiler';
import ts from 'typescript';
import { afterEach, expect, it, vi } from 'vitest';
import { getFunctions } from '$lib/apis/functions';
vi.mock('$lib/constants', () => ({ WEBUI_API_BASE_URL: '/api/v1' }));

afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
});
it.each(['network', 'JSON'])('rejects %s refusal instead of resolving null', async (kind) => {
	vi.stubGlobal(
		'fetch',
		vi.fn(async () => {
			if (kind === 'network') throw Error('network refused');
			return new Response('{');
		})
	);
	await expect(getFunctions('token')).rejects.toThrow();
});
it.each(['null', '{}', '"invalid"'])('rejects a non-list response: %s', async (body) => {
	vi.stubGlobal(
		'fetch',
		vi.fn(async () => new Response(body))
	);
	await expect(getFunctions('token')).rejects.toThrow();
});
it('preserves endpoint, authorization, bodyless GET and empty catalog', async () => {
	const fetch = vi.fn<[url: string, init: RequestInit], Promise<Response>>(
		async () => new Response('[]')
	);
	vi.stubGlobal('fetch', fetch);
	await expect(getFunctions()).resolves.toEqual([]);
	await getFunctions('token');
	expect(fetch.mock.calls[1][0]).toBe('/api/v1/functions/');
	expect(fetch.mock.calls[1][1].method).toBe('GET');
	expect(new Headers(fetch.mock.calls[1][1].headers).get('Authorization')).toBe('Bearer token');
	expect(fetch.mock.calls[1][1]).not.toHaveProperty('body');
});
it('supports prior abort without starting a request', async () => {
	const fetch = vi.fn(),
		controller = new AbortController();
	vi.stubGlobal('fetch', fetch);
	controller.abort(Error('cancelled'));
	await expect(getFunctions('token', controller.signal)).rejects.toThrow('cancelled');
	expect(fetch).not.toHaveBeenCalled();
});
it('keeps the shared deadline active during body consumption', async () => {
	vi.useFakeTimers();
	vi.stubGlobal(
		'fetch',
		vi.fn(async (_url: string, init: RequestInit) => ({
			ok: true,
			json: () =>
				new Promise((_resolve, reject) => {
					init.signal!.addEventListener('abort', () => reject(init.signal!.reason), { once: true });
				})
		}))
	);
	const pending = expect(getFunctions('token')).rejects.toThrow('timed out');
	await vi.advanceTimersByTimeAsync(60_000);
	await pending;
	expect(vi.getTimerCount()).toBe(0);
});

const modelEditor = 'src/lib/components/workspace/Models/ModelEditor.svelte';
const consumers = [modelEditor, 'src/lib/components/chat/Controls/Valves.svelte'];
const componentScript = (file: string): ts.SourceFile => {
	const source = readFileSync(`${process.env.CATALOG_SOURCE_ROOT ?? '.'}/${file}`, 'utf8');
	const script = parse(source).instance?.content;
	if (!script) throw new Error(`Missing instance script: ${file}`);
	return ts.createSourceFile(
		'consumer.ts',
		source.slice(script.start, script.end),
		ts.ScriptTarget.Latest,
		true
	);
};
const statement = (file: string): string => {
	const ast = componentScript(file);
	let found = '';
	const visit = (node: ts.Node): void => {
		if (
			ts.isExpressionStatement(node) &&
			/^(?:await |functions\.set\().*?getFunctions\(/s.test(node.getText(ast))
		) {
			found = node.getText(ast);
			return;
		}
		ts.forEachChild(node, visit);
	};
	visit(ast);
	if (!found) throw Error(`Missing catalog statement: ${file}`);
	return found;
};
it.each(consumers)('contains catalog refusal and preserves cached state in %s', async (file) => {
	const set = vi.fn(),
		error = vi.fn(),
		abort = new AbortController();
	const context = {
		functions: { set },
		$functions: [{ id: 'cached' }],
		getFunctions: async () => {
			throw Error('private error');
		},
		localStorage: { token: 'token' },
		toast: { error },
		$i18n: { t: (key: string) => key },
		voicesAbort: abort
	};
	const code = ts.transpileModule(`(async () => { ${statement(file)} })()`, {
		compilerOptions: { target: ts.ScriptTarget.ES2022 }
	}).outputText;
	await expect(runInNewContext(code, context) as Promise<unknown>).resolves.toBeUndefined();
	expect(set).not.toHaveBeenCalled();
	expect(error).toHaveBeenCalledTimes(1);
	expect(error.mock.calls[0][0]).not.toContain('private');
});
it.each(consumers)('publishes an accepted catalog in %s', async (file) => {
	const set = vi.fn(),
		error = vi.fn(),
		items = [{ id: 'accepted' }];
	const context = {
		functions: { set },
		$functions: null,
		getFunctions: async () => items,
		localStorage: { token: 'token' },
		toast: { error },
		$i18n: { t: (key: string) => key },
		voicesAbort: new AbortController()
	};
	const code = ts.transpileModule(`(async () => { ${statement(file)} })()`, {
		compilerOptions: { target: ts.ScriptTarget.ES2022 }
	}).outputText;
	await runInNewContext(code, context);
	expect(set).toHaveBeenCalledWith(items);
	expect(error).not.toHaveBeenCalled();
});

it('ignores a late model-editor catalog after its existing lifetime is cancelled', async () => {
	const set = vi.fn(),
		error = vi.fn(),
		controller = new AbortController();
	const context = {
		functions: { set },
		voicesAbort: controller,
		localStorage: { token: 'token' },
		getFunctions: async () => {
			controller.abort();
			return [];
		},
		toast: { error },
		$i18n: { t: (key: string) => key }
	};
	const code = ts.transpileModule(`(async () => { ${statement(modelEditor)} })()`, {
		compilerOptions: { target: ts.ScriptTarget.ES2022 }
	}).outputText;
	await runInNewContext(code, context);
	expect(set).not.toHaveBeenCalled();
	expect(error).not.toHaveBeenCalled();
});

const invoke = (
	file: string,
	names: string[],
	call: string,
	context: Record<string, unknown>
): Promise<unknown> => {
	const ast = componentScript(file);
	const declarations = ast.statements
		.filter(ts.isVariableStatement)
		.flatMap((s) => [...s.declarationList.declarations]);
	const source = names
		.map((name) => {
			const declaration = declarations.find((d) => d.name.getText(ast) === name);
			if (!declaration) throw new Error(`Missing ${name} in ${file}`);
			return `const ${declaration.getText(ast)};`;
		})
		.join('\n');
	return runInNewContext(
		ts.transpileModule(source + '\n' + call, {
			compilerOptions: { target: ts.ScriptTarget.ES2022 }
		}).outputText,
		context
	);
};

it.each(['accepted', 'refused'])(
	'handles a catalog response (%s) while applying chat defaults',
	async (result) => {
		const items = [{ id: 'accepted' }];
		let published: typeof items | null = null;
		const set = vi.fn((next: typeof items) => {
				published = next;
			}),
			error = vi.fn();
		const catalog = vi.fn().mockResolvedValue(items);
		if (result === 'refused') catalog.mockRejectedValue(new Error('private error'));
		const pending = invoke(
			'src/lib/components/chat/Chat.svelte',
			['setDefaults'],
			'setDefaults()',
			{
				atSelectedModel: null,
				selectedModels: [],
				$chatId: '',
				chatLoadController: new AbortController(),
				settingDefaults: null,
				$tools: [],
				$skills: [],
				$models: [],
				get $functions() {
					return published;
				},
				equal: isDeepStrictEqual,
				functions: { set },
				getFunctions: catalog,
				localStorage: { token: 'token' },
				toast: { error },
				$i18n: { t: (key: string) => key }
			}
		);
		await expect(pending).resolves.toBeUndefined();
		expect(catalog).toHaveBeenCalledOnce();
		if (result === 'accepted') {
			expect(set).toHaveBeenCalledWith(items);
			expect(error).not.toHaveBeenCalled();
		} else {
			expect(set).not.toHaveBeenCalled();
			expect(error).toHaveBeenCalledOnce();
			expect(error.mock.calls[0][0]).not.toContain('private');
		}
	}
);

it.each([
	['create', 'accepted'],
	['edit', 'accepted'],
	['create', 'refused'],
	['edit', 'refused']
])('retains the successful %s result with a catalog refresh (%s)', async (action, result) => {
	const data = { id: 'saved', name: 'Saved', meta: {}, content: '', commit_message: null };
	const items = [{ id: data.id }];
	const set = vi.fn(),
		error = vi.fn();
	const catalog = vi.fn().mockResolvedValue(items);
	if (result === 'refused') catalog.mockRejectedValue(new Error('private error'));
	const create = vi.fn().mockResolvedValue(data),
		update = vi.fn().mockResolvedValue(data);
	const context = {
		editor: { edit: action === 'edit', func: data },
		alive: true,
		refreshVersion: 0,
		controller: new AbortController(),
		data,
		createNewFunction: create,
		updateFunctionById: update,
		extractFrontmatter: () => ({}),
		compareVersion: () => false,
		WEBUI_VERSION: 'test',
		getFunctionList: async () => items,
		functions: [],
		_functions: { set },
		getModels: async () => [],
		models: { set: vi.fn() },
		getFunctions: catalog,
		localStorage: { token: 'token' },
		toast: { error, success: vi.fn() },
		$i18n: { t: (key: string) => key }
	};
	await expect(
		invoke(
			'src/lib/components/admin/Functions.svelte',
			['reloadEditorFunctions', 'saveHandler'],
			'saveHandler(data)',
			context
		)
	).resolves.toBe(data);
	expect(action === 'edit' ? update : create).toHaveBeenCalledOnce();
	expect(catalog).toHaveBeenCalledOnce();
	if (action === 'create') expect(context.editor).toBeNull();
	else expect(context.editor.func.id).toBe(data.id);
	if (result === 'accepted') {
		expect(set).toHaveBeenCalledWith(items);
		expect(error).not.toHaveBeenCalled();
	} else {
		expect(set).not.toHaveBeenCalled();
		expect(error).toHaveBeenCalledOnce();
		expect(error.mock.calls[0][0]).not.toContain('private');
	}
});
