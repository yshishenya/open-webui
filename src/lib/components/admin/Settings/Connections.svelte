<script lang="ts">
	import { getConnectionsCatalog } from '$lib/apis/configs';
	import { toast } from 'svelte-sonner';
	import { createEventDispatcher, onMount, onDestroy, getContext } from 'svelte';

	import GlobeAlt from '$lib/components/icons/GlobeAlt.svelte';
	import ChatBubble from '$lib/components/icons/ChatBubble.svelte';
	import ChatLines from '$lib/components/icons/ChatLines.svelte';
	import Server from '$lib/components/icons/Server.svelte';
	import Dropdown from '$lib/components/common/Dropdown.svelte';
	import DropdownMenu from '$lib/components/common/DropdownMenu.svelte';
	import ChevronRight from '$lib/components/icons/ChevronRight.svelte';
	import Search from '$lib/components/icons/Search.svelte';
	import XMark from '$lib/components/icons/XMark.svelte';
	import FilterMenu from '$lib/components/workspace/common/FilterMenu.svelte';
	import CatalogModal from '$lib/components/common/CatalogModal.svelte';
	import { catalogLogoImage } from '$lib/utils';
	const dispatch = createEventDispatcher();

	import { getOllamaConfig, updateOllamaConfig } from '$lib/apis/ollama';
	import { getOpenAIConfig, updateOpenAIConfig, getOpenAIModels } from '$lib/apis/openai';
	import { getModels as _getModels, getBackendConfig } from '$lib/apis';
	import { getConnectionsConfig, setConnectionsConfig } from '$lib/apis/configs';

	import { config, models, settings, user } from '$lib/stores';

	import Switch from '$lib/components/common/Switch.svelte';
	import Spinner from '$lib/components/common/Spinner.svelte';
	import Tooltip from '$lib/components/common/Tooltip.svelte';
	import ArrowPath from '$lib/components/icons/ArrowPath.svelte';
	import Plus from '$lib/components/icons/Plus.svelte';

	import OpenAIConnection from './Connections/OpenAIConnection.svelte';
	import AddConnectionModal from '$lib/components/AddConnectionModal.svelte';
	import OllamaConnection from './Connections/OllamaConnection.svelte';
	import AdminSettingRow from './AdminSettingRow.svelte';
	import AdminSettingSection from './AdminSettingSection.svelte';

	import type { Writable } from 'svelte/store';
	import type { i18n as I18n } from 'i18next';
	import type { OpenAIConfig } from '$lib/apis/openai';
	import type { OllamaConfig } from '$lib/apis/ollama';
	import type { ModelConnection, ModelConnectionConfig } from '$lib/utils/airis/frontend-contracts';
	import { getErrorMessage } from '$lib/utils/airis/error_message';
	const i18n = getContext<Writable<I18n>>('i18n');

	const getModels = async () => {
		const models = await _getModels(
			localStorage.token,
			$config?.features?.enable_direct_connections ? ($settings?.directConnections ?? null) : null,
			false,
			true
		);
		return models;
	};

	let OLLAMA_BASE_URLS: string[] = [];
	let OLLAMA_API_CONFIGS: Record<string, ModelConnectionConfig | null> = {};
	let OPENAI_API_KEYS: string[] = [];
	let OPENAI_API_BASE_URLS: string[] = [];
	let OPENAI_API_CONFIGS: Record<string, ModelConnectionConfig | null> = {};
	let ENABLE_OPENAI_API: boolean | null = null;
	let ENABLE_OLLAMA_API: boolean | null = null;
	type ConnectionsConfig = {
		ENABLE_DIRECT_CONNECTIONS: boolean;
		ENABLE_BASE_MODELS_CACHE: boolean;
	};
	let connectionsConfig: ConnectionsConfig | null = null;
	let savedConnections: ConnectionsConfig | null = null;
	let savedOpenAI: OpenAIConfig | null = null;
	let savedOllama: OllamaConfig | null = null;
	let savingOpenAI = false;
	let savingOllama = false;
	let savingConnections = false;
	let pipelineUrls: Record<string, boolean> = {};
	let showAddOpenAIConnectionModal = false;
	let showAddOllamaConnectionModal = false;
	// The add menu offers Open Responses-Compatible as its own choice, preselecting the Responses API.
	let addResponsesConnection = false;
	let showProviderCatalogModal = false;
	// A provider picked in Search providers, opened in Add Connection with its URL and API type filled in.
	let catalogConnection: any = null;

	// The two global switches sit under a collapsed Advanced row; each connection has its own switch.
	let showAdvanced = false;

	// Search, filter and sort over both connection types; each row keeps its index in its own list.
	let searchValue = '';
	let searchInput: HTMLInputElement;
	let typeFilter = '';
	let statusFilter = '';
	let sortOrder = '';
	$: connectionEntries = [
		...OPENAI_API_BASE_URLS.map((url, idx) => ({
			type: 'openai',
			idx,
			url,
			enabled: ENABLE_OPENAI_API && (OPENAI_API_CONFIGS?.[idx]?.enable ?? true)
		})),
		...OLLAMA_BASE_URLS.map((url, idx) => ({
			type: 'ollama',
			idx,
			url,
			enabled: ENABLE_OLLAMA_API && (OLLAMA_API_CONFIGS?.[idx]?.enable ?? true)
		}))
	];
	$: visibleConnections = connectionEntries
		.filter((entry) => !typeFilter || entry.type === typeFilter)
		.filter((entry) => !statusFilter || (statusFilter === 'enabled') === entry.enabled)
		.filter((entry) => entry.url.toLowerCase().includes(searchValue.trim().toLowerCase()))
		.sort((a, b) =>
			sortOrder === 'url'
				? a.url.localeCompare(b.url)
				: sortOrder === 'type'
					? a.type.localeCompare(b.type)
					: 0
		);

	const lifetime = new AbortController();
	onDestroy(() => lifetime.abort());
	let modelListRefreshing = false;

	const refreshModels = async (): Promise<void> => {
		try {
			const next = await getModels();
			if (!lifetime.signal.aborted) models.set(next);
		} catch (error) {
			if (!lifetime.signal.aborted) toast.error(getErrorMessage(error));
		}
	};
	const applyOpenAI = (value: OpenAIConfig): void => {
		savedOpenAI = structuredClone(value);
		ENABLE_OPENAI_API = value.ENABLE_OPENAI_API;
		OPENAI_API_BASE_URLS = value.OPENAI_API_BASE_URLS;
		OPENAI_API_KEYS = value.OPENAI_API_KEYS;
		OPENAI_API_CONFIGS = value.OPENAI_API_CONFIGS;
	};
	const applyOllama = (value: OllamaConfig): void => {
		savedOllama = structuredClone(value);
		ENABLE_OLLAMA_API = value.ENABLE_OLLAMA_API;
		OLLAMA_BASE_URLS = value.OLLAMA_BASE_URLS;
		OLLAMA_API_CONFIGS = value.OLLAMA_API_CONFIGS;
	};
	const updateOpenAIHandler = async (
		next: OpenAIConfig = {
			ENABLE_OPENAI_API,
			OPENAI_API_BASE_URLS,
			OPENAI_API_KEYS,
			OPENAI_API_CONFIGS
		}
	): Promise<boolean> => {
		if (savingOpenAI || ENABLE_OPENAI_API === null) return false;
		savingOpenAI = true;
		try {
			const snapshot = structuredClone(next);
			snapshot.OPENAI_API_BASE_URLS = snapshot.OPENAI_API_BASE_URLS.map((url) =>
				url.replace(/\/$/, '')
			);
			snapshot.OPENAI_API_KEYS = snapshot.OPENAI_API_BASE_URLS.map(
				(_, i) => snapshot.OPENAI_API_KEYS[i] ?? ''
			);
			const saved = await updateOpenAIConfig(localStorage.token, snapshot, lifetime.signal);
			if (!saved || lifetime.signal.aborted) return false;
			applyOpenAI(saved);
			toast.success($i18n.t('OpenAI API settings updated'));
			await refreshModels();
			return true;
		} catch (error) {
			if (!lifetime.signal.aborted) {
				ENABLE_OPENAI_API = savedOpenAI?.ENABLE_OPENAI_API ?? ENABLE_OPENAI_API;
				toast.error(getErrorMessage(error));
			}
			return false;
		} finally {
			savingOpenAI = false;
		}
	};
	const updateOllamaHandler = async (
		next: OllamaConfig = {
			ENABLE_OLLAMA_API,
			OLLAMA_BASE_URLS,
			OLLAMA_API_CONFIGS
		}
	): Promise<boolean> => {
		if (savingOllama || ENABLE_OLLAMA_API === null) return false;
		savingOllama = true;
		try {
			const snapshot = structuredClone(next);
			snapshot.OLLAMA_BASE_URLS = snapshot.OLLAMA_BASE_URLS.map((url) => url.replace(/\/$/, ''));
			const saved = await updateOllamaConfig(localStorage.token, snapshot, lifetime.signal);
			if (!saved || lifetime.signal.aborted) return false;
			applyOllama(saved);
			toast.success($i18n.t('Ollama API settings updated'));
			await refreshModels();
			return true;
		} catch (error) {
			if (!lifetime.signal.aborted) {
				ENABLE_OLLAMA_API = savedOllama?.ENABLE_OLLAMA_API ?? ENABLE_OLLAMA_API;
				toast.error(getErrorMessage(error));
			}
			return false;
		} finally {
			savingOllama = false;
		}
	};
	const updateConnectionsHandler = async (): Promise<void> => {
		if (!connectionsConfig || savingConnections) return;
		savingConnections = true;
		try {
			const saved: ConnectionsConfig | null = await setConnectionsConfig(
				localStorage.token,
				structuredClone(connectionsConfig)
			);
			if (!saved) throw new Error('Connections settings could not be saved.');
			if (lifetime.signal.aborted) return;
			connectionsConfig = saved;
			savedConnections = structuredClone(saved);
			toast.success($i18n.t('Connections settings updated'));
			await refreshModels();
			const next = await getBackendConfig();
			if (!lifetime.signal.aborted) config.set(next);
		} catch (error) {
			if (!lifetime.signal.aborted) {
				connectionsConfig = structuredClone(savedConnections);
				toast.error(getErrorMessage(error));
			}
		} finally {
			savingConnections = false;
		}
	};

	const refreshModelListHandler = async () => {
		modelListRefreshing = true;

		try {
			await models.set(await getModels());
			toast.success($i18n.t('Model list refreshed'));
		} catch (error) {
			toast.error(`${error}`);
		} finally {
			modelListRefreshing = false;
		}
	};

	const addOpenAIConnectionHandler = (connection: ModelConnection): Promise<boolean> =>
		updateOpenAIHandler({
			ENABLE_OPENAI_API,
			OPENAI_API_BASE_URLS: [...OPENAI_API_BASE_URLS, connection.url],
			OPENAI_API_KEYS: [...OPENAI_API_KEYS, connection.key],
			OPENAI_API_CONFIGS: {
				...OPENAI_API_CONFIGS,
				[OPENAI_API_BASE_URLS.length]: connection.config
			}
		});
	const addOllamaConnectionHandler = (connection: ModelConnection): Promise<boolean> =>
		updateOllamaHandler({
			ENABLE_OLLAMA_API,
			OLLAMA_BASE_URLS: [...OLLAMA_BASE_URLS, connection.url],
			OLLAMA_API_CONFIGS: {
				...OLLAMA_API_CONFIGS,
				[OLLAMA_BASE_URLS.length]: { ...connection.config, key: connection.key }
			}
		});
	const editOpenAIConnectionHandler = (
		idx: number,
		connection: ModelConnection
	): Promise<boolean> =>
		updateOpenAIHandler({
			ENABLE_OPENAI_API,
			OPENAI_API_BASE_URLS: OPENAI_API_BASE_URLS.map((url, i) =>
				i === idx ? connection.url : url
			),
			OPENAI_API_KEYS: OPENAI_API_KEYS.map((key, i) => (i === idx ? connection.key : key)),
			OPENAI_API_CONFIGS: { ...OPENAI_API_CONFIGS, [idx]: connection.config }
		});
	const editOllamaConnectionHandler = (
		idx: number,
		connection: ModelConnection
	): Promise<boolean> =>
		updateOllamaHandler({
			ENABLE_OLLAMA_API,
			OLLAMA_BASE_URLS: OLLAMA_BASE_URLS.map((url, i) => (i === idx ? connection.url : url)),
			OLLAMA_API_CONFIGS: {
				...OLLAMA_API_CONFIGS,
				[idx]: { ...connection.config, key: connection.key }
			}
		});
	const deleteOpenAIConnectionHandler = (idx: number): Promise<boolean> =>
		updateOpenAIHandler({
			ENABLE_OPENAI_API,
			OPENAI_API_BASE_URLS: OPENAI_API_BASE_URLS.filter((_, i) => i !== idx),
			OPENAI_API_KEYS: OPENAI_API_KEYS.filter((_, i) => i !== idx),
			OPENAI_API_CONFIGS: Object.fromEntries(
				OPENAI_API_BASE_URLS.filter((_, i) => i !== idx).map((_, i) => [
					i,
					OPENAI_API_CONFIGS[i < idx ? i : i + 1] ?? {}
				])
			)
		});
	const deleteOllamaConnectionHandler = (idx: number): Promise<boolean> =>
		updateOllamaHandler({
			ENABLE_OLLAMA_API,
			OLLAMA_BASE_URLS: OLLAMA_BASE_URLS.filter((_, i) => i !== idx),
			OLLAMA_API_CONFIGS: Object.fromEntries(
				OLLAMA_BASE_URLS.filter((_, i) => i !== idx).map((_, i) => [
					i,
					OLLAMA_API_CONFIGS[i < idx ? i : i + 1] ?? {}
				])
			)
		});
	onMount(async () => {
		if ($user?.role !== 'admin') return;
		try {
			const [ollama, openai, connections] = await Promise.all([
				getOllamaConfig(localStorage.token, lifetime.signal),
				getOpenAIConfig(localStorage.token, lifetime.signal),
				getConnectionsConfig(localStorage.token)
			]);
			if (lifetime.signal.aborted) return;
			for (const [i, url] of openai.OPENAI_API_BASE_URLS.entries())
				openai.OPENAI_API_CONFIGS[i] ??= openai.OPENAI_API_CONFIGS[url] ?? {};
			for (const [i, url] of ollama.OLLAMA_BASE_URLS.entries())
				ollama.OLLAMA_API_CONFIGS[i] ??= ollama.OLLAMA_API_CONFIGS[url] ?? {};
			applyOpenAI(openai);
			applyOllama(ollama);
			connectionsConfig = connections;
			savedConnections = structuredClone(connections);
			if (ENABLE_OPENAI_API)
				await Promise.all(
					OPENAI_API_BASE_URLS.map(async (url, idx) => {
						if (OPENAI_API_CONFIGS[idx]?.enable === false) return;
						try {
							const res = await getOpenAIModels(localStorage.token, idx);
							if (!lifetime.signal.aborted && res?.pipelines) pipelineUrls[url] = true;
						} catch (error) {
							if (!lifetime.signal.aborted) toast.error(getErrorMessage(error));
						}
					})
				);
		} catch (error) {
			if (!lifetime.signal.aborted) toast.error(getErrorMessage(error));
		}
	});
	const submitHandler = async (): Promise<void> => {
		if (!(await updateOpenAIHandler()) || !(await updateOllamaHandler())) return;
		try {
			const next = await getBackendConfig();
			if (!lifetime.signal.aborted) {
				config.set(next);
				dispatch('save');
			}
		} catch (error) {
			if (!lifetime.signal.aborted) toast.error(getErrorMessage(error));
		}
	};
</script>

<AddConnectionModal
	responses={addResponsesConnection}
	connection={catalogConnection}
	bind:show={showAddOpenAIConnectionModal}
	onSubmit={addOpenAIConnectionHandler}
/>

<CatalogModal
	bind:show={showProviderCatalogModal}
	title={$i18n.t('settings.admin.connections.searchProviders.label')}
	emptyText={$i18n.t('No providers found')}
	load={async () => (await getConnectionsCatalog(localStorage.token)).providers}
	subtitle={(provider) => new URL(provider.base_url).host}
	tooltip={(provider) => provider.base_url}
	badge={(provider) => (provider.protocol === 'responses' ? $i18n.t('Responses') : '')}
	onSelect={async (provider: any) => {
		catalogConnection = {
			url: provider.base_url,
			key: '',
			config: {
				...(provider.protocol === 'responses' ? { api_type: 'responses' } : {}),
				...(provider.logo_url
					? { profile_image_url: await catalogLogoImage(provider.logo_url) }
					: {})
			}
		};
		showAddOpenAIConnectionModal = true;
	}}
/>

<AddConnectionModal
	ollama
	bind:show={showAddOllamaConnectionModal}
	onSubmit={addOllamaConnectionHandler}
/>

<form class="flex h-full flex-col justify-between text-sm" on:submit|preventDefault={submitHandler}>
	<div class="flex-1 min-h-0 overflow-y-auto scrollbar-hover pe-1.5">
		{#if ENABLE_OPENAI_API !== null && ENABLE_OLLAMA_API !== null}
			<!-- $i18n.t('settings.admin.connections.sections.userConnections.title') -->
			<AdminSettingSection title={$i18n.t('settings.admin.connections.title')} first>
				<div class="flex shrink-0 items-center w-full gap-2">
					<div class="flex min-w-0 flex-1 items-center gap-1.5">
						<Search className="size-3.5 shrink-0 text-base-400 dark:text-base-600" />
						<input
							bind:this={searchInput}
							class="min-w-0 flex-1 bg-transparent py-0.5 text-xs text-base-700 outline-hidden placeholder:text-base-300 dark:text-base-300 dark:placeholder:text-base-700"
							bind:value={searchValue}
							placeholder={$i18n.t('Search')}
							aria-label={$i18n.t('Search')}
						/>
						{#if searchValue}
							<button
								class="rounded-full py-0.5 text-base-500 transition hover:text-base-900 dark:text-base-400 dark:hover:text-base-100"
								type="button"
								aria-label={$i18n.t('Clear search')}
								on:click={() => {
									searchValue = '';
									searchInput?.focus();
								}}
							>
								<XMark className="size-3" strokeWidth="2" />
							</button>
						{/if}
					</div>
					<div class="flex shrink-0 items-center gap-1">
						<FilterMenu
							sections={[
								{
									label: $i18n.t('Type'),
									value: typeFilter,
									items: [
										{
											value: 'openai',
											label: $i18n.t('settings.admin.connections.openaiApi.label')
										},
										{
											value: 'ollama',
											label: $i18n.t('settings.admin.connections.ollamaApi.label')
										}
									],
									onChange: (value) => (typeFilter = value)
								},
								{
									label: $i18n.t('Status'),
									value: statusFilter,
									items: [
										{ value: 'enabled', label: $i18n.t('Enabled') },
										{ value: 'disabled', label: $i18n.t('Disabled') }
									],
									onChange: (value) => (statusFilter = value)
								},
								{
									label: $i18n.t('Sort'),
									value: sortOrder,
									items: [
										{ value: 'url', label: $i18n.t('URL') },
										{ value: 'type', label: $i18n.t('Type') }
									],
									onChange: (value) => (sortOrder = value)
								}
							]}
						/>
						<Dropdown closeOnSelect align="end">
							<button
								class="relative flex size-6.5 shrink-0 items-center justify-center rounded-full border border-base-100 bg-base-50/60 text-base-500 transition-colors hover:bg-base-100 hover:text-base-900 aria-expanded:bg-base-100 aria-expanded:text-base-900 dark:border-base-850 dark:bg-base-850/50 dark:text-base-400 dark:hover:bg-base-850 dark:hover:text-base-0 dark:aria-expanded:bg-base-850 dark:aria-expanded:text-base-0"
								type="button"
								aria-label={$i18n.t('settings.admin.connections.addConnection.label')}
								title={$i18n.t('settings.admin.connections.addConnection.label')}
							>
								<Plus className="size-3.5" />
							</button>

							<div slot="content">
								<DropdownMenu className="min-w-[10.625rem] shadow-sm">
									{#if !$config?.features?.offline_mode}
										<button
											class="flex h-[1.6875rem] w-full cursor-pointer select-none items-center gap-2 rounded-xl bg-transparent px-2 text-[0.8125rem] hover:text-base-900 dark:hover:text-base-100"
											type="button"
											on:click={() => (showProviderCatalogModal = true)}
										>
											<GlobeAlt className="size-3.5 shrink-0" />
											{$i18n.t('settings.admin.connections.searchProviders.label')}
										</button>
									{/if}
									{#if !$config?.features?.offline_mode}
										<hr class="mx-1 my-0.5 border-base-50/30 dark:border-base-800/30" />
									{/if}
									<button
										class="flex h-[1.6875rem] w-full cursor-pointer select-none items-center gap-2 rounded-xl bg-transparent px-2 text-[0.8125rem] hover:text-base-900 dark:hover:text-base-100"
										type="button"
										on:click={() => {
											catalogConnection = null;
											addResponsesConnection = false;
											showAddOpenAIConnectionModal = true;
										}}
									>
										<ChatBubble className="size-3.5 shrink-0" />
										{$i18n.t('settings.admin.connections.openaiApi.label')} ({$i18n.t(
											'Chat Completions'
										)})
									</button>
									<button
										class="flex h-[1.6875rem] w-full cursor-pointer select-none items-center gap-2 rounded-xl bg-transparent px-2 text-[0.8125rem] hover:text-base-900 dark:hover:text-base-100"
										type="button"
										on:click={() => {
											catalogConnection = null;
											addResponsesConnection = true;
											showAddOpenAIConnectionModal = true;
										}}
									>
										<ChatLines className="size-3.5 shrink-0" />
										{$i18n.t('settings.admin.connections.openaiApi.label')} ({$i18n.t('Responses')})
									</button>
									<button
										class="flex h-[1.6875rem] w-full cursor-pointer select-none items-center gap-2 rounded-xl bg-transparent px-2 text-[0.8125rem] hover:text-base-900 dark:hover:text-base-100"
										type="button"
										on:click={() => (showAddOllamaConnectionModal = true)}
									>
										<Server className="size-3.5 shrink-0" />
										{$i18n.t('settings.admin.connections.ollamaApi.label')}
									</button>
								</DropdownMenu>
							</div>
						</Dropdown>
					</div>
				</div>

				<div class="flex flex-col gap-2">
					{#each visibleConnections as entry (`${entry.type}-${entry.idx}`)}
						<div
							class:opacity-50={entry.type === 'openai' ? !ENABLE_OPENAI_API : !ENABLE_OLLAMA_API}
						>
							{#if entry.type === 'openai'}
								<OpenAIConnection
									url={OPENAI_API_BASE_URLS[entry.idx]}
									key={OPENAI_API_KEYS[entry.idx]}
									config={OPENAI_API_CONFIGS[entry.idx]}
									pipeline={pipelineUrls[entry.url] ? true : false}
									onSubmit={(connection) => editOpenAIConnectionHandler(entry.idx, connection)}
									onDelete={() => deleteOpenAIConnectionHandler(entry.idx)}
								/>
							{:else}
								<OllamaConnection
									url={OLLAMA_BASE_URLS[entry.idx]}
									config={OLLAMA_API_CONFIGS[entry.idx]}
									idx={entry.idx}
									onSubmit={(connection) => editOllamaConnectionHandler(entry.idx, connection)}
									onDelete={() => deleteOllamaConnectionHandler(entry.idx)}
								/>
							{/if}
						</div>
					{:else}
						<div class="text-xs text-base-500 dark:text-base-400">
							{$i18n.t('No results found')}
						</div>
					{/each}
				</div>

				<div class="-mx-1">
					<button
						class="flex w-full items-center justify-between gap-2 rounded-md px-1 py-1.5 text-start text-xs font-normal text-base-600 focus-visible:outline focus-visible:outline-2 dark:text-base-400"
						type="button"
						aria-expanded={showAdvanced}
						on:click={() => (showAdvanced = !showAdvanced)}
					>
						<span>{$i18n.t('Advanced')}</span>
						<ChevronRight
							className={`size-3 text-base-400 transition-transform ${showAdvanced ? 'rotate-90' : ''}`}
						/>
					</button>

					{#if showAdvanced}
						<div class="flex flex-col gap-2 pb-2 ps-4 pe-1 pt-1">
							<AdminSettingRow
								label={$i18n.t('settings.admin.connections.openaiApi.label')}
								description={$i18n.t('settings.admin.connections.openaiApi.description')}
								let:labelId
							>
								<Switch
									disabled={savingOpenAI}
									bind:state={ENABLE_OPENAI_API}
									on:change={async () => {
										updateOpenAIHandler();
									}}
									ariaLabelledbyId={labelId}
								/>
							</AdminSettingRow>
							<AdminSettingRow
								label={$i18n.t('settings.admin.connections.ollamaApi.label')}
								description={$i18n.t('settings.admin.connections.ollamaApi.description')}
								let:labelId
							>
								<Switch
									disabled={savingOllama}
									bind:state={ENABLE_OLLAMA_API}
									on:change={async () => {
										updateOllamaHandler();
									}}
									ariaLabelledbyId={labelId}
								/>
							</AdminSettingRow>
						</div>
					{/if}
				</div>
			</AdminSettingSection>
			{#if connectionsConfig}
			<AdminSettingSection
				title={$i18n.t('settings.admin.connections.sections.userConnections.title')}
			>
				<AdminSettingRow
					label={$i18n.t('settings.admin.connections.directConnections.label')}
					description={$i18n.t('settings.admin.connections.directConnections.description')}
					let:labelId
				>
					<Switch
						disabled={savingConnections}
						bind:state={connectionsConfig.ENABLE_DIRECT_CONNECTIONS}
						on:change={async () => {
							updateConnectionsHandler();
						}}
						ariaLabelledbyId={labelId}
					/>
				</AdminSettingRow>

				<AdminSettingRow
					label={$i18n.t('settings.admin.connections.cacheBaseModelList.label')}
					description={$i18n.t('settings.admin.connections.cacheBaseModelList.description')}
					let:labelId
				>
					<div class="flex items-center gap-1.5">
						{#if connectionsConfig.ENABLE_BASE_MODELS_CACHE}
							<Tooltip content={$i18n.t('settings.admin.connections.refreshModels.label')}>
								<button
									class="flex size-6 items-center justify-center rounded-lg text-gray-400 transition-colors hover:bg-black/5 hover:text-gray-700 disabled:cursor-not-allowed disabled:opacity-50 dark:text-gray-600 dark:hover:bg-white/5 dark:hover:text-gray-300"
									type="button"
									disabled={modelListRefreshing}
									on:click={refreshModelListHandler}
									aria-label={$i18n.t('settings.admin.connections.refreshModels.label')}
								>
									{#if modelListRefreshing}
										<Spinner className="size-3.5" />
									{:else}
										<ArrowPath className="size-4" />
									{/if}
								</button>
							</Tooltip>
						{/if}

						<Switch
							disabled={savingConnections}
							bind:state={connectionsConfig.ENABLE_BASE_MODELS_CACHE}
							on:change={async () => {
								updateConnectionsHandler();
							}}
							ariaLabelledbyId={labelId}
						/>
					</div>
				</AdminSettingRow>
			</AdminSettingSection>
			{/if}
		{:else}
			<div class="flex h-full justify-center">
				<div class="my-auto">
					<Spinner className="size-5" />
				</div>
			</div>
		{/if}
	</div>

	<div class="flex justify-end pt-3 text-sm font-normal">
		<button
			class="flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-base-900 px-2.5 text-xs font-normal text-base-0 transition hover:bg-base-1000 disabled:opacity-60 dark:bg-base-100 dark:text-base-900 dark:hover:bg-base-0"
			disabled={savingOpenAI || savingOllama || ENABLE_OPENAI_API === null || ENABLE_OLLAMA_API === null}
			type="submit"
		>
			{$i18n.t('Save')}
		</button>
	</div>
</form>
