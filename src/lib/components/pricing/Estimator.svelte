<script context="module" lang="ts">
	type AudioMode = { id: 'tts' | 'stt'; label: string };

	export type PricingEstimatorConfig = {
		uncertainty: { min: number; max: number };
		text: {
			enabled: boolean;
			modelId?: string;
			tokensInPerMessage: number;
			tokensOutPerMessage: number;
			default: { messagesPerDay: number };
		};
		image: {
			enabled: boolean;
			default: { count: number };
		};
		audio: {
			enabled: boolean;
			modes: AudioMode[];
			default: { mode: 'tts' | 'stt'; chars: number; minutes: number };
		};
	};
</script>

<script lang="ts">
	import { getContext, onDestroy } from 'svelte';
	import type { Readable } from 'svelte/store';
	import type { i18n as I18n } from 'i18next';
	import { trackEvent } from '$lib/utils/analytics';
	import { publicPricingLocale, publicPricingT } from '$lib/utils/airis/public_pricing_i18n';
	import type { PublicRateCardResponse, PublicRateCardModel } from '$lib/apis/billing';
	import {
		calculateTextEstimate,
		calculateUsageEstimate,
		pickCheapestTextModel
	} from '$lib/utils/airis/pricing_estimator';

	const i18n = getContext<Readable<I18n>>('i18n');
	// Russian labels and number formats until the UI language has loaded (SSR, first paint).
	$: t = publicPricingT($i18n);
	$: locale = publicPricingLocale($i18n);

	export let config: PricingEstimatorConfig;
	export let rateCard: PublicRateCardResponse | null = null;
	export let recommendedModelIdByType: {
		text?: string | null;
		image?: string | null;
		audio?: string | null;
	} = {};
	export let loading: boolean = false;
	export let error: string | null = null;
	export let primaryLabel: string | null = null;
	export let onPrimaryAction: (() => void) | null = null;
	export let onScrollToCalculation: (() => void) | null = null;

	let selectedTextModel = '';
	let selectedImageModel = '';
	let selectedAudioModel = '';
	let textScenario: 'continuous' | 'separate' = 'separate';
	let activeTab: 'text' | 'image' | 'audio' = 'text';
	let textMessagesPerDay = config.text.default.messagesPerDay;

	let imageCount = config.image.default.count;

	let audioMode: 'tts' | 'stt' = config.audio.default.mode;
	let audioChars = config.audio.default.chars;
	let audioMinutes = config.audio.default.minutes;

	let changeTimeout: ReturnType<typeof setTimeout> | null = null;

	const formatMoney = (kopeks: number | null, locale: string): string => {
		if (kopeks === null || kopeks === undefined) return '—';
		const currency = rateCard?.currency ?? 'RUB';
		const amount = kopeks / 100;
		try {
			return new Intl.NumberFormat(locale, {
				style: 'currency',
				currency
			}).format(amount);
		} catch {
			return `${amount.toFixed(2)} ${currency}`.trim();
		}
	};

	const resolveModel = (
		preferredId: string | null | undefined,
		predicate: (model: PublicRateCardModel) => boolean
	): PublicRateCardModel | null => {
		if (!rateCard?.models?.length) return null;
		if (preferredId) {
			const preferred = rateCard.models.find((model) => model.id === preferredId);
			if (preferred && predicate(preferred)) return preferred;
		}
		return rateCard.models.find(predicate) ?? null;
	};

	const hasTextRates = (model: PublicRateCardModel): boolean => {
		return model.rates.text_in_1000_tokens !== null && model.rates.text_out_1000_tokens !== null;
	};

	const hasImageRates = (model: PublicRateCardModel): boolean => {
		return model.rates.image_1024 !== null;
	};

	const hasAudioRates = (model: PublicRateCardModel): boolean => {
		return model.rates.tts_1000_chars !== null || model.rates.stt_minute !== null;
	};

	// Keep the async rate-card dependency explicit so the estimate recalculates after the API response.
	$: rateCardModels = rateCard?.models ?? [];
	$: textModelPreference =
		selectedTextModel || config.text.modelId || recommendedModelIdByType.text;
	$: textModel = pickCheapestTextModel(rateCardModels, textModelPreference);
	$: imageModel = rateCard
		? resolveModel(selectedImageModel || recommendedModelIdByType.image, hasImageRates)
		: null;
	$: audioModel = rateCard
		? resolveModel(selectedAudioModel || recommendedModelIdByType.audio, hasAudioRates)
		: null;

	$: textRatesAvailable = textModel ? hasTextRates(textModel) : false;
	$: imageRatesAvailable = imageModel ? hasImageRates(imageModel) : false;
	$: audioRatesAvailable = audioModel ? hasAudioRates(audioModel) : false;

	$: availableTabs = [
		{ id: 'text', label: 'Text', enabled: config.text.enabled && textRatesAvailable },
		{ id: 'image', label: 'Images', enabled: config.image.enabled && imageRatesAvailable },
		{ id: 'audio', label: 'Audio', enabled: config.audio.enabled && audioRatesAvailable }
	].filter((tab) => tab.enabled);

	$: if (availableTabs.length && !availableTabs.find((tab) => tab.id === activeTab)) {
		activeTab = availableTabs[0].id as 'text' | 'image' | 'audio';
	}

	$: audioModesAvailable = audioModel
		? config.audio.modes.filter((mode) => {
				if (mode.id === 'tts') return audioModel.rates.tts_1000_chars !== null;
				if (mode.id === 'stt') return audioModel.rates.stt_minute !== null;
				return false;
			})
		: [];

	$: if (audioModesAvailable.length && !audioModesAvailable.find((mode) => mode.id === audioMode)) {
		audioMode = audioModesAvailable[0].id;
	}

	const computeImageEstimate = (
		model: PublicRateCardModel | null,
		count: number
	): { min: number; max: number } | null =>
		calculateUsageEstimate(model?.rates.image_1024 ?? null, count, 'image', config.uncertainty);
	const computeAudioEstimate = (
		model: PublicRateCardModel | null,
		mode: 'tts' | 'stt',
		chars: number,
		minutes: number
	): { min: number; max: number } | null =>
		mode === 'tts'
			? calculateUsageEstimate(
					model?.rates.tts_1000_chars ?? null,
					chars,
					'tts',
					config.uncertainty
				)
			: calculateUsageEstimate(model?.rates.stt_minute ?? null, minutes, 'stt', config.uncertainty);
	const formatRange = (range: { min: number; max: number } | null, locale: string): string => {
		if (!range) return '—';
		return `${formatMoney(range.min, locale)} – ${formatMoney(range.max, locale)}`;
	};

	const handleTabChange = (tab: 'text' | 'image' | 'audio'): void => {
		activeTab = tab;
		trackEvent('pricing_estimator_tab_change', { tab });
	};

	const scheduleEstimatorChange = (): void => {
		if (changeTimeout) {
			clearTimeout(changeTimeout);
		}
		changeTimeout = setTimeout(() => {
			trackEvent('pricing_estimator_change', { tab: activeTab });
		}, 400);
	};

	const scrollToCalculation = (): void => {
		if (onScrollToCalculation) {
			onScrollToCalculation();
			return;
		}
		const target = document.getElementById('calculation');
		target?.scrollIntoView({
			behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
			block: 'start'
		});
	};

	const handlePrimaryAction = (): void => {
		if (onPrimaryAction) {
			onPrimaryAction();
		}
	};

	onDestroy(() => {
		if (changeTimeout) clearTimeout(changeTimeout);
	});
	// Keep model/rate dependencies in the reactive statements; the helpers intentionally hide their reads.
	$: textInputValid =
		Number.isSafeInteger(textMessagesPerDay) &&
		textMessagesPerDay > 0 &&
		textMessagesPerDay <= 1000;
	$: textEstimate = textInputValid
		? calculateTextEstimate(
				textModel,
				config.text.tokensInPerMessage,
				config.text.tokensOutPerMessage,
				textMessagesPerDay,
				config.uncertainty,
				textScenario
			)
		: null;
	$: imageEstimate = computeImageEstimate(imageModel, imageCount);
	$: audioEstimate = computeAudioEstimate(audioModel, audioMode, audioChars, audioMinutes);
</script>

<div class="space-y-8">
	<p class="text-xs text-gray-500">
		{t(
			'Choose a model and scenario. This estimate excludes your free allowance and is not a guaranteed charge.'
		)}
	</p>

	<div class="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
		{#if loading}
			<div
				class="h-24 rounded-xl bg-gray-200/70 animate-pulse motion-reduce:animate-none"
				aria-hidden="true"
			></div>
		{:else}
			{#if error}
				<p class="text-sm text-gray-500">{error}</p>
			{/if}

			{#if !availableTabs.length}
				<p class="text-sm text-gray-500">
					{t(
						'The estimate is temporarily unavailable: there is no current rate for the selected features.'
					)}
				</p>
			{:else}
				<div role="group" aria-label={t('Task type')} class="flex flex-wrap gap-2">
					{#each availableTabs as tab}
						<button
							type="button"
							id={`estimator-tab-${tab.id}`}
							aria-pressed={activeTab === tab.id}
							aria-controls={`estimator-panel-${tab.id}`}
							on:click={() => handleTabChange(tab.id as 'text' | 'image' | 'audio')}
							class={`min-h-11 rounded-full border px-4 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/60 ${
								activeTab === tab.id
									? 'border-gray-900 bg-gray-900 text-white'
									: 'border-gray-200 bg-white text-gray-700 hover:border-gray-300'
							}`}
						>
							{t(tab.label)}
						</button>
					{/each}
				</div>

				<div class="mt-6">
					{#if activeTab === 'text'}
						<div
							id="estimator-panel-text"
							role="region"
							aria-labelledby="estimator-tab-text"
							class="space-y-4"
						>
							<label class="block text-sm text-gray-700"
								>{t('Model')}
								<select
									value={textModel?.id ?? ''}
									on:change={(event) => {
										selectedTextModel = event.currentTarget.value;
										scheduleEstimatorChange();
									}}
									class="mt-2 block min-h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-gray-900"
								>
									{#each rateCardModels.filter(hasTextRates) as model}<option value={model.id}
											>{model.display_name}</option
										>{/each}
								</select></label
							>
							<label class="block text-sm text-gray-700"
								>{t('Conversation style')}
								<select
									bind:value={textScenario}
									on:change={scheduleEstimatorChange}
									class="mt-2 block min-h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-gray-900"
									><option value="separate">{t('Each request starts a new chat')}</option><option
										value="continuous">{t('All messages in one long chat')}</option
									></select
								></label
							>
							<div class="grid gap-4 md:grid-cols-[minmax(0,18rem)_1fr] md:items-end">
								<label class="text-sm text-gray-600">
									{t('Messages per day')}
									<input
										type="number"
										min="1"
										max="1000"
										bind:value={textMessagesPerDay}
										on:input={scheduleEstimatorChange}
										class="mt-2 min-h-11 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
									/>
								</label>
								<p class="text-xs text-gray-500">
									{t(
										textScenario === 'continuous'
											? 'Over 30 days, the previous conversation is sent to the model again and included in the cost.'
											: '30 days without previous messages: each request starts an empty chat.'
									)}
									{t(
										'Example: {{input}} input tokens and {{output}} reply tokens. Tokens are short pieces of text.',
										{
											input: new Intl.NumberFormat(locale).format(config.text.tokensInPerMessage),
											output: new Intl.NumberFormat(locale).format(config.text.tokensOutPerMessage)
										}
									)}
								</p>
							</div>
							<div class="text-lg font-semibold text-gray-900 tabular-nums">
								≈ {formatRange(textEstimate, locale)} / {t('month')}
							</div>
						</div>
					{:else if activeTab === 'image'}
						<div
							id="estimator-panel-image"
							role="region"
							aria-labelledby="estimator-tab-image"
							class="space-y-4"
						>
							<label class="block text-sm text-gray-700"
								>{t('Model')}<select
									value={imageModel?.id ?? ''}
									on:change={(event) => {
										selectedImageModel = event.currentTarget.value;
										scheduleEstimatorChange();
									}}
									class="mt-2 block min-h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-gray-900"
									>{#each rateCardModels.filter(hasImageRates) as model}<option value={model.id}
											>{model.display_name}</option
										>{/each}</select
								></label
							>
							<label class="text-sm text-gray-600">
								{t('Number of images')}
								<input
									type="number"
									min="1"
									max="10000"
									step="1"
									bind:value={imageCount}
									on:input={scheduleEstimatorChange}
									class="mt-2 min-h-11 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
								/>
							</label>
							<div class="text-lg font-semibold text-gray-900 tabular-nums">
								≈ {formatRange(imageEstimate, locale)}
							</div>
						</div>
					{:else if activeTab === 'audio'}
						<div
							id="estimator-panel-audio"
							role="region"
							aria-labelledby="estimator-tab-audio"
							class="space-y-4"
						>
							<label class="block text-sm text-gray-700"
								>{t('Model')}<select
									value={audioModel?.id ?? ''}
									on:change={(event) => {
										selectedAudioModel = event.currentTarget.value;
										scheduleEstimatorChange();
									}}
									class="mt-2 block min-h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-gray-900"
									>{#each rateCardModels.filter(hasAudioRates) as model}<option value={model.id}
											>{model.display_name}</option
										>{/each}</select
								></label
							>
							<div class="flex flex-wrap gap-2">
								{#each audioModesAvailable as mode}
									<button
										type="button"
										on:click={() => {
											audioMode = mode.id;
											scheduleEstimatorChange();
										}}
										class={`min-h-11 rounded-full border px-4 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/60 ${
											audioMode === mode.id
												? 'border-gray-900 bg-gray-900 text-white'
												: 'border-gray-200 bg-white text-gray-700 hover:border-gray-300'
										}`}
									>
										{t(mode.id === 'tts' ? 'Text to speech' : 'Speech recognition')}
									</button>
								{/each}
							</div>
							{#if audioMode === 'tts'}
								<label class="text-sm text-gray-600">
									{t('Characters for speech')}
									<input
										type="number"
										min="1"
										max="10000000"
										step="1"
										bind:value={audioChars}
										on:input={scheduleEstimatorChange}
										class="mt-2 min-h-11 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
									/>
								</label>
							{:else}
								<label class="text-sm text-gray-600">
									{t('Transcription minutes')}
									<input
										type="number"
										min="0.01"
										max="43200"
										step="any"
										bind:value={audioMinutes}
										on:input={scheduleEstimatorChange}
										class="mt-2 min-h-11 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
									/>
								</label>
							{/if}
							<div class="text-lg font-semibold text-gray-900 tabular-nums">
								≈ {formatRange(audioEstimate, locale)}
							</div>
						</div>
					{/if}
				</div>
			{/if}

			{#if !loading && availableTabs.length && ((activeTab === 'text' && !textInputValid) || (activeTab === 'image' && imageEstimate === null) || (activeTab === 'audio' && audioEstimate === null))}<p
					class="mt-4 text-sm text-red-700"
					role="alert"
				>
					{t(
						activeTab === 'text'
							? 'Enter a whole number of messages from 1 to 1,000.'
							: activeTab === 'image'
								? 'Enter a whole number of images from 1 to 10,000.'
								: audioMode === 'tts'
									? 'Enter a whole number of characters from 1 to 10,000,000.'
									: 'Enter a duration greater than zero and no more than 43,200 minutes. Fractional minutes are allowed.'
					)}
				</p>{/if}
			<div class="mt-6 flex flex-wrap items-center gap-4">
				<button
					type="button"
					class="inline-flex min-h-11 items-center justify-center rounded-full bg-black px-6 py-2 text-sm font-semibold text-white transition-colors hover:bg-gray-900"
					on:click={handlePrimaryAction}
				>
					{primaryLabel ?? t('Start for free')}
				</button>
				<button
					type="button"
					class="min-h-11 text-sm font-semibold text-gray-600 hover:text-gray-900"
					on:click={scrollToCalculation}
				>
					{t('How the cost is calculated')}
				</button>
			</div>
		{/if}
	</div>
</div>
