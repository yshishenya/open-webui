<script lang="ts">
	import { getContext, createEventDispatcher, onMount, onDestroy } from 'svelte';

	import type { Readable } from 'svelte/store';
	import type { i18n as I18n } from 'i18next';
	import { toast } from 'svelte-sonner';
	const i18n = getContext<Readable<I18n>>('i18n');
	const dispatch = createEventDispatcher();

	import ChevronDown from '../icons/ChevronDown.svelte';
	import ChevronRight from '../icons/ChevronRight.svelte';
	import Collapsible from './Collapsible.svelte';
	import Tooltip from './Tooltip.svelte';
	import Plus from '../icons/Plus.svelte';

	export let open = true;

	export let id = '';
	export let name = '';
	export let collapsible = true;

	export let className = '';
	export let buttonClassName = 'text-base-600 dark:text-base-400';

	export let chevron = true;
	export let onAddLabel: string = '';
	export let onAdd: null | (() => void | Promise<void>) = null;

	export let dragAndDrop = true;

	let folderElement: HTMLDivElement;
	const lifetime = { active: true };
	let loaded = false;

	let draggedOver = false;

	const onDragOver = (e: DragEvent): void => {
		if (!dragAndDrop) return;
		e.preventDefault();
		e.stopPropagation();
		draggedOver = true;
	};

	const onDrop = (e: DragEvent): void => {
		if (!dragAndDrop) return;
		e.preventDefault();
		e.stopPropagation();

		if (e.target instanceof Node && folderElement.contains(e.target)) {
			if (e.dataTransfer?.items && e.dataTransfer.items.length > 0) {
				// Iterate over all items in the DataTransferItemList use functional programming
				for (const item of Array.from(e.dataTransfer.items)) {
					// If dropped items aren't files, reject them
					if (item.kind === 'file') {
						const file = item.getAsFile();
						if (file && file.type === 'application/json') {
							// Read the JSON file with FileReader
							const reader = new FileReader();
							reader.onload = (): void => {
								if (!lifetime.active) return;
								try {
									const fileContent = JSON.parse(
										typeof reader.result === 'string' ? reader.result : ''
									);
									open = true;
									dispatch('import', fileContent);
								} catch {
									toast.error($i18n.t('Invalid file format.'));
								}
							};

							reader.onerror = (): void => {
								if (lifetime.active) toast.error($i18n.t('Invalid file format.'));
							};

							// Start reading the file
							reader.readAsText(file);
						} else {
							console.error('Only JSON file types are supported.');
						}
					} else {
						open = true;
						try {
							const dataTransfer = e.dataTransfer.getData('text/plain');
							if (dataTransfer) {
								const data = JSON.parse(dataTransfer);
								dispatch('drop', data);
							} else {
								console.log('Dropped text data is empty or not text/plain.');
							}
						} catch {
							console.log(
								'Dropped data is not valid JSON text or is empty. Ignoring drop event for this type of data.'
							);
						} finally {
							draggedOver = false;
						}

						// Only process the first non-file item; all share the same
						// text/plain payload, so continuing would duplicate the drop.
						break;
					}
				}
			}

			draggedOver = false;
		}
	};

	const onDragLeave = (e: DragEvent): void => {
		e.preventDefault();
		e.stopPropagation();

		draggedOver = false;
	};

	onMount(() => {
		const state = localStorage.getItem(`${id}-folder-state`);
		if (state !== null) {
			open = state === 'true';
		}

		loaded = true;

		if (!dragAndDrop) {
			return;
		}
		folderElement.addEventListener('dragover', onDragOver);
		folderElement.addEventListener('drop', onDrop);
		folderElement.addEventListener('dragleave', onDragLeave);
	});

	onDestroy(() => {
		lifetime.active = false;
		folderElement?.removeEventListener('dragover', onDragOver);
		folderElement?.removeEventListener('drop', onDrop);
		folderElement?.removeEventListener('dragleave', onDragLeave);
	});
</script>

<div bind:this={folderElement} class="relative {className}">
	{#if loaded}
		{#if draggedOver}
			<div
				class="pointer-events-none absolute inset-0 z-50 touch-none bg-base-1000/[0.02] ring-1 ring-inset ring-base-1000/10 dark:bg-base-0/[0.02] dark:ring-base-0/10"
			></div>
		{/if}

		{#if collapsible}
			<Collapsible
				bind:open
				className="w-full "
				buttonClassName="w-full"
				onChange={(state) => {
					dispatch('change', state);
					localStorage.setItem(`${id}-folder-state`, `${state}`);
				}}
			>
				<div
					id="sidebar-folder-button"
					class=" w-full group rounded-xl relative flex items-center justify-between hover:bg-base-100 dark:hover:bg-base-900 transition {buttonClassName}"
				>
					<h3 class="w-full">
						<button id={id ? `${id}-button` : undefined} type="button" class="w-full py-1.5 ps-2 flex items-center gap-1.5 text-xs font-normal">
							{#if chevron}
								<div class=" p-[0.0625rem]">
									{#if open}
										<ChevronDown className=" size-3" strokeWidth="2" />
									{:else}
										<ChevronRight className=" size-3" strokeWidth="2" />
									{/if}
								</div>
							{/if}

							<div class="translate-y-[0.5px] {chevron ? '' : 'ps-0.5'}">
								{name}
							</div>
						</button>
					</h3>

					{#if onAdd}
						<button
							type="button"
							aria-label={onAddLabel}
							class="absolute z-10 end-2 hover-reveal self-center flex items-center dark:text-gray-300"
							on:pointerup={(e) => {
								e.stopPropagation();
							}}
							on:click={(e) => {
								e.stopPropagation();
								onAdd();
							}}
						>
							<Tooltip content={onAddLabel}>
								<span class="p-0.5 dark:hover:bg-gray-850 rounded-lg touch-auto">
									<Plus className=" size-3" strokeWidth="2.5" />
								</span>
							</Tooltip>
						</button>
					{/if}
				</div>

				<div slot="content" class="w-full">
					<slot></slot>
				</div>
			</Collapsible>
		{:else}
			<slot></slot>
		{/if}
	{/if}
</div>
