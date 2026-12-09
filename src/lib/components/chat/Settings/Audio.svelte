<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { createEventDispatcher, onMount, onDestroy, getContext } from 'svelte';

	import { settings, config, visibleControls, type Settings } from '$lib/stores';
	import { getVoices as _getVoices } from '$lib/apis/audio';
	import type { Writable } from 'svelte/store';
	import type { i18n as i18nType } from 'i18next';
	import type { KokoroTTS } from 'kokoro-js';
	import type { SpeechSettings } from '$lib/utils/airis/frontend-contracts';

	import Switch from '$lib/components/common/Switch.svelte';
	import Spinner from '$lib/components/common/Spinner.svelte';
	import Tooltip from '$lib/components/common/Tooltip.svelte';
	import UserSettingField from './UserSettingField.svelte';
	import UserSettingRow from './UserSettingRow.svelte';
	import SettingsSelect from '$lib/components/common/SettingsSelect.svelte';
	import UserSettingSection from './UserSettingSection.svelte';
	const dispatch = createEventDispatcher();

	const i18n = getContext<Writable<i18nType>>('i18n');

	export let saveSettings: (value: Partial<Settings>) => void | Promise<void>;

	// Audio
	let speechAutoSend = false;
	let responseAutoPlayback = false;
	let nonLocalVoices = false;

	let STTEngine = '';
	let STTLanguage = '';

	let TTSEngine = '';
	let TTSEngineConfig: NonNullable<NonNullable<SpeechSettings['tts']>['engineConfig']> = {};

	let TTSModel: KokoroTTS | null = null;
	type KokoroProgress = Parameters<
		NonNullable<NonNullable<Parameters<typeof KokoroTTS.from_pretrained>[1]>['progress_callback']>
	>[0];
	let TTSModelProgress: KokoroProgress | null = null;
	let TTSModelLoading = false;

	let voices: { id: string; name: string; localService?: boolean }[] = [];
	let destroyed = false;
	let mounted = false;
	let voiceRequest: AbortController | null = null;
	let modelGeneration = 0;
	let loadedDtype: typeof TTSEngineConfig.dtype | null = null;
	let modelLoad: {
		dtype: typeof TTSEngineConfig.dtype;
		promise: Promise<KokoroTTS | null>;
	} | null = null;
	let voice = '';
	let getVoicesLoop: ReturnType<typeof setInterval> | undefined;

	// Audio speed control
	let playbackRate = 1;
	const inputClass =
		'h-7 w-full rounded-lg border border-base-100/50 bg-base-50/40 px-2 text-xs text-base-700 outline-hidden transition-colors placeholder:text-base-300 focus:border-blue-400 dark:border-base-0/[0.04] dark:bg-base-0/[0.03] dark:text-base-300 dark:placeholder:text-base-700 dark:focus:border-blue-500';

	const releaseModel = (model: KokoroTTS): void => {
		void model.model
			.dispose()
			.catch((error: unknown) => console.error('Error releasing voice model:', error));
	};

	const loadKokoro = (): Promise<KokoroTTS | null> => {
		const dtype = TTSEngineConfig.dtype ?? 'fp32';
		if (TTSModel && loadedDtype === dtype) return Promise.resolve(TTSModel);
		if (modelLoad?.dtype === dtype) return modelLoad.promise;
		if (TTSModel) releaseModel(TTSModel);
		TTSModel = null;
		TTSModelProgress = null;
		TTSModelLoading = true;
		const generation = ++modelGeneration;
		const promise = (async (): Promise<KokoroTTS | null> => {
			try {
				const { KokoroTTS } = await import('kokoro-js');
				if (destroyed || modelGeneration !== generation) return null;
				const adapter = await (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu?.requestAdapter().catch(() => null);
				const model = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
					dtype,
					device: adapter ? 'webgpu' : 'wasm',
					progress_callback: (event): void => {
						if (!destroyed && modelGeneration === generation) TTSModelProgress = event;
					}
				});
				if (
					destroyed ||
					modelGeneration !== generation ||
					TTSEngine !== 'browser-kokoro' ||
					(TTSEngineConfig.dtype ?? 'fp32') !== dtype
				) {
					releaseModel(model);
					return null;
				}
				TTSModel = model;
				loadedDtype = dtype;
				return model;
			} catch (error) {
				if (!destroyed && modelGeneration === generation) toast.error(`${error}`);
				return null;
			} finally {
				if (modelGeneration === generation) {
					modelLoad = null;
					TTSModelLoading = false;
				}
			}
		})();
		modelLoad = { dtype, promise };
		return promise;
	};

	const getVoices = async (): Promise<void> => {
		if (destroyed) return;
		voiceRequest?.abort();
		const controller = new AbortController();
		voiceRequest = controller;
		try {
			if (TTSEngine === 'browser-kokoro') {
				const model = await loadKokoro();
				if (controller.signal.aborted || destroyed || !model) return;
				voices = Object.entries(model.voices).map(([id, value]) => ({
					id,
					name: value.name,
					localService: false
				}));
			} else {
				if (TTSModel) releaseModel(TTSModel);
				TTSModel = null;
				loadedDtype = null;
				modelLoad = null;
				modelGeneration++;
				TTSModelLoading = false;
				if (!($config?.audio?.tts?.engine ?? '')) {
					const nativeVoices =
						typeof speechSynthesis === 'undefined' ? [] : speechSynthesis.getVoices();
					voices = nativeVoices.map((v) => ({
						id: v.voiceURI,
						name: v.name,
						localService: v.localService
					}));
					// Preserve a voice saved by the old name-based selector.
					if (!voices.some((v) => v.id === voice))
						voice = nativeVoices.find((v) => v.name === voice)?.voiceURI ?? voice;
				} else {
					const res = await _getVoices(localStorage.token, controller.signal);
					if (!controller.signal.aborted && !destroyed) voices = res.voices;
				}
			}
		} catch (error) {
			if (!controller.signal.aborted && !destroyed) toast.error(`${error}`);
		}
	};

	const nativeVoicesChanged = (): void => {
		if (TTSEngine !== 'browser-kokoro' && !($config?.audio?.tts?.engine ?? '')) void getVoices();
	};

	const setResponseAutoPlayback = async (enabled: boolean): Promise<void> => {
		responseAutoPlayback = enabled;
		await saveSettings({ responseAutoPlayback });
	};

	const setSpeechAutoSend = async (enabled: boolean): Promise<void> => {
		speechAutoSend = enabled;
		await saveSettings({ speechAutoSend });
	};

	onMount(() => {
		playbackRate = $settings.audio?.tts?.playbackRate ?? 1;
		speechAutoSend = $settings.speechAutoSend ?? false;
		responseAutoPlayback = $settings.responseAutoPlayback ?? false;

		STTEngine = $settings?.audio?.stt?.engine ?? '';
		STTLanguage = $settings?.audio?.stt?.language ?? '';

		TTSEngine = $settings?.audio?.tts?.engine ?? '';
		TTSEngineConfig = { ...$settings?.audio?.tts?.engineConfig };

		if ($settings?.audio?.tts?.defaultVoice === ($config?.audio?.tts?.voice ?? '')) {
			voice = $settings?.audio?.tts?.voice ?? $config?.audio?.tts?.voice ?? '';
		} else {
			voice = $config?.audio?.tts?.voice ?? '';
		}

		nonLocalVoices = $settings.audio?.tts?.nonLocalVoices ?? false;

		mounted = true;
		if (typeof speechSynthesis !== 'undefined')
			speechSynthesis.addEventListener('voiceschanged', nativeVoicesChanged);
		void getVoices();
	});

	$: if (mounted && TTSEngine !== undefined && TTSEngineConfig && $config) void getVoices();

	onDestroy(() => {
		destroyed = true;
		voiceRequest?.abort();
		if (typeof speechSynthesis !== 'undefined')
			speechSynthesis.removeEventListener('voiceschanged', nativeVoicesChanged);
		if (TTSModel) releaseModel(TTSModel);
		TTSModel = null;
		modelLoad = null;
		modelGeneration++;
		TTSModelLoading = false;
	});
</script>

<form
	id="tab-audio"
	class="flex flex-col h-full justify-between text-sm"
	on:submit|preventDefault={async () => {
		saveSettings({
			audio: {
				stt: {
					engine: STTEngine !== '' ? STTEngine : undefined,
					language: STTLanguage !== '' ? STTLanguage : undefined
				},
				tts: {
					engine: TTSEngine !== '' ? TTSEngine : undefined,
					engineConfig: TTSEngineConfig,
					playbackRate: playbackRate,
					voice: voice !== '' ? voice : undefined,
					defaultVoice: $config?.audio?.tts?.voice ?? '',
					nonLocalVoices: !($config?.audio?.tts?.engine ?? '') ? nonLocalVoices : undefined
				}
			}
		});
		dispatch('save');
	}}
>
	<div class="flex-1 min-h-0 overflow-y-auto scrollbar-hover pe-1.5">
		<UserSettingSection title={$i18n.t('settings.personal.audio.sections.sttSettings.title')} first>
			{#if $config?.audio?.stt?.engine !== 'web'}
				{#if $visibleControls['settings.speech_to_text_engine']}
					<UserSettingRow
						label={$i18n.t('settings.personal.audio.speechToTextEngine.label')}
						description={$i18n.t('settings.personal.audio.speechToTextEngine.description')}
						let:labelId
					>
						<SettingsSelect
							id={`${labelId}-control`}
							bind:value={STTEngine}
							placeholder={$i18n.t('Select an engine')}
						>
							<option value="">{$i18n.t('Default')}</option>
							<option value="web">{$i18n.t('Web API')}</option>
						</SettingsSelect>
					</UserSettingRow>
				{/if}

				<UserSettingRow
					label={$i18n.t('settings.personal.audio.language.label')}
					description={$i18n.t('settings.personal.audio.language.description')}
					let:labelId
				>
					<Tooltip
						content={$i18n.t(
							'The language of the input audio. Supplying the input language in ISO-639-1 (e.g. en) format will improve accuracy and latency. Leave blank to automatically detect the language.'
						)}
						placement="top"
					>
						<input
							id={`${labelId}-control`}
							type="text"
							bind:value={STTLanguage}
							aria-label={$i18n.t('Speech-to-Text Language')}
							placeholder={$i18n.t('e.g. en')}
							class="h-7 w-24 rounded-lg border border-base-100/50 bg-base-50/40 px-2 text-end text-xs text-base-700 outline-hidden transition-colors placeholder:text-base-300 focus:border-blue-400 dark:border-base-0/[0.04] dark:bg-base-0/[0.03] dark:text-base-300 dark:placeholder:text-base-700 dark:focus:border-blue-500"
						/>
					</Tooltip>
				</UserSettingRow>
			{/if}

			<UserSettingRow
				let:labelId
				label={$i18n.t('settings.personal.audio.instantAutoSendAfterVoiceTranscription.label')}
				description={$i18n.t(
					'settings.personal.audio.instantAutoSendAfterVoiceTranscription.description'
				)}
			>
				<Switch
					ariaLabelledbyId={labelId}
					state={speechAutoSend}
					ariaLabel={$i18n.t(
						'settings.personal.audio.instantAutoSendAfterVoiceTranscription.label'
					)}
					on:change={(event) => {
						setSpeechAutoSend(event.detail);
					}}
				/>
			</UserSettingRow>
		</UserSettingSection>

		<UserSettingSection title={$i18n.t('settings.personal.audio.sections.ttsSettings.title')}>
			{#if $visibleControls['settings.text_to_speech_engine']}
				<UserSettingRow
					label={$i18n.t('settings.personal.audio.textToSpeechEngine.label')}
					description={$i18n.t('settings.personal.audio.textToSpeechEngine.description')}
					let:labelId
				>
					<SettingsSelect
						id={`${labelId}-control`}
						bind:value={TTSEngine}
						placeholder={$i18n.t('Select an engine')}
					>
						<option value="">{$i18n.t('Default')}</option>
						<option value="browser-kokoro">{$i18n.t('Kokoro.js (Browser)')}</option>
					</SettingsSelect>
				</UserSettingRow>
			{/if}

			{#if TTSEngine === 'browser-kokoro'}
				<UserSettingRow
					label={$i18n.t('settings.personal.audio.kokoroJsDtype.label')}
					description={$i18n.t('settings.personal.audio.kokoroJsDtype.description')}
					let:labelId
				>
					<SettingsSelect
						id={`${labelId}-control`}
						bind:value={TTSEngineConfig.dtype}
						placeholder={$i18n.t('Select dtype')}
					>
						<option value="" disabled selected>{$i18n.t('Select dtype')}</option>
						<option value="fp32">fp32</option>
						<option value="fp16">fp16</option>
						<option value="q8">q8</option>
						<option value="q4">q4</option>
					</SettingsSelect>
				</UserSettingRow>
			{/if}

			<UserSettingRow
				let:labelId
				label={$i18n.t('settings.personal.audio.autoPlaybackResponse.label')}
				description={$i18n.t('settings.personal.audio.autoPlaybackResponse.description')}
			>
				<Switch
					ariaLabelledbyId={labelId}
					state={responseAutoPlayback}
					ariaLabel={$i18n.t('settings.personal.audio.autoPlaybackResponse.label')}
					on:change={(event) => {
						setResponseAutoPlayback(event.detail);
					}}
				/>
			</UserSettingRow>

			<UserSettingRow
				label={$i18n.t('settings.personal.audio.speechPlaybackSpeed.label')}
				description={$i18n.t('settings.personal.audio.speechPlaybackSpeed.description')}
				let:labelId
			>
				<div class="relative flex items-center gap-1.5 text-xs text-base-500 dark:text-base-400">
					<input
						id={`${labelId}-control`}
						type="number"
						min="0"
						step="0.01"
						bind:value={playbackRate}
						class="h-7 w-16 rounded-lg border border-base-100/50 bg-base-50/40 px-2 text-end text-xs text-base-700 outline-hidden transition-colors focus:border-blue-400 dark:border-base-0/[0.04] dark:bg-base-0/[0.03] dark:text-base-300 dark:focus:border-blue-500"
					/>
					x
				</div>
			</UserSettingRow>
		</UserSettingSection>

		{#if TTSEngine === 'browser-kokoro'}
			{#if TTSModel}
				<UserSettingSection title={$i18n.t('settings.personal.audio.sections.voice.title')}>
					<UserSettingField
						label={$i18n.t('settings.personal.audio.kokoroVoice.label')}
						description={$i18n.t('settings.personal.audio.kokoroVoice.description')}
					>
						<input
							list="voice-list"
							class={inputClass}
							bind:value={voice}
							aria-label={$i18n.t('settings.personal.audio.sections.voice.title')}
							placeholder={$i18n.t('Select a voice')}
						/>

						<datalist id="voice-list">
							{#each voices as voice}
								<option value={voice.id}>{voice.name}</option>
							{/each}
						</datalist>
					</UserSettingField>
				</UserSettingSection>
			{:else if TTSModelLoading}
				<UserSettingSection title={$i18n.t('settings.personal.audio.sections.voice.title')}>
					<div class="flex items-center gap-2 text-xs text-base-800 dark:text-base-200">
						<Spinner className="size-4" />

						<div class="shimmer">
							{$i18n.t('Loading Kokoro.js...')}
							{TTSModelProgress && TTSModelProgress.status === 'progress'
								? `(${Math.round(TTSModelProgress.progress * 10) / 10}%)`
								: ''}
						</div>
					</div>

					<div class="text-[0.6875rem] text-base-500 dark:text-base-400">
						{$i18n.t('Please do not close the settings page while loading the model.')}
					</div>
				</UserSettingSection>
			{/if}
		{:else if !($config?.audio?.tts?.engine ?? '')}
			<UserSettingSection title={$i18n.t('settings.personal.audio.sections.voice.title')}>
				<UserSettingField
					label={$i18n.t('settings.personal.audio.browserVoice.label')}
					description={$i18n.t('settings.personal.audio.browserVoice.description')}
				>
					<SettingsSelect
						bind:value={voice}
						className="w-full"
						ariaLabel={$i18n.t('settings.personal.audio.sections.voice.title')}
					>
						<option value="" selected={voice !== ''}>{$i18n.t('Default')}</option>
						{#each voices.filter((v) => nonLocalVoices || v.localService === true) as _voice}
							<option
								value={_voice.id}
								class="bg-gray-100 dark:bg-gray-700"
								selected={voice === _voice.id}>{_voice.name}</option
							>
						{/each}
					</SettingsSelect>
				</UserSettingField>
				<UserSettingRow
					let:labelId
					label={$i18n.t('settings.personal.audio.allowNonLocalVoices.label')}
					description={$i18n.t('settings.personal.audio.allowNonLocalVoices.description')}
				>
					<Switch ariaLabelledbyId={labelId} bind:state={nonLocalVoices} />
				</UserSettingRow>
			</UserSettingSection>
		{:else if Boolean($config?.audio?.tts?.engine)}
			<UserSettingSection title={$i18n.t('settings.personal.audio.sections.voice.title')}>
				<UserSettingField
					label={$i18n.t('settings.personal.audio.serviceVoice.label')}
					description={$i18n.t('settings.personal.audio.serviceVoice.description')}
				>
					<input
						list="voice-list"
						class={inputClass}
						bind:value={voice}
						aria-label={$i18n.t('settings.personal.audio.sections.voice.title')}
						placeholder={$i18n.t('Select a voice')}
					/>

					<datalist id="voice-list">
						{#each voices as voice}
							<option value={voice.id}>{voice.name}</option>
						{/each}
					</datalist>
				</UserSettingField>
			</UserSettingSection>
		{/if}
	</div>

	<div class="shrink-0 flex justify-end pt-3 text-sm font-normal">
		<button
			class="flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-base-900 px-2.5 text-xs font-normal text-base-0 transition hover:bg-base-1000 disabled:opacity-60 dark:bg-base-100 dark:text-base-900 dark:hover:bg-base-0"
			type="submit"
		>
			{$i18n.t('Save')}
		</button>
	</div>
</form>
