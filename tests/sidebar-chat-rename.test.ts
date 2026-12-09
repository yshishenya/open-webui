// @vitest-environment jsdom
import { mount, tick, unmount } from 'svelte';
import { readable } from 'svelte/store';
import { expect, it, vi } from 'vitest';
import ChatItem from '$lib/components/layout/Sidebar/ChatItem.svelte';

const api = vi.hoisted(() => ({
	updateChatById: vi.fn().mockResolvedValue({ id: 'chat' }),
	setChatTitle: vi.fn(),
	refreshSidebar: vi.fn().mockResolvedValue(undefined)
}));
vi.mock('$lib/apis/chats', () => ({ updateChatById: api.updateChatById }));
vi.mock('$lib/stores/chatList', () => ({
	setChatTitle: api.setChatTitle,
	refreshSidebar: api.refreshSidebar
}));
vi.mock('$app/stores', async () => {
	const { readable } = await import('svelte/store');
	return {
		page: readable({ params: {}, url: new URL('http://localhost/') }),
		navigating: readable(null)
	};
});
vi.mock('$lib/components/chat/ShareChatModal.svelte', () => ({ default: () => ({}) }));
vi.mock('$lib/components/layout/Sidebar/ChatHoverPreview.svelte', () => ({ default: () => ({}) }));
vi.mock('$lib/components/layout/Sidebar/ChatMenu.svelte', () => ({ default: () => ({}) }));

it('opens rename on double click and publishes the title saved with Enter', async () => {
	const target = document.body.appendChild(document.createElement('div'));
	localStorage.setItem('token', 'session');
	const row = mount(ChatItem, {
		target,
		props: { id: 'chat', title: 'Original' },
		context: new Map([['i18n', readable({ t: (key: string) => key, language: 'en' })]])
	});
	try {
		target
			.querySelector('a[href="/c/chat"]')!
			.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
		await tick();
		const input = target.querySelector<HTMLInputElement>('#chat-title-input-chat')!;
		expect(input.value).toBe('Original');
		input.value = 'Renamed';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
		await vi.waitFor(() => expect(api.refreshSidebar).toHaveBeenCalledWith('session'));
		expect(api.updateChatById).toHaveBeenCalledWith('session', 'chat', { title: 'Renamed' });
		expect(api.setChatTitle).toHaveBeenCalledWith('chat', 'Renamed');
		expect(target.querySelector('#chat-title-input-chat')).toBeNull();
	} finally {
		await unmount(row);
		target.remove();
		localStorage.removeItem('token');
	}
});
