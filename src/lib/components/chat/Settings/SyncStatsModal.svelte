<script lang="ts">
	import { Confetti } from 'svelte-confetti';
	import { toast } from 'svelte-sonner';
	import { getContext, onMount, onDestroy, tick } from 'svelte';

	import { exportChatStats, exportSingleChatStats, downloadChatStats } from '$lib/apis/chats';
	import { getVersion } from '$lib/apis';
	import type { Readable } from 'svelte/store';
	import type { i18n as I18n } from 'i18next';
	import { getErrorMessage } from '$lib/utils/airis/error_message';

	import { COMMUNITY_ORIGINS } from '$lib/constants';

	import Modal from '$lib/components/common/Modal.svelte';
	import Tooltip from '$lib/components/common/Tooltip.svelte';
	import XMark from '$lib/components/icons/XMark.svelte';
	import Spinner from '$lib/components/common/Spinner.svelte';

	const i18n = getContext<Readable<I18n>>('i18n');

	export let show = false;
	type SyncRequest = {
		requestId?: string | number | null;
		searchParams?: { updated_at?: number };
		lastSyncedChatUpdatedAt?: number;
	};
	export let eventData: SyncRequest | 'export:stats' | null = null;
	export let openerOrigin: string | null = null;
	$: syncRequest = typeof eventData === 'object' ? eventData : null;

	// Consent belongs to this exact window/origin and is revoked by cancellation.
	let sharingOpener: Window | null = null;
	let sharingOrigin: string | null = null;
	let sharingRequestId: string | number | null = null;
	let operation = 0;
	const allowedOrigin = (origin: string | null): boolean =>
		origin !== null && [window.location.origin, ...COMMUNITY_ORIGINS].includes(origin);
	const revokeSharing = (): void => {
		operation += 1;
		sharingOpener = null;
		sharingOrigin = null;
	};

	// Verification is allowed only after the user has chosen Sync.
	const handleMessage = async (event: MessageEvent<unknown>): Promise<void> => {
		if (
			!sharingOrigin ||
			event.origin !== sharingOrigin ||
			event.source !== sharingOpener ||
			window.opener !== sharingOpener ||
			!allowedOrigin(event.origin)
		)
			return;
		const data = event.data;
		if (
			typeof data !== 'object' ||
			data === null ||
			!('type' in data) ||
			data.type !== 'verify:chat'
		)
			return;
		const nested = 'data' in data ? data.data : null;
		const nestedId =
			typeof nested === 'object' && nested !== null && 'id' in nested ? nested.id : null;
		const chatId = nestedId ?? ('id' in data ? data.id : null);
		if (typeof chatId !== 'string' || !chatId) return;
		const requestId =
			'requestId' in data &&
			(typeof data.requestId === 'string' || typeof data.requestId === 'number')
				? data.requestId
				: null;
		const current = operation,
			target = sharingOpener,
			origin = sharingOrigin;
		try {
			const res = await exportSingleChatStats(localStorage.token, chatId);
			if (current === operation && target === window.opener && res) {
				target?.postMessage({ type: 'verify:chat:response', data: res, chatId, requestId }, origin);
			}
		} catch (err: unknown) {
			if (current !== operation || target !== window.opener) return;
			console.error('Failed to verify chat:', err);
			target?.postMessage(
				{
					type: 'verify:chat:error',
					error: getErrorMessage(err) || 'Failed to verify chat',
					chatId,
					requestId
				},
				origin
			);
		}
	};

	// Watch for modal visibility changes to notify opener
	$: if (show && window.opener) {
		window.opener.postMessage('loaded', '*');
	}

	onMount(() => {
		if (!openerOrigin && document.referrer) {
			try {
				const origin = new URL(document.referrer).origin;
				if (allowedOrigin(origin)) openerOrigin = origin;
			} catch {
				// An invalid referrer cannot authorize sharing.
			}
		}
		window.addEventListener('message', handleMessage);
	});

	onDestroy(() => {
		cancelOperation();
		window.removeEventListener('message', handleMessage);
	});

	// State
	let syncing = false;
	let downloading = false;
	let completed = false;
	let error = false;
	let errorMessage = '';

	// Progress tracking
	let processedItemsCount = 0;
	let total = 0;

	// Download controller for cancellation
	let downloadController: AbortController | null = null;

	// Sync mode: 'incremental' or 'full'
	let syncMode: 'incremental' | 'full' = 'incremental';

	// Reactive progress percentage
	$: progressPercent =
		total > 0 ? Math.min(Math.round((processedItemsCount / total) * 100), 100) : 0;

	// Helper to send postMessage to opener
	const postToOpener = (message: object): void => {
		if (sharingOpener && sharingOrigin && window.opener === sharingOpener) {
			sharingOpener.postMessage({ ...message, requestId: sharingRequestId }, sharingOrigin);
		}
	};

	// Reset all state
	const resetState = (): void => {
		revokeSharing();
		syncing = false;
		downloading = false;
		completed = false;
		error = false;
		errorMessage = '';
		processedItemsCount = 0;
		total = 0;
		downloadController = null;
	};

	// Handle error state
	const handleError = (message: string): void => {
		console.error('Sync error:', message);
		errorMessage = message;
		error = true;
		syncing = false;
		downloading = false;
		postToOpener({ type: 'sync:error', error: message });
	};

	// Cancel ongoing operations
	const cancelOperation = (): void => {
		if (syncing) postToOpener({ type: 'sync:error', error: 'User cancelled the operation' });
		revokeSharing();
		if (downloadController) {
			downloadController.abort();
			downloadController = null;
		}
		syncing = false;
		downloading = false;
	};

	// Sync stats to opener window
	const syncStats = async (): Promise<void> => {
		if (syncing) return;
		if (!window.opener || !allowedOrigin(openerOrigin)) {
			handleError('Open synchronization from a trusted community window.');
			return;
		}
		const current = ++operation;
		sharingOpener = window.opener;
		sharingOrigin = openerOrigin;
		const request = syncRequest;
		sharingRequestId = request?.requestId ?? null;
		completed = false;
		if (window.opener) {
			window.opener.focus();
		}
		postToOpener({ type: 'sync:start' });

		syncing = true;
		error = false;
		errorMessage = '';
		processedItemsCount = 0;
		total = 0;

		try {
			// Get version info
			const versionRes = await getVersion(localStorage.token).catch((err) => {
				console.error('Failed to get version:', err);
				return null;
			});

			if (current !== operation) return;

			if (versionRes) {
				postToOpener({ type: 'sync:version', data: versionRes });
			}

			// Paginate through stats
			let page = 1;
			let allItemsLoaded = false;

			while (!allItemsLoaded) {
				// Build search params, include updated_at for incremental mode
				const searchParams = { ...(request?.searchParams ?? {}) };
				if (syncMode === 'incremental' && request?.lastSyncedChatUpdatedAt) {
					searchParams.updated_at = request.lastSyncedChatUpdatedAt;
				}

				const res = await exportChatStats(localStorage.token, page, searchParams).catch((err) => {
					throw new Error(err?.detail || err?.message || 'Failed to export chat stats');
				});

				if (current !== operation) return;
				if (!res) {
					throw new Error('Failed to fetch stats data');
				}

				processedItemsCount += res.items.length;
				total = res.total;

				// Allow UI to repaint
				await tick();

				if (current !== operation) return;
				if (window.opener && res.items.length > 0) {
					postToOpener({ type: 'sync:stats:chats', data: res });
				}

				if (processedItemsCount >= total || res.items.length === 0) {
					allItemsLoaded = true;
				} else {
					page += 1;
				}
			}

			// Success
			postToOpener({ type: 'sync:complete' });
			syncing = false;
			completed = true;
		} catch (err: unknown) {
			if (current !== operation) return;
			handleError(getErrorMessage(err) || 'An unexpected error occurred');
		}
	};

	// Download stats as JSON file
	const downloadHandler = async (): Promise<void> => {
		if (downloading) {
			cancelOperation();
			return;
		}

		if (syncing) return;
		revokeSharing();
		const current = operation;
		let controller: AbortController | null = null;
		completed = false;
		downloading = true;
		syncing = true;
		error = false;
		errorMessage = '';
		processedItemsCount = 0;
		total = 0;

		try {
			// Get total count first (no filters for download - get all)
			const initialRes = await exportChatStats(localStorage.token, 1, {}).catch(() => null);

			if (current !== operation) return;
			if (initialRes?.total) {
				total = initialRes.total;
			}

			// Allow UI to show the total
			await tick();

			// Get version for filename
			const versionRes = await getVersion(localStorage.token).catch(() => null);
			if (current !== operation) return;
			const version = versionRes?.version ?? '0.0.0';
			const filename = `airis-stats-${version}-${Date.now()}.json`;

			// Start streaming download
			const searchParams = syncRequest?.searchParams ?? {};
			const [res, responseController] = await downloadChatStats(
				localStorage.token,
				searchParams.updated_at
			).catch((err) => {
				throw new Error(
					err?.detail || 'Failed to connect to the server. Please check your connection.'
				);
			});

			controller = responseController;
			if (current !== operation) return;
			if (!res) {
				throw new Error('Failed to start download. The server may be unavailable.');
			}

			downloadController = controller;
			if (!res.ok || !res.body) throw new Error('Failed to download chat stats.');
			const reader = res.body.getReader();
			const decoder = new TextDecoder('utf-8', { fatal: true });

			const items: unknown[] = [];
			let buffer = '';

			for (;;) {
				const { done, value } = await reader.read();
				if (current !== operation) return;
				if (done) break;

				buffer += decoder.decode(value, { stream: true });
				const lines = buffer.split('\n');
				buffer = lines.pop() || '';

				for (const line of lines) {
					if (line.trim() !== '') {
						items.push(JSON.parse(line));
						processedItemsCount += 1;
					}
				}

				// Allow UI to repaint after each chunk
				await tick();
			}

			buffer += decoder.decode();

			// Process remaining buffer
			if (buffer.trim() !== '') {
				items.push(JSON.parse(buffer));
				processedItemsCount += 1;
			}

			// Trigger download if not cancelled
			if (downloading) {
				const blob = new Blob([JSON.stringify(items)], { type: 'application/json' });
				const url = window.URL.createObjectURL(blob);
				const a = document.createElement('a');
				a.href = url;
				a.download = filename;
				document.body.appendChild(a);
				a.click();
				document.body.removeChild(a);
				window.URL.revokeObjectURL(url);
			}
		} catch (err: unknown) {
			if (current !== operation) return;
			// Don't show error if user cancelled the download
			if (
				(typeof err === 'object' && err !== null && 'name' in err && err.name === 'AbortError') ||
				getErrorMessage(err).includes('aborted')
			) {
				// User cancelled - just reset state silently
			} else {
				handleError(getErrorMessage(err) || 'Download failed. Please try again.');
				toast.error(errorMessage);
			}
		} finally {
			controller?.abort();
			if (current === operation) {
				downloading = false;
				syncing = false;
				downloadController = null;
			}
		}
	};

	$: if (!show && (sharingOrigin || syncing)) cancelOperation();

	// Close modal and reset state
	const closeModal = (): void => {
		cancelOperation();
		show = false;
		resetState();
	};
</script>

<Modal
	ariaLabel={$i18n.t('Sync Usage Stats')}
	bind:show
	size="md"
	className="bg-base-0 dark:bg-base-900 rounded-3xl"
>
	<div class="w-full">
		{#if completed}
			<div class="px-4 py-4">
				<div class="text-sm font-medium mb-1">{$i18n.t('Sync Complete!')}</div>
				<div class="mb-3 text-xs text-base-500">
					{$i18n.t('Your usage stats have been successfully synced.')}
				</div>

				<Confetti x={[-0.5, 0.5]} y={[0.25, 1]} />

				<div class="flex justify-end">
					<button
						class="flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-base-900 px-2.5 text-xs font-normal text-base-0 transition hover:bg-base-1000 disabled:opacity-60 dark:bg-base-100 dark:text-base-900 dark:hover:bg-base-0"
						on:click={closeModal}
					>
						{$i18n.t('Done')}
					</button>
				</div>
			</div>
		{:else if error}
			<div class="px-4 py-4">
				<div class="text-sm font-medium mb-1">{$i18n.t('Sync Failed')}</div>
				<div class="mb-3 text-xs text-base-500">
					{errorMessage || $i18n.t('There was an error syncing your stats. Please try again.')}
				</div>

				<div class="flex justify-end">
					<button
						class="flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-base-900 px-2.5 text-xs font-normal text-base-0 transition hover:bg-base-1000 disabled:opacity-60 dark:bg-base-100 dark:text-base-900 dark:hover:bg-base-0"
						on:click={() => {
							error = false;
							errorMessage = '';
						}}
					>
						{$i18n.t('Try Again')}
					</button>
				</div>
			</div>
		{:else}
			<div class="flex justify-between px-4 pt-3 pb-1">
				<div class="text-sm font-medium self-center">{$i18n.t('Sync Usage Stats')}</div>
				<button
					class="self-center rounded-lg py-1 text-base-500 transition hover:text-base-700 dark:text-base-400 dark:hover:text-base-200 px-0"
					aria-label={$i18n.t('Close modal')}
					on:click={() => {
						show = false;
					}}
					disabled={syncing}
				>
					<XMark className={'size-4'} />
				</button>
			</div>

			<div class="px-5 pt-2 pb-5">
				<div class="text-sm text-base-500 dark:text-base-400">
					<!-- LICENSE covers this Open WebUI Community wordmark.
					Do not alter, remove, obscure, or replace it except as LICENSE permits:
					https://docs.openwebui.com/license. -->
					{$i18n.t('Do you want to sync your usage stats with Open WebUI Community?')}
				</div>

				<div class="mt-2 text-xs text-base-500">
					<!-- LICENSE covers this Open WebUI wordmark.
					Do not alter, remove, obscure, or replace it except as LICENSE permits:
					https://docs.openwebui.com/license. -->
					{$i18n.t(
						'Participate in community leaderboards and evaluations! Syncing aggregated usage stats helps drive research and improvements to Airis. Your privacy is paramount: no message content is ever shared.'
					)}
				</div>

				<div class="mt-3 text-xs text-base-500">
					<div class="mb-1 font-normal text-base-800 dark:text-base-200">
						{$i18n.t('What is shared:')}
					</div>
					<ul class="list-disc list-inside space-y-0.5 ms-1 mb-2">
						<!-- LICENSE covers this Open WebUI wordmark.
						Do not alter, remove, obscure, or replace it except as LICENSE permits:
						https://docs.openwebui.com/license. -->
						<li>{$i18n.t('Open WebUI version')}</li>
						<li>{$i18n.t('Model names and usage frequency')}</li>
						<li>{$i18n.t('Message counts and response timestamps')}</li>
						<li>{$i18n.t('Content lengths (character counts only)')}</li>
						<li>{$i18n.t('User ratings (thumbs up/down)')}</li>
					</ul>

					<div class="mb-1 font-normal text-base-800 dark:text-base-200">
						{$i18n.t('What is NOT shared:')}
					</div>
					<ul class="list-disc list-inside space-y-0.5 ms-1">
						<li>{$i18n.t('Your message text or inputs')}</li>
						<li>{$i18n.t('Model responses or outputs')}</li>
						<li>{$i18n.t('Uploaded files or images')}</li>
					</ul>
				</div>

				{#if syncRequest?.lastSyncedChatUpdatedAt}
					<div class="mt-3">
						<Tooltip
							content={$i18n.t(
								'Syncs only chats with updates after your last sync timestamp. Disable to re-sync all chats.'
							)}
							placement="top-start"
						>
							<label class="flex items-center gap-2 text-xs cursor-pointer">
								<input
									type="checkbox"
									checked={syncMode === 'incremental'}
									on:change={(e) =>
										(syncMode = (e.target as HTMLInputElement).checked ? 'incremental' : 'full')}
									disabled={syncing}
									class="w-4 h-4 rounded border-base-300 dark:border-base-600"
								/>
								<span class="text-base-700 dark:text-base-300"
									>{$i18n.t('Only sync new/updated chats')}</span
								>
							</label>
						</Tooltip>
					</div>
				{/if}

				{#if syncing}
					<div class="mt-3 mx-1.5">
						<div class="text-xs text-base-500 mb-1 flex justify-between">
							<div>
								{downloading ? $i18n.t('Downloading stats...') : $i18n.t('Syncing stats...')}
							</div>
							<div>
								{#if total > 0}
									{processedItemsCount}/{total}
								{/if}
							</div>
						</div>
						<div class="w-full bg-base-200 rounded-full h-1.5 dark:bg-base-700 overflow-hidden">
							{#if total > 0}
								<div
									class="bg-base-900 dark:bg-base-100 h-1.5 rounded-full transition-all duration-300"
									style="width: {progressPercent}%"
								></div>
							{:else}
								<div
									class="bg-base-900 dark:bg-base-100 h-1.5 w-0 rounded-full animate-pulse"
								></div>
							{/if}
						</div>
					</div>
				{/if}

				<div class="mt-4 flex items-center justify-between gap-2">
					<div class="text-xs text-base-400 text-center me-auto">
						<button
							class="hover:underline px-2"
							type="button"
							on:click={downloadHandler}
							disabled={syncing && !downloading}
						>
							{downloading ? $i18n.t('Stop Download') : $i18n.t('Download as JSON')}
						</button>
					</div>

					<button
						class="flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-normal transition disabled:opacity-60 bg-base-100 text-base-600 hover:bg-base-200 disabled:cursor-not-allowed dark:bg-base-800 dark:text-base-400 dark:hover:bg-base-700"
						on:click={() => {
							if (syncing) {
								cancelOperation();
							} else {
								show = false;
							}
						}}
					>
						{$i18n.t('Cancel')}
					</button>

					<button
						class="flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-base-900 px-2.5 text-xs font-normal text-base-0 transition hover:bg-base-1000 disabled:opacity-60 dark:bg-base-100 dark:text-base-900 dark:hover:bg-base-0"
						on:click={syncStats}
						disabled={syncing}
					>
						{#if syncing && !downloading}
							<div class="flex items-center gap-2">
								<Spinner className="size-3" />
								<span>{$i18n.t('Syncing...')}</span>
							</div>
						{:else}
							{$i18n.t('Sync')}
						{/if}
					</button>
				</div>
			</div>
		{/if}
	</div>
</Modal>
