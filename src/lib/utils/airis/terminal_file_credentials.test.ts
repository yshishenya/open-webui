import { afterEach, expect, it, vi } from 'vitest';
import { machineHeaders, resolveMachineTarget } from '$lib/apis/machines';
import { resolveTerminalConnection } from '$lib/apis/terminal';

vi.mock('$lib/constants', () => ({ WEBUI_API_BASE_URL: '/api/v1' }));
vi.mock('$lib/stores', async () => ({
	config: (await import('svelte/store')).readable({ features: { enable_tool_servers: true } })
}));

afterEach(() => {
	vi.unstubAllGlobals();
});

const machine = { id: 'lab:1', url: 'https://external.invalid' };
const direct = { url: 'https://direct.invalid', key: 'direct-key' };

it('resolves a system machine to the internal proxy with the current session credential', () => {
	const storage = { getItem: vi.fn().mockReturnValueOnce('first').mockReturnValueOnce('rotated') };
	vi.stubGlobal('localStorage', storage);
	const target = resolveMachineTarget(machine.id, [machine], 'old', { chatId: 'chat' });
	expect(target?.baseUrl).toBe('/api/v1/machines/lab%3A1');
	expect(machineHeaders(target!)).toMatchObject({
		Authorization: 'Bearer first',
		'X-Session-Id': 'chat'
	});
	expect(machineHeaders(target!).Authorization).toBe('Bearer rotated');
});

it('never substitutes an external URL or stale selector for a registered machine', () => {
	expect(resolveMachineTarget(direct.url, [machine], 'session')).toBeNull();
	expect(resolveMachineTarget(null, [machine], 'session')).toBeNull();
	expect(resolveMachineTarget('stale', [machine], 'session')).toBeNull();
});

it('requires a model context for a model-scoped machine', () => {
	const machines = [{ ...machine, scope: 'model' }];
	expect(resolveMachineTarget(machine.id, machines, 'session')).toBeNull();
	expect(
		resolveMachineTarget(machine.id, machines, 'session', { modelId: 'model' })?.context.modelId
	).toBe('model');
});

it('keeps legacy direct connections on their own credentials', () => {
	expect(resolveTerminalConnection(direct.url, [machine], [direct], 'session')).toMatchObject({
		baseUrl: direct.url,
		key: direct.key,
		system: false
	});
	expect(resolveTerminalConnection(direct.url, [], [{ url: direct.url }], 'session')?.key).toBe('');
	expect(resolveTerminalConnection(direct.url, [machine], [], 'session')).toBeNull();
	expect(resolveTerminalConnection(machine.id, [machine], [], 'session')).toMatchObject({
		baseUrl: '/api/v1/machines/lab%3A1',
		key: 'session',
		system: true
	});
});
