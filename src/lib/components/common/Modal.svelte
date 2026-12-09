<script lang="ts">
	import { onDestroy } from 'svelte';
	import { lockBodyScroll } from '$lib/utils/airis/body_scroll_lock';
	import { fade } from 'svelte/transition';

	import { flyAndScale } from '$lib/utils/transitions';
	import * as FocusTrap from 'focus-trap';
	import { settings } from '$lib/stores';
	import { matchKeybinding, Shortcut } from '$lib/shortcuts';
	export let show = true;
	export let size = 'md';
	export let containerClassName = 'p-3';
	export let className = 'bg-base-0 dark:bg-base-900 rounded-3xl';
	export let ariaLabel: string | undefined = undefined;
	export let beforeClose: () => boolean = () => true;
	export let onRequestClose: (() => void) | null = null;
	const requestClose = (): void => {
		if (beforeClose()) {
			if (onRequestClose) onRequestClose();
			else show = false;
		}
	};

	let modalElement: HTMLElement | null = null;
	let portalElement: HTMLElement | null = null;
	let releaseBodyScroll: (() => void) | null = null;
	// Create focus trap to trap user tabs inside modal
	// https://www.w3.org/WAI/WCAG21/Understanding/focus-order.html
	// https://www.w3.org/WAI/WCAG21/Understanding/keyboard.html
	let focusTrap: FocusTrap.FocusTrap | null = null;
	let returnFocusTarget: HTMLElement | null = null;

	const sizeToWidth = (size: string) => {
		if (size === 'full') {
			return 'w-full';
		}
		if (size === 'xs') {
			return 'w-[16rem]';
		} else if (size === 'sm') {
			return 'w-[30rem]';
		} else if (size === 'md') {
			return 'w-[42rem]';
		} else if (size === 'lg') {
			return 'w-[56rem]';
		} else if (size === 'xl') {
			return 'w-[70rem]';
		} else if (size === '2xl') {
			return 'w-[84rem]';
		} else if (size === '3xl') {
			return 'w-[100rem]';
		} else {
			return 'w-[56rem]';
		}
	};

	const handleKeyDown = (event: KeyboardEvent) => {
		if (event.isComposing || event.keyCode === 229) return;
		if (
			(event.key === 'Escape' ||
				($settings?.keyboardShortcuts !== false &&
					matchKeybinding(event) === Shortcut.CLOSE_MODAL)) &&
			!(
				event.target instanceof Element &&
				event.target.closest('[role="menu"], [role="listbox"], [data-dropdown]')
			) &&
			isTopModal()
		) {
			requestClose();
		}
	};

	const handleFocusOutside = (event: FocusEvent) => {
		if (
			event.target instanceof HTMLElement &&
			!modalElement?.contains(event.target) &&
			!event.target.closest('[role="menu"], [role="listbox"], [data-dropdown]')
		) {
			returnFocusTarget = event.target;
		}
	};

	const getReturnFocus = (previous: HTMLElement | SVGElement) =>
		previous.isConnected ? previous : (returnFocusTarget ?? previous);

	const getEventTargetElement = (event: Event): Element | null => {
		const target = event.target;
		if (target instanceof Element) return target;
		return null;
	};

	const isTopModal = () => {
		const modals = document.getElementsByClassName('modal');
		return modals.length && modals[modals.length - 1] === modalElement;
	};

	let handleOutsidePointerDown: ((event: Event) => void) | null = null;
	let handleModalFocusIn: (() => void) | null = null;
	const cleanupModal = (): void => {
		const element = portalElement;
		if (!element) return;
		focusTrap?.deactivate();
		focusTrap = null;
		if (handleOutsidePointerDown) {
			document.removeEventListener('pointerdown', handleOutsidePointerDown, true);
			window.removeEventListener('focusin', handleOutsidePointerDown, true);
		}
		if (handleModalFocusIn) element.removeEventListener('focusin', handleModalFocusIn);
		window.removeEventListener('focusin', handleFocusOutside, true);
		window.removeEventListener('keydown', handleKeyDown);
		handleOutsidePointerDown = null;
		handleModalFocusIn = null;
		if (element.parentNode === document.body) document.body.removeChild(element);
		portalElement = null;
		releaseBodyScroll?.();
		releaseBodyScroll = null;
	};

	$: if (show && modalElement) {
		if (!portalElement) {
			portalElement = modalElement;
			document.body.appendChild(modalElement);
			returnFocusTarget = null;
			focusTrap = FocusTrap.createFocusTrap(modalElement, {
				// Closing (or rejecting it) is handled by our Escape listener.
				escapeDeactivates: false,
				setReturnFocus: getReturnFocus,
				allowOutsideClick: (event: MouseEvent | TouchEvent) => {
					const target = getEventTargetElement(event);
					return (
						target !== null &&
						(target.closest('[data-sonner-toast]') !== null ||
							target.closest('.modal-content') === null)
					);
				}
			});
			focusTrap.activate();
			// Portaled dropdowns temporarily release the trap; returning focus restores it.
			handleOutsidePointerDown = (e: Event): void => {
				if (
					focusTrap &&
					portalElement &&
					e.target instanceof Node &&
					!portalElement.contains(e.target) &&
					(e.type === 'pointerdown' ||
						(e.target instanceof Element &&
							e.target.closest(
								'[role="menu"], [role="listbox"], [role="combobox"], [data-dropdown]'
							)))
				) {
					focusTrap.pause();
				} else if (
					focusTrap &&
					portalElement &&
					e.target instanceof Element &&
					portalElement.compareDocumentPosition(e.target) & Node.DOCUMENT_POSITION_PRECEDING &&
					!e.target.closest('[data-sonner-toast]')
				) {
					focusTrap.unpause();
				}
			};
			handleModalFocusIn = (): void => {
				focusTrap?.unpause();
			};
			document.addEventListener('pointerdown', handleOutsidePointerDown, true);
			window.addEventListener('focusin', handleOutsidePointerDown, true);
			modalElement.addEventListener('focusin', handleModalFocusIn);
			window.addEventListener('focusin', handleFocusOutside, true);

			window.addEventListener('keydown', handleKeyDown);
			releaseBodyScroll = lockBodyScroll(document.body);
		}
	} else {
		cleanupModal();
	}

	onDestroy(cleanupModal);
</script>

{#if show}
	<div
		bind:this={modalElement}
		tabindex="-1"
		aria-modal="true"
		aria-label={ariaLabel}
		role="dialog"
		class="modal fixed top-0 end-0 start-0 bottom-0 bg-base-1000/45 dark:bg-base-1000/60 w-full h-screen max-h-[100dvh] {containerClassName}  flex justify-center z-9999 overflow-y-auto overscroll-contain"
		style="scrollbar-gutter: stable;"
		in:fade={{ duration: 10 }}
		on:mousedown={(event) => {
			if (event.target === event.currentTarget) requestClose();
		}}
	>
		<div
			class="m-auto max-w-full {sizeToWidth(size)} {size !== 'full'
				? 'mx-2'
				: ''} shadow-3xl min-h-fit scrollbar-hidden {className} border border-base-0 dark:border-base-850"
			in:flyAndScale
		>
			<slot />
		</div>
	</div>
{/if}

<style>
	.modal-content {
		animation: scaleUp 0.1s ease-out forwards;
	}

	@keyframes scaleUp {
		from {
			transform: scale(0.985);
			opacity: 0;
		}
		to {
			transform: scale(1);
			opacity: 1;
		}
	}
</style>
