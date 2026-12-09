// @vitest-environment node
import { get, writable } from 'svelte/store';
import { afterEach, expect, it, vi } from 'vitest';
import { updateChatById } from '$lib/apis/chats';
import { selectMachine } from '$lib/utils/machines';

vi.mock('$lib/apis/chats', () => ({ updateChatById: vi.fn().mockResolvedValue({}) }));
vi.mock('svelte-sonner', () => ({ toast: { error: vi.fn() } }));

afterEach(() => {
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});

it('selects a machine for a saved chat and clears the machine and working directory on deselection', () => {
	const selected = writable<string | null>(null);
	const storage = { token: 'fixture', selectedMachineId: '' };
	vi.stubGlobal('localStorage', storage);

	selectMachine(selected, 'personal', 'chat-1');
	expect(get(selected)).toBe('personal');
	expect(storage.selectedMachineId).toBe('personal');
	expect(updateChatById).toHaveBeenLastCalledWith('fixture', 'chat-1', {
		machine_id: 'personal', working_directory: ''
	});

	selectMachine(selected, null, 'chat-1');
	expect(get(selected)).toBeNull();
	expect(storage).not.toHaveProperty('selectedMachineId');
	expect(updateChatById).toHaveBeenLastCalledWith('fixture', 'chat-1', {
		machine_id: null, working_directory: ''
	});
});

it.each([null, 'temporary:fixture'])('keeps machine selection local for %s', (chatId) => {
	const selected = writable<string | null>(null);
	vi.stubGlobal('localStorage', {});
	selectMachine(selected, 'personal', chatId);
	expect(get(selected)).toBe('personal');
	expect(localStorage.selectedMachineId).toBe('personal');
	expect(updateChatById).not.toHaveBeenCalled();
});
