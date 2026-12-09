// @vitest-environment jsdom
import { mount, tick, unmount } from 'svelte';
import { readable } from 'svelte/store';
import { expect, it, vi } from 'vitest';
import Audio from '$lib/components/admin/Settings/Audio.svelte';

const api = vi.hoisted(() => ({
	getAudioConfig: vi.fn().mockResolvedValue({ tts: {}, stt: { WHISPER_MODEL: 'tiny' } }),
	updateAudioConfig: vi.fn(),
	getBackendConfig: vi.fn().mockResolvedValue({}),
	error: vi.fn()
}));
vi.mock('$lib/apis/audio', () => api);
vi.mock('$lib/apis', () => ({ getBackendConfig: api.getBackendConfig }));
vi.mock('svelte-sonner', () => ({ toast: { error: api.error } }));

it('keeps the Whisper draft after refusal and confirms only the successful retry', async () => {
	const target = document.body.appendChild(document.createElement('div'));
	const saveHandler = vi.fn();
	localStorage.setItem('token', 'session');
	const component = mount(Audio, {
		target,
		props: { saveHandler },
		context: new Map([['i18n', readable({ t: (key: string) => key, resolvedLanguage: 'en' })]])
	});
	try {
		const input = target.querySelector<HTMLInputElement>('#stt-whisper-model')!;
		await vi.waitFor(() => expect(input.value).toBe('tiny'));
		input.value = 'small';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		const update = target.querySelector<HTMLButtonElement>(
			'button[aria-label="settings.admin.audio.updateModel.label"]'
		)!;
		let reject!: (error: Error) => void;
		api.updateAudioConfig.mockReturnValueOnce(
			new Promise((_, fail) => {
				reject = fail;
			})
		);
		update.click();
		await tick();
		expect(update.getAttribute('aria-disabled')).toBe('true');
		expect(api.updateAudioConfig).toHaveBeenCalledWith(
			'session',
			expect.objectContaining({
				stt: expect.objectContaining({ WHISPER_MODEL: 'small' })
			}),
			expect.any(AbortSignal)
		);
		reject(new Error('save refused'));
		await vi.waitFor(() => expect(update.getAttribute('aria-disabled')).toBe('false'));
		expect(input.value).toBe('small');
		expect(api.error).toHaveBeenCalledTimes(1);
		expect(saveHandler).not.toHaveBeenCalled();
		expect(api.getBackendConfig).not.toHaveBeenCalled();

		api.updateAudioConfig.mockResolvedValueOnce({ tts: {}, stt: { WHISPER_MODEL: 'small' } });
		update.click();
		await vi.waitFor(() => expect(saveHandler).toHaveBeenCalledOnce());
		expect(api.updateAudioConfig).toHaveBeenCalledTimes(2);
	} finally {
		await unmount(component);
		target.remove();
		localStorage.removeItem('token');
	}
});
