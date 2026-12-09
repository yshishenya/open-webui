<script>
	import { getContext, onMount, tick } from 'svelte';
	import ChevronRight from '$lib/components/icons/ChevronRight.svelte';
	import ModelSettingsLabel from '$lib/components/workspace/Models/ModelSettingsLabel.svelte';
	import { toast } from 'svelte-sonner';

	const i18n = getContext('i18n');

	import { config as appConfig, tools } from '$lib/stores';
	import { DEFAULT_CAPABILITIES } from '$lib/constants';
	import { getModelsConfig, setModelsConfig, setDefaultPromptSuggestions } from '$lib/apis/configs';
	import { getBackendConfig } from '$lib/apis';
	import { getTools } from '$lib/apis/tools';
	import { getLanguages } from '$lib/i18n';
	import { resolveLocalizedPromptSuggestions } from '$lib/utils/localizedContent';

	import AdvancedParams from '$lib/components/chat/Settings/Advanced/AdvancedParams.svelte';
	import Capabilities from '$lib/components/workspace/Models/Capabilities.svelte';
	import ToolsSelector from '$lib/components/workspace/Models/ToolsSelector.svelte';
	import MachineSelector from '$lib/components/workspace/Models/MachineSelector.svelte';
	import LanguageModeSelect from '$lib/components/common/LanguageModeSelect.svelte';
	import LocalizedPromptSuggestions from '$lib/components/workspace/Models/LocalizedPromptSuggestions.svelte';
	import { metaMachineIdOf } from '$lib/utils/machines';

	export let initHandler = () => {};
	export let dirty = false;

	let config = null;
	let loading = false;
	let expanded = false;
	let showCapabilities = false;
	let showParameters = false;
	let showPromptSuggestions = false;
	let savedSnapshot = '';

	let defaultCapabilities = {};
	let defaultFeatureIds = [];
	let toolIds = [];
	let machineId = '';
	let defaultParams = {};
	let builtinTools = {};
	let promptSuggestions = [];
	let useDefaultPromptSuggestions = false;
	let promptSuggestionsI18n = {};
	let languages = [];
	let editingLocale = '';

	$: configuredParams = Object.entries(defaultParams ?? {}).filter(
		([, value]) => value !== null && value !== '' && value !== undefined
	);
	$: hasMachine =
		$appConfig?.features?.enable_machines || $appConfig?.features?.enable_direct_integrations;
	$: enabledCapabilities = Object.entries(defaultCapabilities ?? {}).filter(([_, value]) => value);
	$: translatedPromptLocales = Object.entries(promptSuggestionsI18n ?? {})
		.filter(([, value]) => Array.isArray(value?.suggestion_prompts))
		.map(([locale]) => locale);
	$: editingLocaleLabel = languages.find((language) => language.code === editingLocale)?.title;

	const getSnapshot = () =>
		JSON.stringify({
			defaultCapabilities,
			defaultFeatureIds,
			toolIds,
			machineId,
			defaultParams: Object.fromEntries(configuredParams),
			builtinTools,
			promptSuggestions: useDefaultPromptSuggestions
				? null
				: promptSuggestions.filter((p) => p.content !== ''),
			promptSuggestionsI18n
		});

	const updateDirty = async () => {
		await tick();
		dirty = savedSnapshot !== '' && getSnapshot() !== savedSnapshot;
	};

	$: (toolIds, machineId, updateDirty());

	const resetPromptSuggestions = () => {
		useDefaultPromptSuggestions = true;
		promptSuggestions = resolveLocalizedPromptSuggestions(null, {});
		updateDirty();
	};

	const init = async () => {
		if (loading) return;
		loading = true;
		try {
			const savedConfig = await getModelsConfig(localStorage.token);
			if (!savedConfig) throw new Error('Models configuration unavailable');
			config = savedConfig;

			const savedMeta = config?.DEFAULT_MODEL_METADATA;
			if (savedMeta && Object.keys(savedMeta).length > 0) {
				defaultCapabilities = { ...DEFAULT_CAPABILITIES, ...(savedMeta.capabilities ?? {}) };
				defaultFeatureIds = savedMeta.defaultFeatureIds ?? [];
				builtinTools = savedMeta.builtinTools ?? {};
				toolIds = savedMeta.toolIds ?? [];
				machineId = metaMachineIdOf(savedMeta) ?? '';
			} else {
				defaultCapabilities = { ...DEFAULT_CAPABILITIES };
				defaultFeatureIds = [];
				builtinTools = {};
				toolIds = [];
				machineId = '';
			}

			await tools.set((await getTools(localStorage.token).catch(() => null)) ?? []);

			defaultParams = config?.DEFAULT_MODEL_PARAMS ?? {};
			useDefaultPromptSuggestions = $appConfig?.default_prompt_suggestions == null;
			promptSuggestions = resolveLocalizedPromptSuggestions($appConfig?.default_prompt_suggestions, {});
			promptSuggestionsI18n = $appConfig?.default_prompt_suggestions_i18n ?? {};
			languages = await getLanguages();
			savedSnapshot = getSnapshot();
			dirty = false;
		} catch {
			toast.error($i18n.t('Something went wrong :/'));
		} finally {
			loading = false;
		}
	};

	/** @returns {Promise<boolean>} */
	export const save = async () => {
		if (loading || !dirty) {
			return true;
		}

		try {
			// Order and model selection can change while this panel remains mounted.
			const currentConfig = await getModelsConfig(localStorage.token);
			if (!currentConfig) throw new Error('Models configuration unavailable');
			const res = await setModelsConfig(localStorage.token, {
				DEFAULT_MODELS: currentConfig.DEFAULT_MODELS ?? null,
				DEFAULT_PINNED_MODELS: currentConfig.DEFAULT_PINNED_MODELS ?? null,
				MODEL_ORDER_LIST: currentConfig.MODEL_ORDER_LIST ?? [],
				DEFAULT_MODEL_METADATA: {
					capabilities: defaultCapabilities,
					...(defaultFeatureIds.length > 0 ? { defaultFeatureIds } : {}),
					...(Object.keys(builtinTools).length > 0 ? { builtinTools } : {}),
					...(toolIds.length > 0 ? { toolIds } : {}),
					...(machineId ? { machineId } : {})
				},
				DEFAULT_MODEL_PARAMS: Object.fromEntries(configuredParams)
			});
			if (!res) throw new Error('Models configuration save failed');
			config = res;
			const savedSuggestions = await setDefaultPromptSuggestions(
				localStorage.token,
				useDefaultPromptSuggestions ? null : promptSuggestions.filter((p) => p.content !== ''),
				promptSuggestionsI18n
			);
			if (!savedSuggestions) throw new Error('Prompt suggestions save failed');
			const backendConfig = await getBackendConfig();
			if (!backendConfig) throw new Error('Backend configuration unavailable');
			await appConfig.set(backendConfig);
			await initHandler();
			useDefaultPromptSuggestions = savedSuggestions.suggestions == null;
			promptSuggestions = resolveLocalizedPromptSuggestions(savedSuggestions.suggestions, {});
			promptSuggestionsI18n = savedSuggestions.i18n ?? {};
			savedSnapshot = getSnapshot();
			dirty = false;
			toast.success($i18n.t('Models configuration saved successfully'));
			return true;
		} catch {
			toast.error($i18n.t('Something went wrong :/'));
			return false;
		}
	};

	onMount(async () => {
		await init();
	});
</script>

<div class="shrink-0 -mx-1">
	<button
		class="flex w-full items-center justify-between gap-2 rounded-md px-1 py-1.5 text-start text-xs font-normal text-base-600 focus-visible:outline focus-visible:outline-2 dark:text-base-400"
		type="button"
		aria-expanded={expanded}
		on:click={() => (expanded = !expanded)}
	>
		<ModelSettingsLabel
			label={$i18n.t('settings.admin.models.defaults.modelDefaults.label')}
			description={$i18n.t(
				'Set default capabilities, parameters, and prompt suggestions for models. Individual model settings can override these defaults.'
			)}
		/>
		<ChevronRight
			className={`size-3 text-base-400 transition-transform ${expanded ? 'rotate-90' : ''}`}
		/>
	</button>

	{#if expanded}
		{#if loading}
			<div class="py-1 text-xs text-base-500 dark:text-base-400">{$i18n.t('Loading...')}</div>
		{:else}
			<div class="space-y-0 ps-3">
				<div>
					<button
						class="flex w-full items-center justify-between gap-2 rounded-md px-1 py-1.5 text-start font-normal focus-visible:outline focus-visible:outline-2"
						type="button"
						aria-expanded={showCapabilities}
						on:click={() => {
							showCapabilities = !showCapabilities;
						}}
					>
						<span class="text-xs text-base-800 dark:text-base-200">
							<ModelSettingsLabel
								label={$i18n.t('settings.admin.models.defaults.modelCapabilities.label')}
								description={$i18n.t(
									'Set default capabilities, enabled features, and built-in tools for models. Individual models can override these settings.'
								)}
							/>
						</span>
						<ChevronRight
							className={`size-3 text-base-400 transition-transform ${showCapabilities ? 'rotate-90' : ''}`}
						/>
					</button>

					{#if showCapabilities}
						<div
							role="presentation"
							class="max-h-[24rem] overflow-y-auto pb-2 pl-3 pr-1 scrollbar-hover"
							on:click={updateDirty}
							on:change={updateDirty}
						>
							<Capabilities
								bind:capabilities={defaultCapabilities}
								functionCalling={defaultParams.function_calling}
								bind:defaultFeatureIds
								bind:builtinTools
							/>
						</div>
					{/if}
				</div>

				<ToolsSelector bind:selectedToolIds={toolIds} tools={$tools ?? []} />

				{#if defaultCapabilities.terminal && hasMachine}
					<MachineSelector
						bind:machineId
						description={$i18n.t(
							'Choose the machine selected by default for chats with models that do not set their own.'
						)}
					/>
				{/if}

				<div>
					<button
						class="flex w-full items-center justify-between gap-2 rounded-md px-1 py-1.5 text-start font-normal focus-visible:outline focus-visible:outline-2"
						type="button"
						aria-expanded={showParameters}
						on:click={() => {
							showParameters = !showParameters;
						}}
					>
						<span class="text-xs text-base-800 dark:text-base-200">
							<ModelSettingsLabel
								label={$i18n.t('settings.admin.models.defaults.modelParameters.label')}
								description={$i18n.t(
									'Set default generation parameters for models, such as temperature and token limits. Individual models can override these settings.'
								)}
							/>
						</span>
						<ChevronRight
							className={`size-3 text-base-400 transition-transform ${showParameters ? 'rotate-90' : ''}`}
						/>
					</button>

					{#if showParameters}
						<div
							role="presentation"
							class="max-h-[24rem] overflow-y-auto pb-2 pr-1 scrollbar-hover"
							on:click={updateDirty}
							on:change={updateDirty}
							on:input={updateDirty}
						>
							<AdvancedParams admin={true} custom={true} bind:params={defaultParams} />
						</div>
					{/if}
				</div>

				<div>
					<button
						class="flex w-full items-center justify-between gap-2 rounded-md px-1 py-1.5 text-start font-normal focus-visible:outline focus-visible:outline-2"
						type="button"
						aria-expanded={showPromptSuggestions}
						on:click={() => {
							showPromptSuggestions = !showPromptSuggestions;
						}}
					>
						<span class="text-xs text-base-800 dark:text-base-200">
							<ModelSettingsLabel
								label={$i18n.t('settings.admin.models.defaults.promptSuggestions.label')}
								description={$i18n.t(
									'Set the starter prompts shown in new chats when a model uses default prompt suggestions.'
								)}
							/>
						</span>
						<ChevronRight
							className={`size-3 text-base-400 transition-transform ${showPromptSuggestions ? 'rotate-90' : ''}`}
						/>
					</button>

					{#if showPromptSuggestions}
						<div
							role="presentation"
							class="max-h-[24rem] space-y-2 overflow-y-auto pb-2 pl-3 pr-1 scrollbar-hover"
							on:click={updateDirty}
							on:change={updateDirty}
							on:input={updateDirty}
						>
							<LocalizedPromptSuggestions
								bind:promptSuggestions
								bind:localizedPromptSuggestions={promptSuggestionsI18n}
								locale={editingLocale}
								localeLabel={editingLocaleLabel}
								onChange={() => {
									if (!editingLocale) useDefaultPromptSuggestions = false;
									updateDirty();
								}}
							>
								<svelte:fragment slot="label">
									{#if !editingLocale && !useDefaultPromptSuggestions}
										<button
											type="button"
											class="shrink-0 px-1 py-0.5 text-xs text-base-500 transition hover:text-base-700 dark:text-base-400 dark:hover:text-base-200"
											on:click={resetPromptSuggestions}
										>
											{$i18n.t('Reset to Defaults')}
										</button>
									{/if}
								</svelte:fragment>
								<LanguageModeSelect
									slot="language"
									bind:value={editingLocale}
									{languages}
									translatedLocales={translatedPromptLocales}
									className="w-fit max-w-[10rem]"
								/>
							</LocalizedPromptSuggestions>
						</div>
					{/if}
				</div>
			</div>
		{/if}
	{/if}
</div>
