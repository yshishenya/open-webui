<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { tick, getContext, onMount, onDestroy } from 'svelte';
	import type { Readable } from 'svelte/store';
	import type { i18n as I18n } from 'i18next';
	import { config, settings } from '$lib/stores';
	import { blobToFile } from '$lib/utils';

	import { transcribeAudio } from '$lib/apis/audio';
	import XMark from '$lib/components/icons/XMark.svelte';

	import dayjs from 'dayjs';
	import Spinner from '$lib/components/common/Spinner.svelte';

	type RecognitionResultEvent = {
		resultIndex: number;
		results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }>;
	};
	type BrowserRecognizer = {
		continuous: boolean;
		interimResults: boolean;
		onresult: ((event: RecognitionResultEvent) => Promise<void>) | null;
		onend: (() => void) | null;
		onerror: ((event: { error: string }) => void) | null;
		start: () => void;
		stop: () => void;
	};
	type RecognitionWindow = Window & {
		SpeechRecognition?: new () => BrowserRecognizer;
		webkitSpeechRecognition?: new () => BrowserRecognizer;
	};
	const i18n = getContext<Readable<I18n>>('i18n');

	export let recording = false;
	export let transcribe = true;
	export let displayMedia = false;

	export let echoCancellation = true;
	export let noiseSuppression = true;
	export let autoGainControl = true;

	export let className = 'w-full max-w-full';
	export let confirmButtonId = 'confirm-recording-button';

	export let onCancel: () => void | Promise<void> = () => {};
	export let onConfirm: (data: {
		text: string;
		filename?: string;
		file?: File;
		blob?: Blob;
	}) => void | Promise<void> = () => {};

	let loading = false;
	let confirmed = false;

	let durationSeconds = 0;
	let durationCounter: ReturnType<typeof setInterval> | null = null;

	let transcription = '';

	const startDurationCounter = (): void => {
		stopDurationCounter();
		durationCounter = setInterval(() => {
			durationSeconds++;
		}, 1000);
	};

	const stopDurationCounter = (): void => {
		if (durationCounter !== null) clearInterval(durationCounter);
		durationCounter = null;
		durationSeconds = 0;
	};

	$: if (recording) {
		startRecording();
	} else {
		stopRecording();
	}

	const formatSeconds = (seconds: number): string => {
		const minutes = Math.floor(seconds / 60);
		const remainingSeconds = seconds % 60;
		const formattedSeconds = remainingSeconds < 10 ? `0${remainingSeconds}` : remainingSeconds;
		return `${minutes}:${formattedSeconds}`;
	};

	let wakeLock: Awaited<ReturnType<typeof navigator.wakeLock.request>> | null = null;
	let recordingRequest = 0;
	let destroyed = false;
	let recognitionTimeout: ReturnType<typeof setTimeout> | undefined;
	let audioContext: AudioContext | null = null;

	const requestWakeLock = async (): Promise<void> => {
		if (wakeLock?.released) wakeLock = null;
		if (destroyed || !recording || confirmed || wakeLock) return;
		const request = recordingRequest;
		if ('wakeLock' in navigator) {
			try {
				const lock = await navigator.wakeLock.request('screen');
				// Another request can own/release a lock while this one awaits permission.
				const currentLock = wakeLock as Awaited<
					ReturnType<typeof navigator.wakeLock.request>
				> | null;
				if (currentLock?.released) wakeLock = null;
				if (wakeLock || request !== recordingRequest || destroyed || !recording || confirmed) {
					await lock.release();
					return;
				}
				wakeLock = lock;
				console.log('Wake Lock acquired');

				wakeLock.addEventListener('release', () => {
					console.log('Wake Lock released');
				});
			} catch (err) {
				console.log('Wake Lock request failed:', err);
			}
		}
	};

	const releaseWakeLock = async (): Promise<void> => {
		const lock = wakeLock;
		wakeLock = null;
		if (lock) {
			try {
				await lock.release();
			} catch (err) {
				console.log('Wake Lock release failed:', err);
			}
		}
	};

	let stream: MediaStream | null = null;
	let speechRecognition: BrowserRecognizer | null | undefined;
	let webRecognition = false;

	let mediaRecorder: MediaRecorder | null = null;

	const MIN_DECIBELS = -45;
	let VISUALIZER_BUFFER_LENGTH = 300;

	let visualizerData: number[] = Array(VISUALIZER_BUFFER_LENGTH).fill(0);

	// Function to calculate the RMS level from time domain data
	const calculateRMS = (data: Uint8Array): number => {
		let sumSquares = 0;
		for (let i = 0; i < data.length; i++) {
			const normalizedValue = (data[i] - 128) / 128; // Normalize the data
			sumSquares += normalizedValue * normalizedValue;
		}
		return Math.sqrt(sumSquares / data.length);
	};

	const normalizeRMS = (rms: number): number => {
		rms = rms * 10;
		const exp = 1.5; // Adjust exponent value; values greater than 1 expand larger numbers more and compress smaller numbers more
		const scaledRMS = Math.pow(rms, exp);

		// Scale between 0.01 (1%) and 1.0 (100%)
		return Math.min(1.0, Math.max(0.01, scaledRMS));
	};

	const analyseAudio = (stream: MediaStream): void => {
		const request = recordingRequest;
		audioContext = new AudioContext();
		const audioStreamSource = audioContext.createMediaStreamSource(stream);

		const analyser = audioContext.createAnalyser();
		analyser.minDecibels = MIN_DECIBELS;
		audioStreamSource.connect(analyser);

		const bufferLength = analyser.frequencyBinCount;

		const domainData = new Uint8Array(bufferLength);
		const timeDomainData = new Uint8Array(analyser.fftSize);

		// One bar per interval (the loudest frame in it) keeps the waveform scrolling calmly.
		const VISUALIZER_SAMPLE_MS = 40;
		let lastSampleTime = 0;
		let peakLevel = 0;

		const detectSound = (): void => {
			const processFrame = (): void => {
				if (request !== recordingRequest || destroyed || !recording || loading || confirmed) return;

				if (recording && !loading) {
					analyser.getByteTimeDomainData(timeDomainData);
					analyser.getByteFrequencyData(domainData);

					// Calculate RMS level from time domain data
					const rmsLevel = calculateRMS(timeDomainData);
					peakLevel = Math.max(peakLevel, normalizeRMS(rmsLevel));

					const now = performance.now();
					if (now - lastSampleTime >= VISUALIZER_SAMPLE_MS) {
						lastSampleTime = now;
						visualizerData.push(peakLevel);
						peakLevel = 0;

						// Ensure visualizerData array stays within the buffer length
						if (visualizerData.length >= VISUALIZER_BUFFER_LENGTH) {
							visualizerData.shift();
						}

						visualizerData = visualizerData;
					}
				}

				window.requestAnimationFrame(processFrame);
			};

			window.requestAnimationFrame(processFrame);
		};

		detectSound();
	};

	const onStopHandler = async (
		audioBlob: Blob,
		ext: string = 'wav',
		request = recordingRequest
	): Promise<void> => {
		// Create a blob from the audio chunks

		await tick();
		if (request !== recordingRequest || destroyed || !confirmed) return;
		const file = blobToFile(audioBlob, `Recording-${dayjs().locale('en').format('YYYY-MM-DD HH-mm-ss')}.${ext}`);

		if (transcribe) {
			if (webRecognition) {
				// Confirm from the recorder's terminal event, regardless of recognition/stop ordering.
				onConfirm({ text: transcription });
				return;
			}

			const res = await transcribeAudio(
				localStorage.token,
				file,
				$settings?.audio?.stt?.language
			).catch((error) => {
				if (request === recordingRequest && !destroyed) toast.error(`${error}`);
				return null;
			});

			if (request !== recordingRequest || destroyed || !confirmed) return;
			if (res) {
				onConfirm(res);
			}
		} else {
			onConfirm({
				text: '',
				file: file,
				blob: audioBlob
			});
		}
	};

	const startRecording = async (): Promise<void> => {
		if (destroyed || !recording || loading || mediaRecorder) return;
		const request = ++recordingRequest;
		loading = true;
		let acquired: MediaStream | null = null;
		let started = false;
		try {
			// Keep this recording's mode: configuration updates must not trigger a paid upload.
			webRecognition =
				$config?.audio?.stt?.engine === 'web' || $settings?.audio?.stt?.engine === 'web';
			if (transcribe && !webRecognition && typeof $config?.audio?.stt?.engine !== 'string') {
				toast.error($i18n.t('Audio settings are unavailable. Please try again.'));
				await cancelRecording();
				onCancel();
				return;
			}
			acquired = displayMedia
				? await navigator.mediaDevices.getDisplayMedia({ audio: true })
				: await navigator.mediaDevices.getUserMedia({
						audio: { echoCancellation, noiseSuppression, autoGainControl }
					});
			if (request !== recordingRequest || destroyed || !recording) return;
			if (displayMedia) {
				stream = new MediaStream(acquired.getAudioTracks());
				acquired.getVideoTracks().forEach((track) => track.stop());
			} else {
				stream = acquired;
			}
			const recordingStream = stream;
			const mimeTypes = [
				'audio/webm; codecs=opus',
				'audio/webm',
				'audio/ogg; codecs=opus',
				'audio/mp4',
				'audio/wav'
			];
			const recorder = new MediaRecorder(recordingStream, {
				mimeType: mimeTypes.find((type) => MediaRecorder.isTypeSupported(type))
			});
			mediaRecorder = recorder;
			const chunks: Blob[] = [];
			recorder.onstart = async (): Promise<void> => {
				if (request !== recordingRequest || destroyed || !recording || confirmed) return;
				loading = false;
				startDurationCounter();
				if (document.activeElement && (document.activeElement === document.body || !document.activeElement.getClientRects().length)) {
					await tick();
					if (request !== recordingRequest || destroyed || !recording || confirmed) return;
					document.getElementById(confirmButtonId)?.focus({ preventScroll: true });
				}
				try {
					await requestWakeLock();
					if (request !== recordingRequest || destroyed || !recording || confirmed) return;
					analyseAudio(recordingStream);
				} catch (error) {
					if (request === recordingRequest && !destroyed) {
						console.error('Error starting recording:', error);
						toast.error($i18n.t('Error starting recording.'));
						await cancelRecording();
					}
				}
			};
			recorder.ondataavailable = (event): void => {
				chunks.push(event.data);
			};
			recorder.onstop = async (): Promise<void> => {
				if (request !== recordingRequest || destroyed) return;
				if (!confirmed) {
					await stopRecording();
					return;
				}
				const type = chunks[0]?.type || recorder.mimeType || 'audio/webm';
				const ext = type.startsWith('audio/') ? type.split('/')[1].split(';')[0] || 'webm' : 'webm';
				// Native stop queues final dataavailable before onstop; keep this session's chunks.
				const audioBlob = new Blob(chunks, { type });
				try {
					await onStopHandler(audioBlob, ext, request);
				} finally {
					if (request === recordingRequest && !destroyed) {
						confirmed = false;
						loading = false;
						recording = false;
					}
				}
			};
			recorder.start();
			if (transcribe) {
				if (webRecognition) {
					const platform = window as RecognitionWindow;
					const Recognition = platform.SpeechRecognition || platform.webkitSpeechRecognition;
					if (Recognition) {
						// reset accumulated transcription from previous sessions
						transcription = '';

						// Create a SpeechRecognition object
						const recognition = new Recognition();
						speechRecognition = recognition;

						// Set continuous to true for continuous recognition
						recognition.continuous = true;
						recognition.interimResults = true;

						// Set the timeout for turning off the recognition after inactivity (in milliseconds)
						const inactivityTimeout = 2000;

						// Start recognition
						recognition.start();

						// Event triggered when speech is recognized
						recognition.onresult = async (event: RecognitionResultEvent): Promise<void> => {
							if (request !== recordingRequest || destroyed || !recording || confirmed) return;
							// Clear the inactivity timeout
							clearTimeout(recognitionTimeout);

							// Handle recognized speech
							for (const result of Array.from(event.results).slice(event.resultIndex)) {
								if (result.isFinal) transcription += result[0].transcript;
							}

							await tick();
							if (request !== recordingRequest || destroyed || !recording || confirmed) return;
							document.getElementById('chat-input')?.focus({ preventScroll: true });

							// Restart the inactivity timeout
							recognitionTimeout = setTimeout(() => {
								console.log('Speech recognition turned off due to inactivity.');
								if (request === recordingRequest && !destroyed && recording) recognition.stop();
							}, inactivityTimeout);
						};

						// Event triggered when recognition is ended
						recognition.onend = function (): void {
							if (request !== recordingRequest || destroyed || !recording || confirmed) return;
							// Restart recognition after it ends
							console.log('recognition ended');

							confirmRecording();
						};

						// Event triggered when an error occurs
						recognition.onerror = function (event: { error: string }): void {
							if (request !== recordingRequest || destroyed) return;
							toast.error($i18n.t(`Speech recognition error: {{error}}`, { error: event.error }));
							onCancel();

							cancelRecording();
						};
					} else {
						toast.error($i18n.t('Speech recognition is not supported in this browser.'));
						await cancelRecording();
						onCancel();
						return;
					}
				}
			}
			started = true;
		} catch (error) {
			if (request === recordingRequest && !destroyed) {
				console.error('Error starting recording:', error);
				toast.error(
					$i18n.t(acquired ? 'Error starting recording.' : 'Error accessing media devices.')
				);
				await stopRecording();
			}
		} finally {
			if (!started && acquired)
				acquired.getTracks().forEach((track) => {
					if (track.readyState !== 'ended') track.stop();
				});
		}
	};

	const cancelRecording = async (): Promise<void> => {
		await stopRecording();
	};

	const stopRecording = async (preserveConfirmation = false): Promise<void> => {
		if (!preserveConfirmation) {
			recordingRequest++;
			confirmed = false;
			recording = false;
			loading = false;
			if (speechRecognition) speechRecognition.onend = null;
		}
		const recorder = mediaRecorder;
		mediaRecorder = null;
		const owned = stream;
		stream = null;
		const context = audioContext;
		audioContext = null;
		const recognition = speechRecognition;
		speechRecognition = null;
		clearTimeout(recognitionTimeout);
		recognitionTimeout = undefined;
		stopDurationCounter();
		visualizerData = Array(VISUALIZER_BUFFER_LENGTH).fill(0);
		try {
			if (recorder && recorder.state !== 'inactive') recorder.stop();
		} catch (error) {
			console.error('Error stopping recording:', error);
		} finally {
			owned?.getTracks().forEach((track) => {
				if (track.readyState !== 'ended') track.stop();
			});
		}
		try {
			recognition?.stop();
		} catch (error) {
			console.error('Error stopping speech recognition:', error);
		}
		await releaseWakeLock();
		if (context) {
			try {
				await context.close();
			} catch (error) {
				console.error('Error closing audio analysis:', error);
			}
		}
	};

	const confirmRecording = async (): Promise<void> => {
		if (
			destroyed ||
			!recording ||
			confirmed ||
			!mediaRecorder ||
			mediaRecorder.state === 'inactive'
		)
			return;
		loading = true;
		confirmed = true;
		await stopRecording(true);
	};

	let resizeObserver: ResizeObserver | undefined;
	let containerWidth: number;



	let containerElement: HTMLDivElement;

	const handleKeyDown = (e: KeyboardEvent): void => {
		if (recording && e.key === 'Escape' && containerElement?.getClientRects().length) {
			e.preventDefault();
			cancelRecording();
			onCancel();
		}
	};

	const handleVisibilityChange = async (): Promise<void> => {
		if (recording && document.visibilityState === 'visible') {
			await requestWakeLock();
		}
	};

	onMount((): void => {
		window.addEventListener('keydown', handleKeyDown);
		document.addEventListener('visibilitychange', handleVisibilityChange);

		// listen to width changes
		resizeObserver = new ResizeObserver(() => {
			VISUALIZER_BUFFER_LENGTH = Math.floor(window.innerWidth / 4);
			if (visualizerData.length > VISUALIZER_BUFFER_LENGTH) {
				visualizerData = visualizerData.slice(visualizerData.length - VISUALIZER_BUFFER_LENGTH);
			} else {
				visualizerData = Array(VISUALIZER_BUFFER_LENGTH - visualizerData.length)
					.fill(0)
					.concat(visualizerData);
			}
		});

		resizeObserver.observe(document.body);
	});

	onDestroy((): void => {
		destroyed = true;
		stopRecording();
		window.removeEventListener('keydown', handleKeyDown);
		document.removeEventListener('visibilitychange', handleVisibilityChange);
		// remove resize observer
		resizeObserver?.disconnect();
	});
</script>

<!-- Single-row card styled like the chat composer. -->
<div
	bind:this={containerElement}
	bind:clientWidth={containerWidth}
	data-voice-recording
	class="flex items-center gap-3 overflow-hidden rounded-3xl border border-base-200/60 bg-base-0/80 px-2 py-2 shadow-[0_6px_24px_-4px_rgba(0,0,0,0.1)] backdrop-blur-md dark:border-base-800/40 dark:bg-[color-mix(in_oklab,var(--color-base-850)_55%,var(--color-base-900))]/90 {className}"
>
	<button
		type="button"
		class="flex size-[1.875rem] shrink-0 items-center justify-center rounded-full text-base-700 transition hover:bg-base-100/40 dark:text-base-0 dark:hover:bg-base-800/40"
		aria-label={$i18n.t('Cancel')}
		on:click={async () => {
			cancelRecording();
			onCancel();
		}}
	>
		<XMark className="size-4" />
	</button>

	<div class="flex shrink-0 items-center gap-1.5">
		<span
			aria-hidden="true"
			class="size-1.5 rounded-full {loading
				? 'bg-base-300 dark:bg-base-600'
				: 'animate-pulse bg-red-500'}"
		></span>
		<span class="text-[0.8125rem] tabular-nums text-base-600 dark:text-base-300">
			{loading ? $i18n.t('Processing...') : formatSeconds(durationSeconds)}
		</span>
	</div>

	<div class="flex h-6 min-w-0 flex-1 items-center overflow-hidden" dir="rtl">
		<div
			class="flex h-6 w-full max-w-full flex-wrap items-center gap-[3px] overflow-hidden transition-opacity {loading
				? 'opacity-30'
				: ''}"
		>
			{#each visualizerData.slice().reverse() as rms}
				<div class="flex h-full items-center">
					<div
						class="inline-block h-full w-0.5 shrink-0 rounded-full bg-base-800 dark:bg-base-200"
						style="height: {Math.min(100, Math.max(14, rms * 100))}%;"
					/>
				</div>
			{/each}
		</div>
	</div>

	{#if loading}
		<div class="flex size-[1.875rem] shrink-0 items-center justify-center text-base-500">
			<Spinner className="size-4" />
		</div>
	{:else}
		<button
			id={confirmButtonId}
			type="button"
			aria-label={$i18n.t('Confirm recording')}
			class="shrink-0 rounded-full bg-base-1000 p-[0.3125rem] text-base-0 transition hover:bg-base-900 dark:bg-base-0 dark:text-base-1000 dark:hover:bg-base-100"
			on:click={async () => {
				await confirmRecording();
			}}
		>
			<svg
				xmlns="http://www.w3.org/2000/svg"
				fill="none"
				viewBox="0 0 24 24"
				stroke-width="2.5"
				stroke="currentColor"
				class="size-5"
			>
				<path stroke-linecap="round" stroke-linejoin="round" d="m4.5 12.75 6 6 9-13.5" />
			</svg>
		</button>
	{/if}
</div>
