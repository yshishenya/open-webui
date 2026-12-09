<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { getContext } from 'svelte';
	import type { Writable } from 'svelte/store';
	import type { i18n as i18nType } from 'i18next';
	import type { ImageCompressionSize } from '$lib/utils/airis/frontend-contracts';
	import { getErrorMessage } from '$lib/utils/airis/error_message';
	import Modal from '$lib/components/common/Modal.svelte';
	import XMark from '$lib/components/icons/XMark.svelte';
	const i18n = getContext<Writable<i18nType>>('i18n');
	export let show = false;
	export let size: ImageCompressionSize = { width: '', height: '' };
	export let onSave: (value: ImageCompressionSize) => Promise<boolean> = async () => true;
	let draft: ImageCompressionSize = { width: '', height: '' };
	let saving = false;
	let wasOpen = false;
	let draftVersion = 0;
	$: if (show !== wasOpen) {
		wasOpen = show;
		draftVersion++;
		if (show) draft = structuredClone(size);
	}
	const submitHandler = async (): Promise<void> => {
		if (saving) return;
		saving = true;
		const version = draftVersion;
		try {
			if ((await onSave(structuredClone(draft))) && version === draftVersion) show = false;
		} catch (error) {
			if (version === draftVersion) toast.error(getErrorMessage(error));
		} finally {
			saving = false;
		}
	};
</script>

<Modal
	ariaLabel={$i18n.t('Image Max Compression Size')}
	size="sm"
	bind:show
	className="bg-base-0 dark:bg-base-900 rounded-3xl"
>
	<div>
		<div class=" flex justify-between text-base-900 dark:text-base-0 px-4 pt-3 pb-1">
			<h1 class="text-sm font-medium self-center">
				{$i18n.t('Manage')}
			</h1>
			<button
				class="self-center rounded-lg py-1 text-base-500 transition hover:text-base-700 dark:text-base-400 dark:hover:text-base-200 px-0"
				aria-label={$i18n.t('Close modal')}
				on:click={() => {
					show = false;
				}}
			>
				<XMark className={'size-4'} />
			</button>
		</div>

		<div
			class="flex flex-col md:flex-row w-full px-4 pb-4 md:space-x-4 text-base-600 dark:text-base-400"
		>
			<div class=" flex flex-col w-full sm:flex-row sm:justify-center sm:space-x-6">
				<form
					class="flex flex-col w-full px-1"
					on:submit={(e) => {
						e.preventDefault();
						submitHandler();
					}}
				>
					<div>
						<div>
							<div class=" py-0.5 flex flex-col w-full text-sm">
								<div
									id="image-compression-size-label"
									class="mb-2 text-xs text-base-800 dark:text-base-200"
								>
									{$i18n.t('Image Max Compression Size')}
								</div>

								<div class="p-1 flex-1 flex gap-2">
									<div class=" flex-1">
										<label class="sr-only" for="image-comp-width"
											>{$i18n.t('Image Max Compression Size width')}</label
										>
										<input
											id="image-comp-width"
											bind:value={draft.width}
											type="number"
											class="h-7 w-full rounded-lg border border-base-100/50 bg-base-50/40 px-2 text-center text-xs text-base-700 outline-hidden transition-colors placeholder:text-base-300 focus:border-blue-400 dark:border-base-0/[0.04] dark:bg-base-0/[0.03] dark:text-base-300 dark:placeholder:text-base-700 dark:focus:border-blue-500"
											min="0"
											placeholder={$i18n.t('Width')}
										/>
									</div>

									<div class="self-center text-base-500 dark:text-base-400">
										<XMark />
									</div>

									<div class="flex-1">
										<label class="sr-only" for="image-comp-height"
											>{$i18n.t('Image Max Compression Size height')}</label
										>
										<input
											id="image-comp-height"
											bind:value={draft.height}
											type="number"
											class="h-7 w-full rounded-lg border border-base-100/50 bg-base-50/40 px-2 text-center text-xs text-base-700 outline-hidden transition-colors placeholder:text-base-300 focus:border-blue-400 dark:border-base-0/[0.04] dark:bg-base-0/[0.03] dark:text-base-300 dark:placeholder:text-base-700 dark:focus:border-blue-500"
											min="0"
											placeholder={$i18n.t('Height')}
										/>
									</div>
								</div>
							</div>
						</div>
					</div>

					<div class="flex justify-end text-sm font-normal">
						<button
							class="flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-base-900 px-2.5 text-xs font-normal text-base-0 transition hover:bg-base-1000 disabled:opacity-60 dark:bg-base-100 dark:text-base-900 dark:hover:bg-base-0"
							type="submit"
							disabled={saving}
						>
							{$i18n.t('Save')}
						</button>
					</div>
				</form>
			</div>
		</div>
	</div>
</Modal>
