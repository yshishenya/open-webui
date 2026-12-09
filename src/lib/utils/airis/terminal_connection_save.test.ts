import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { parse } from 'svelte/compiler';
import ts from 'typescript';
import { afterEach, expect, it, vi } from 'vitest';
import {
	detectTerminalServerType,
	getMachineConnections,
	getTerminalServerConnections,
	setMachineConnections,
	setTerminalServerConnections,
	verifyTerminalServerConnection
} from '$lib/apis/configs';
import { getTerminalConfig } from '$lib/apis/terminal';

vi.mock('$lib/constants', () => ({ WEBUI_BASE_URL: '', WEBUI_API_BASE_URL: '/api/v1' }));
vi.mock('$lib/stores', async () => ({
	config: (await import('svelte/store')).readable({ features: { enable_tool_servers: true } })
}));

const machine = { id: 'lab:1', url: 'https://test.invalid', name: 'Lab', enabled: true };
type Machine = typeof machine & { ssh?: object; key?: string };

afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

function admin(installed: Machine[] = []) {
	const source = readFileSync('src/lib/components/admin/Settings/Integrations.svelte', 'utf8');
	const { start, end } = parse(source).instance!.content;
	const ast = ts.createSourceFile(
		'admin.ts',
		source.slice(start, end),
		ts.ScriptTarget.Latest,
		true
	);
	const statements = ast.statements.filter(
		(node) =>
			!ts.isImportDeclaration(node) &&
			!ts.isLabeledStatement(node) &&
			!(
				ts.isVariableStatement(node) &&
				node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
			)
	);
	const save = vi.fn(async (_token: string, body: { MACHINE_CONNECTIONS: Machine[] }) => body);
	const machines = { set: vi.fn() };
	const direct = { url: 'https://direct.invalid' };
	const terminalServers = {
		update: vi.fn((update: (current: object[]) => object[]) => update([direct, { id: 'stale' }]))
	};
	const context = {
		getContext: () => ({}),
		onDestroy: vi.fn(),
		onMount: vi.fn(),
		AbortController,
		$i18n: { t: (text: string) => text },
		toast: { success: vi.fn(), error: vi.fn() },
		localStorage: { token: 'session' },
		WEBUI_API_BASE_URL: '/api/v1',
		config: { set: vi.fn() },
		getBackendConfig: async () => ({}),
		machines,
		terminalServers,
		setMachineConnections: save,
		getMachines: async () => [machine],
		getMachineConnections: async () => ({ MACHINE_CONNECTIONS: installed })
	};
	const code =
		statements.map((node) => node.getText(ast)).join('\n') +
		'\n({ submitMachine, deleteMachine, toggleMachine, set: (list, edited) => { machineConnections = list; editingMachine = edited; }, read: () => machineConnections })';
	const api = runInNewContext(
		ts.transpileModule(code, {
			compilerOptions: { target: ts.ScriptTarget.ES2022 }
		}).outputText,
		context
	) as {
		submitMachine: (machine: Machine) => Promise<void>;
		deleteMachine: () => Promise<void>;
		toggleMachine: (machine: Machine) => Promise<void>;
		set: (list: Machine[] | null, edited?: Machine) => void;
		read: () => Machine[] | null;
	};
	return { api, save, machines, terminalServers, direct };
}

it('publishes the confirmed machine config and internal proxy URL to both stores', async () => {
	const r = admin();
	r.api.set([]);
	await r.api.submitMachine(machine);
	expect(r.save).toHaveBeenCalledWith('session', { MACHINE_CONNECTIONS: [machine] });
	expect(r.api.read()).toEqual([machine]);
	const entry = { ...machine, key: 'session', url: '/api/v1/machines/lab%3A1' };
	expect(r.machines.set).toHaveBeenCalledWith([entry]);
	expect(r.terminalServers.update.mock.results[0].value).toEqual([r.direct, entry]);
});

it.each(['add', 'edit', 'delete', 'toggle'])(
	'retains the confirmed list after a failed %s',
	async (op) => {
		const r = admin();
		r.api.set([machine], op === 'add' ? undefined : machine);
		r.save.mockRejectedValueOnce(new Error('rejected'));
		if (op === 'toggle') await r.api.toggleMachine(machine);
		else
			await expect(
				op === 'delete' ? r.api.deleteMachine() : r.api.submitMachine({ ...machine, name: 'New' })
			).rejects.toThrow('rejected');
		expect(r.api.read()).toEqual([machine]);
		expect(r.machines.set).not.toHaveBeenCalled();
	}
);

it('does not write a replacement list after a failed config load', async () => {
	const r = admin();
	r.api.set(null);
	await expect(r.api.submitMachine(machine)).rejects.toThrow();
	expect(r.save).not.toHaveBeenCalled();
});

it('loads, saves and verifies through v0.14 endpoints for existing callers', async () => {
	const fetcher = vi.fn<[string, RequestInit], Promise<Response>>(async (url) =>
		Response.json(
			url.endsWith('/verify')
				? { status: true, type: 'terminal' }
				: { MACHINE_CONNECTIONS: [machine] }
		)
	);
	vi.stubGlobal('fetch', fetcher);
	const config = await getTerminalServerConnections('session');
	expect(config).toEqual({ TERMINAL_SERVER_CONNECTIONS: [machine] });
	expect(await setTerminalServerConnections('session', config)).toEqual(config);
	expect(await verifyTerminalServerConnection('session', machine)).toEqual({
		status: true,
		type: 'terminal'
	});
	expect(fetcher.mock.calls.map(([url, options]) => [url, options.method])).toEqual([
		['/api/v1/configs/machines', 'GET'],
		['/api/v1/configs/machines', 'POST'],
		['/api/v1/configs/machines/verify', 'POST']
	]);
	expect(JSON.parse(String(fetcher.mock.calls[1][1].body))).toEqual({
		MACHINE_CONNECTIONS: [machine]
	});
});

it('rejects a malformed list and does not retry an unsuccessful save', async () => {
	const fetcher = vi
		.fn()
		.mockResolvedValueOnce(Response.json({}))
		.mockRejectedValueOnce(new Error('offline'));
	vi.stubGlobal('fetch', fetcher);
	await expect(getMachineConnections('session')).rejects.toThrow('Invalid machine connections');
	await expect(setMachineConnections('session', { MACHINE_CONNECTIONS: [] })).rejects.toThrow(
		'offline'
	);
	expect(fetcher).toHaveBeenCalledTimes(2);
});

it('direct verification with no key omits the authorization header', async () => {
	vi.stubGlobal(
		'fetch',
		vi.fn(async (_url: string, options: RequestInit) => {
			expect(new Headers(options.headers).has('Authorization')).toBe(false);
			return Response.json({ features: {} });
		})
	);
	expect(await getTerminalConfig('https://test.invalid', '')).toEqual({ features: {} });
});

it('bounds direct verification and sends a single request', async () => {
	vi.useFakeTimers();
	const fetcher = vi.fn(
		(_url: string, opts: RequestInit) =>
			new Promise<Response>((_resolve, reject) =>
				opts.signal?.addEventListener('abort', () => reject(opts.signal?.reason))
			)
	);
	vi.stubGlobal('fetch', fetcher);
	const pending = getTerminalConfig('https://test.invalid', 'fixture');
	await vi.advanceTimersByTimeAsync(60_000);
	expect(await pending).toBeNull();
	expect(fetcher).toHaveBeenCalledOnce();
	expect(vi.getTimerCount()).toBe(0);
});

it('applies a completed install to its backend row without duplicating it or replacing its credentials', async () => {
	const installed = { ...machine, url: 'ssh://lab', ssh: { status: 'ready' }, key: 'generated' };
	const other = { ...machine, id: 'other' };
	const r = admin([installed, other]);
	r.api.set([other]);
	await r.api.submitMachine({ ...installed, name: 'New', key: '', ssh: {} });
	expect(r.api.read()).toEqual([{ ...installed, name: 'New' }, other]);
});

it.each([true, false])('detects a direct server with template support=%s', async (supported) => {
	const fetcher = vi.fn(
		async (url: string) =>
			new Response(null, {
				status: supported || url.endsWith('/api/config') ? 200 : 404
			})
	);
	vi.stubGlobal('fetch', fetcher);
	expect(await detectTerminalServerType('https://machine.invalid/', '')).toBe(
		supported ? 'orchestrator' : 'terminal'
	);
	const urls = fetcher.mock.calls.map(([url]) => url);
	expect(urls).toEqual([
		'https://machine.invalid/api/v1/terminals/templates',
		...(supported ? [] : ['https://machine.invalid/api/config'])
	]);
});
