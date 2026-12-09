<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { createEventDispatcher, onDestroy } from 'svelte';
	import type { Readable } from 'svelte/store';
	import type { i18n as I18n } from 'i18next';
	import { getErrorMessage } from '$lib/utils/airis/error_message';
	import { getContext } from 'svelte';
	import { addUser } from '$lib/apis/auths';

	import { WEBUI_BASE_URL } from '$lib/constants';

	import Spinner from '$lib/components/common/Spinner.svelte';
	import Modal from '$lib/components/common/Modal.svelte';
	import { generateInitialsImage } from '$lib/utils';
	import XMark from '$lib/components/icons/XMark.svelte';
	import SensitiveInput from '$lib/components/common/SensitiveInput.svelte';

	const i18n = getContext<Readable<I18n>>('i18n');
	const dispatch = createEventDispatcher<{ save: void }>();

	export let show = false;

	let loading = false;
	let tab = '';
	let inputFiles: FileList | null = null;
	let actionVersion = 0;
	$: if (!show) actionVersion += 1;
	onDestroy((): void => {
		actionVersion += 1;
	});

	let _user = {
		name: '',
		email: '',
		password: '',
		role: 'user'
	};

	$: if (show) {
		_user = {
			name: '',
			email: '',
			password: '',
			role: 'user'
		};
	}

	const submitHandler = async (): Promise<void> => {
		if (loading || !show) return;
		const version = actionVersion;
		const token = localStorage.token;
		const current = (): boolean => show && version === actionVersion;
		loading = true;
		try {
			if (tab === '') {
				const res = await addUser(
					token,
					_user.name,
					_user.email,
					_user.password,
					_user.role,
					generateInitialsImage(_user.name)
				).catch((error) => {
					if (current()) toast.error(getErrorMessage(error));
				});
				if (res && current()) {
					dispatch('save');
					show = false;
				}
			} else {
				const file = inputFiles?.[0];
				if (!file) {
					toast.error($i18n.t('File not found.'));
					return;
				}
				let csv: string;
				try {
					csv = await file.text();
				} catch {
					if (current()) toast.error($i18n.t('Failed to upload file.'));
					return;
				}
				if (!current()) return;
				const validRows: { idx: number; columns: string[] }[] = [];
				for (const [idx, row] of csv.split('\n').entries()) {
					if (idx === 0 || !row.trim()) continue;
					const columns = row.split(',').map((col) => col.trim());
					if (
						columns.length === 4 &&
						['admin', 'user', 'pending'].includes(columns[3].toLowerCase())
					) {
						validRows.push({ idx, columns });
					} else {
						toast.error($i18n.t('Row {{row}}: invalid format.', { row: idx + 1 }));
					}
				}
				let userCount = 0;
				const BATCH_SIZE = 10;
				for (let i = 0; i < validRows.length; i += BATCH_SIZE) {
					if (!current()) return;
					const batch = validRows.slice(i, i + BATCH_SIZE);
					const results = await Promise.allSettled(
						batch.map(({ idx, columns }) =>
							addUser(
								token,
								columns[0],
								columns[1],
								columns[2],
								columns[3].toLowerCase(),
								generateInitialsImage(columns[0])
							).catch((error) => {
								if (current()) toast.error($i18n.t('Row {{row}}: {{error}}', { row: idx + 1, error: getErrorMessage(error) }));
								return null;
							})
						)
					);
					for (const result of results) {
						if (result.status === 'fulfilled' && result.value) userCount++;
					}
				}
				if (!current()) return;
				toast.success($i18n.t('Successfully imported {{userCount}} users.', { userCount }));
				inputFiles = null;
				const uploadInputElement = document.getElementById(
					'upload-user-csv-input'
				) as HTMLInputElement | null;
				if (uploadInputElement) uploadInputElement.value = '';
				dispatch('save');
			}
		} catch (error) {
			if (current()) toast.error(getErrorMessage(error));
		} finally {
			loading = false;
		}
	};
</script>

<Modal ariaLabel={$i18n.t('Add User')} size="sm" bind:show>
	<div>
		<div class=" flex justify-between dark:text-base-300 px-4 pt-3 pb-1">
			<div class=" text-sm font-medium self-center">{$i18n.t('Add User')}</div>
			<button
				class="self-center rounded-lg py-1 text-base-500 transition hover:text-base-700 dark:text-base-400 dark:hover:text-base-200 px-0"
				aria-label={$i18n.t('Close')}
				on:click={() => {
					show = false;
				}}
			>
				<XMark className={'size-4'} />
			</button>
		</div>

		<div class="flex flex-col md:flex-row w-full px-4 pb-3 md:space-x-4 dark:text-base-200">
			<div class=" flex flex-col w-full sm:flex-row sm:justify-center sm:space-x-6">
				<form
					class="flex flex-col w-full"
					on:submit|preventDefault={() => {
						submitHandler();
					}}
				>
					<div
						class="flex -mt-2 mb-1.5 gap-1 scrollbar-none overflow-x-auto w-fit text-center text-sm font-normal bg-transparent dark:text-base-200"
					>
						<button
							class="min-w-fit p-1.5 {tab === ''
								? ''
								: 'text-base-300 dark:text-base-600 hover:text-base-700 dark:hover:text-base-0'} transition"
							type="button"
							disabled={loading}
							on:click={() => {
								tab = '';
							}}>{$i18n.t('Form')}</button
						>

						<button
							class="min-w-fit p-1.5 {tab === 'import'
								? ''
								: 'text-base-300 dark:text-base-600 hover:text-base-700 dark:hover:text-base-0'} transition"
							type="button"
							disabled={loading}
							on:click={() => {
								tab = 'import';
							}}>{$i18n.t('CSV Import')}</button
						>
					</div>

					<div class="px-1">
						{#if tab === ''}
							<div class="flex flex-col w-full mb-3">
								<div class=" mb-1 text-xs text-base-500">{$i18n.t('Role')}</div>

								<div class="flex-1">
									<select
										class="w-full capitalize rounded-lg text-sm bg-transparent dark:disabled:text-base-500 outline-hidden"
										bind:value={_user.role}
										disabled={loading}
										aria-label={$i18n.t('Role')}
										placeholder={$i18n.t('Enter Your Role')}
										required
									>
										<option value="pending"> {$i18n.t('pending')} </option>
										<option value="user"> {$i18n.t('user')} </option>
										<option value="admin"> {$i18n.t('admin')} </option>
									</select>
								</div>
							</div>

							<div class="flex flex-col w-full mt-1">
								<div class=" mb-1 text-xs text-base-500">{$i18n.t('Name')}</div>

								<div class="flex-1">
									<input
										class="w-full text-sm bg-transparent disabled:text-base-500 dark:disabled:text-base-500 outline-hidden"
										type="text"
										bind:value={_user.name}
										disabled={loading}
										aria-label={$i18n.t('Name')}
										placeholder={$i18n.t('Enter Your Full Name')}
										autocomplete="off"
										required
									/>
								</div>
							</div>

							<hr class=" border-base-100/30 dark:border-base-850/30 my-2.5 w-full" />

							<div class="flex flex-col w-full">
								<div class=" mb-1 text-xs text-base-500">{$i18n.t('Email')}</div>

								<div class="flex-1">
									<input
										class="w-full text-sm bg-transparent disabled:text-base-500 dark:disabled:text-base-500 outline-hidden"
										type="text"
										inputmode="email"
										autocapitalize="off"
										autocorrect="off"
										spellcheck="false"
										bind:value={_user.email}
										disabled={loading}
										aria-label={$i18n.t('Email')}
										placeholder={$i18n.t('Enter Your Email')}
										required
									/>
								</div>
							</div>

							<div class="flex flex-col w-full mt-1">
								<div class=" mb-1 text-xs text-base-500">{$i18n.t('Password')}</div>

								<div class="flex-1">
									<SensitiveInput
										class="w-full text-sm bg-transparent disabled:text-base-500 dark:disabled:text-base-500 outline-hidden"
										type="password"
										bind:value={_user.password}
										readOnly={loading}
										ariaLabel={$i18n.t('Password')}
										placeholder={$i18n.t('Enter Your Password')}
										autocomplete="off"
										required
									/>
								</div>
							</div>
						{:else if tab === 'import'}
							<div>
								<div class="mb-3 w-full">
									<input
										id="upload-user-csv-input"
										hidden
										bind:files={inputFiles}
										disabled={loading}
										type="file"
										accept=".csv"
									/>

									<button
										class="w-full text-sm font-normal py-3 bg-transparent hover:bg-base-100 border border-dashed dark:border-base-850 dark:hover:bg-base-850 text-center rounded-xl"
										type="button"
										disabled={loading}
										on:click={() => {
											document.getElementById('upload-user-csv-input')?.click();
										}}
									>
										{#if inputFiles?.length}
											{$i18n.t('{{COUNT}} document(s) selected.', { COUNT: inputFiles.length })}
										{:else}
											{$i18n.t('Click here to select a csv file.')}
										{/if}
									</button>
								</div>

								<div class=" text-xs text-base-500">
									ⓘ {$i18n.t(
										'Ensure your CSV file includes 4 columns in this order: Name, Email, Password, Role.'
									)}
									<a
										class="underline dark:text-base-200"
										href="{WEBUI_BASE_URL}/static/user-import.csv"
									>
										{$i18n.t('Click here to download user import template file.')}
									</a>
								</div>
							</div>
						{/if}
					</div>

					<div class="flex justify-end pt-3 text-sm font-normal">
						<button
							class="flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-base-900 px-2.5 text-xs font-normal text-base-0 transition hover:bg-base-1000 disabled:opacity-60 dark:bg-base-100 dark:text-base-900 dark:hover:bg-base-0 disabled:cursor-not-allowed"
							type="submit"
							disabled={loading}
						>
							{$i18n.t('Save')}

							{#if loading}
								<span class="shrink-0">
									<Spinner className="size-3" />
								</span>
							{/if}
						</button>
					</div>
				</form>
			</div>
		</div>
	</div>
</Modal>

<style>
	input::-webkit-outer-spin-button,
	input::-webkit-inner-spin-button {
		/* display: none; <- Crashes Chrome on hover */
		-webkit-appearance: none;
		margin: 0; /* <-- Apparently some margin are still there even though it's hidden */
	}
</style>
