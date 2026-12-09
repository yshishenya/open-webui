<script lang="ts">
	import { WEBUI_BASE_URL } from '$lib/constants';
	import { settings, isLastActiveTab } from '$lib/stores';
	import { playNotificationSound } from '$lib/utils/audio';
	import DOMPurify from 'dompurify';
	import { sanitizedHtml } from '$lib/utils/airis/sanitized_html';
	import { marked } from 'marked';

	import { createEventDispatcher, getContext, onMount } from 'svelte';
	import XMark from '$lib/components/icons/XMark.svelte';

	const i18n = getContext<typeof import('$lib/i18n').default>('i18n');

	const dispatch = createEventDispatcher();

	export let onClick: () => unknown = () => {};
	export let title: string = 'HI';
	export let content: string;
	export let playSound = true;

	let startX = 0,
		startY = 0;
	let moved = false;
	let activePointerId: number | null = null;
	let closeButtonElement: HTMLButtonElement;
	const DRAG_THRESHOLD_PX = 6;

	const clickHandler = (): void => {
		onClick();
		dispatch('closeToast');
	};

	const closeHandler = (): void => {
		dispatch('closeToast');
	};

	function onPointerDown(e: PointerEvent): void {
		if (
			e.button !== 0 ||
			!e.isPrimary ||
			activePointerId !== null ||
			closeButtonElement?.contains(e.target as Node) ||
			(e.target instanceof Element && e.target.closest('a'))
		)
			return;
		activePointerId = e.pointerId;
		startX = e.clientX;
		startY = e.clientY;
		moved = false;
		// Keep the gesture when the toast moves under the pointer.
		(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
	}

	function onPointerMove(e: PointerEvent): void {
		if (e.pointerId !== activePointerId || moved) return;
		const dx = e.clientX - startX;
		const dy = e.clientY - startY;
		if (dx * dx + dy * dy > DRAG_THRESHOLD_PX * DRAG_THRESHOLD_PX) {
			moved = true;
		}
	}

	function onPointerUp(e: PointerEvent): void {
		if (e.pointerId !== activePointerId || e.button !== 0) return;
		activePointerId = null;
		const target = e.currentTarget as HTMLElement;
		if (target.hasPointerCapture?.(e.pointerId)) target.releasePointerCapture(e.pointerId);
		if (!moved) clickHandler();
	}

	function onPointerCancel(e: PointerEvent): void {
		if (e.pointerId !== activePointerId) return;
		activePointerId = null;
		moved = true;
	}

	onMount(() => {
		if (playSound && ($settings?.notificationSound ?? true) && $isLastActiveTab) {
			void playNotificationSound($settings?.notificationSoundType);
		}
	});
</script>

<div
	role="status"
	aria-live="polite"
	data-toast-custom
	class="flex w-full items-start gap-2.5 rounded-[inherit] p-3 text-start cursor-pointer select-none"
	on:dragstart|preventDefault
	on:pointerdown={onPointerDown}
	on:pointermove={onPointerMove}
	on:pointerup={onPointerUp}
	on:pointercancel={onPointerCancel}
	on:lostpointercapture={(e: PointerEvent): void => {
		if (e.target !== e.currentTarget) return;
		onPointerCancel(e);
	}}
>
	<button
		type="button"
		class="-mt-0.5 shrink-0"
		on:click={(e: MouseEvent): void => {
			// Keyboard activation is native; pointer gestures use the root threshold.
			if (e.detail === 0) clickHandler();
		}}
		aria-label={title || 'Open notification'}
	>
		<!-- LICENSE covers this Open WebUI notification logo.
		Do not alter, remove, obscure, or replace it except as LICENSE permits:
		https://docs.openwebui.com/license. -->
		<img src="{WEBUI_BASE_URL}/static/favicon.svg" alt="" class="size-6 rounded-full" />
	</button>

	<div class="flex min-w-0 flex-1 flex-col gap-0.5">
		{#if title}
			<div class="line-clamp-1 font-medium text-base-900 dark:text-base-50">{title}</div>
		{/if}

		<div
			class="line-clamp-2 text-xs text-base-500 dark:text-base-400"
			use:sanitizedHtml={marked.parse(DOMPurify.sanitize(content, { ALLOWED_TAGS: [] }), {
				async: false
			})}
		></div>
	</div>

	<button
		type="button"
		bind:this={closeButtonElement}
		class="-me-0.5 flex size-5 shrink-0 items-center justify-center rounded-md text-base-400 transition hover:bg-base-100 hover:text-base-700 dark:text-base-500 dark:hover:bg-base-800 dark:hover:text-base-200"
		on:click|stopPropagation={closeHandler}
		aria-label={$i18n.t('Dismiss notification')}
	>
		<XMark className="size-3.5" />
	</button>
</div>
