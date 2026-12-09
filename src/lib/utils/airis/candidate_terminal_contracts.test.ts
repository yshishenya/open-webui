import { afterEach, expect, it, vi } from 'vitest';
import { templatesApi } from '$lib/apis/machines';

vi.mock('$lib/constants', () => ({ WEBUI_API_BASE_URL: '/api/v1' }));
vi.mock('$lib/stores', () => ({ config: null }));

afterEach(() => {
	vi.unstubAllGlobals();
});

it.each([
	['/connections', 'GET', undefined],
	[
		'',
		'POST',
		{ id: '00000000-0000-4000-8000-000000000001', connection_id: 'lab', data: { name: 'Lab' } }
	],
	['/template%3Alab%3Ax', 'PATCH', { name: 'Lab', cpu_limit: '2', memory_limit: '2Gi' }],
	['/template%3Alab%3Ax/instances', 'GET', undefined],
	['/template%3Alab%3Ax/restart', 'POST', { user_id: 'user' }]
] as const)('uses the machine template API for %s %s', async (path, method, payload) => {
	vi.stubGlobal('localStorage', { token: 'fixture' });
	const fetcher = vi.fn<[string, RequestInit], Promise<Response>>(async () => Response.json({ ok: true }));
	vi.stubGlobal('fetch', fetcher);
	expect(await templatesApi(path, method, payload)).toEqual({ ok: true });
	const [url, options] = fetcher.mock.calls[0];
	expect(url).toBe('/api/v1/machines/templates' + path);
	expect(options.method).toBe(method);
	expect(new Headers(options.headers).get('Authorization')).toBe('Bearer fixture');
	expect(options.body).toBe(JSON.stringify(payload));
});

it('propagates a rejected template update without repeating the write', async () => {
	vi.stubGlobal('localStorage', { token: 'fixture' });
	const fetcher = vi.fn(async () => Response.json({ detail: 'Access denied' }, { status: 403 }));
	vi.stubGlobal('fetch', fetcher);
	await expect(templatesApi('/test', 'PATCH', { name: 'Lab' })).rejects.toThrow('Access denied');
	expect(fetcher).toHaveBeenCalledOnce();
});
