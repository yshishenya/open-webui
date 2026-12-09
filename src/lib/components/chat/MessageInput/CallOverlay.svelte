<script lang="ts">
	import {
		config,
		settings,
		voiceCall as showCallOverlay,
		TTSWorker,
		type Model
	} from '$lib/stores';

	import { onMount, tick, getContext, onDestroy, createEventDispatcher } from 'svelte';

	const dispatch = createEventDispatcher();

	import { blobToFile } from '$lib/utils';
	import { generateEmoji } from '$lib/apis';
	import { synthesizeOpenAISpeech, transcribeAudio } from '$lib/apis/audio';

	import { toast } from 'svelte-sonner';

	import Tooltip from '$lib/components/common/Tooltip.svelte';
	import Spinner from '$lib/components/common/Spinner.svelte';
	import VideoInputMenu from './CallOverlay/VideoInputMenu.svelte';
	import { WEBUI_API_BASE_URL } from '$lib/constants';
	import type { BridgeSubmission, RealtimeCall } from '$lib/utils/realtime';
	import VoiceAvatar from './CallOverlay/VoiceAvatar.svelte';
	import type { AvatarAnimationCommand } from '$lib/utils/voice-avatar';

	import { getChatContext } from '$lib/components/chat/context';
	const { models, audioQueue } = getChatContext();

	const i18n = getContext<typeof import('$lib/i18n').default>('i18n');

	export let eventTarget: EventTarget;
	export let submitPrompt: (prompt: string, options?: {_raw?: boolean}) => void | BridgeSubmission | Promise<void | BridgeSubmission>;
	export let stopResponse: () => void | Promise<void>;
	export let files: import('$lib/utils/airis/chat_history').ChatAttachment[];
	export let chatId;
	export let modelId;
	export let bridge: RealtimeCall | undefined = undefined;

	let model: Model | undefined;

	let loading = false;
	let confirmed = false;
	let assistantSpeaking = false;
	let muted = false;

	let emoji: string | null = null;
	let camera = false;
	let cameraStream: MediaStream | null = null;
	let videoStreamRequest = 0;
	let destroyed = false;

	let chatStreaming = false;
	let rmsLevel = 0;
	let hasStartedSpeaking = false;
	let mediaRecorder: MediaRecorder | null = null;
	let audioStream: MediaStream | null = null;
	let audioContext: AudioContext | null = null;
	let audioStreamRequest = 0;
	let callRequest = 0;
	let startingRecording = false;
	let pendingTranscriptions = 0;
	let interrupted = false;
	let avatarView: VoiceAvatar | undefined;
	let failedAvatar = '';
	let readyAvatar = '';
	let avatarSpeaking = false;
	let outputLevel = 0;
	let callAudioElement: HTMLAudioElement;
	let playbackContext: AudioContext | undefined;
	let playbackSource: MediaElementAudioSourceNode | undefined;
	let playbackAnalyser: AnalyserNode | undefined;
	let playbackFrame = 0;
	$: avatar = ($models ?? []).find((m) => m.id === modelId)?.info?.meta?.voice_avatar;
	$: showAvatar = !!avatar?.file_id && failedAvatar !== avatar.file_id;
	$: if (camera) {
		avatarView?.cancelAnimation();
		readyAvatar = '';
	}

	const resetAvatarPlayback = () => {
		cancelAnimationFrame(playbackFrame);
		playbackFrame = 0;
		avatarSpeaking = false;
		outputLevel = 0;
	};
	const cancelAvatarAnimation = () => {
		interrupted = true;
		avatarView?.cancelAnimation();
	};
	const playAvatarAnimation = (event: Event) => {
		const command = (event as CustomEvent<AvatarAnimationCommand>).detail;
		if (interrupted || command.messageId !== currentMessageId) {
			command.result = { status: 'cancelled' };
		} else if (
			!destroyed &&
			$showCallOverlay &&
			showAvatar &&
			!camera &&
			readyAvatar === avatar?.file_id
		) {
			command.result = { status: avatarView?.playAnimation(command.name) ?? 'unavailable' };
		}
	};

	const analysePlayback = async (audio: HTMLAudioElement) => {
		resetAvatarPlayback();
		avatarSpeaking = true;
		if (!showAvatar) return;
		try {
			if (!playbackContext) {
				playbackContext = new AudioContext();
				playbackAnalyser = playbackContext.createAnalyser();
				playbackAnalyser.fftSize = 256;
			}
			await playbackContext.resume();
			if (destroyed || audio.paused || audio.ended || playbackContext.state !== 'running') return;
			if (!playbackSource) {
				playbackSource = playbackContext.createMediaElementSource(audio);
				playbackSource.connect(playbackAnalyser!);
				playbackAnalyser!.connect(playbackContext.destination);
			}
			cancelAnimationFrame(playbackFrame);
			const samples = new Float32Array(playbackAnalyser!.fftSize);
			const sample = () => {
				if (destroyed || audio.paused || audio.ended) {
					resetAvatarPlayback();
					return;
				}
				playbackAnalyser!.getFloatTimeDomainData(samples);
				outputLevel = Math.sqrt(
					samples.reduce((sum, value) => sum + value * value, 0) / samples.length
				);
				playbackFrame = requestAnimationFrame(sample);
			};
			sample();
		} catch (error) {
			console.error('Could not analyse avatar playback:', error);
			outputLevel = 0;
		}
	};

	let videoInputDevices: Pick<MediaDeviceInfo, 'deviceId' | 'label'>[] = [];
	let selectedVideoInputDeviceId: string | null = null;

	$: if (bridge) {
		assistantSpeaking = bridge.speaking;
		muted = bridge.muted;
		loading = bridge.connecting || (bridge.working && !bridge.speaking);
		model = ($models ?? []).find((m) => m.id === modelId);
	}

	const getVideoInputDevices = async () => {
		const devices = await navigator.mediaDevices.enumerateDevices();
		videoInputDevices = devices.filter((device) => device.kind === 'videoinput');

		if ('getDisplayMedia' in navigator.mediaDevices) {
			videoInputDevices = [
				...videoInputDevices,
				{
					deviceId: 'screen',
					label: ''
				}
			];
		}

		console.log(videoInputDevices);
		if (selectedVideoInputDeviceId === null && videoInputDevices.length > 0) {
			const savedDeviceId = localStorage.getItem('selectedVideoInputDeviceId');
			if (savedDeviceId && videoInputDevices.some((d) => d.deviceId === savedDeviceId)) {
				selectedVideoInputDeviceId = savedDeviceId;
			} else {
				selectedVideoInputDeviceId = videoInputDevices[0].deviceId;
			}
		}
	};

	const startCamera = async (): Promise<void> => {
		if (camera || destroyed) return;
		const request = ++videoStreamRequest;
		camera = true;
		try {
			await getVideoInputDevices();
			await tick();
			if (request === videoStreamRequest && !destroyed && camera) {
				await startVideoStream();
			}
		} catch (err) {
			if (request === videoStreamRequest && !destroyed) {
				stopCamera();
				console.error('Error accessing webcam: ', err);
				toast.error($i18n.t('Error accessing media devices.'));
			}
		}
	};

	const startVideoStream = async (): Promise<void> => {
		if (!camera || destroyed) return;
		stopVideoStream();
		const request = videoStreamRequest;
		const video = document.getElementById('camera-feed') as HTMLVideoElement | null;
		if (!video) {
			camera = false;
			return;
		}
		let stream: MediaStream | null = null;
		let started = false;
		try {
			if (selectedVideoInputDeviceId === 'screen') {
				stream = await navigator.mediaDevices.getDisplayMedia({
					video: {
						cursor: 'always'
					} as MediaTrackConstraints,
					audio: false
				});
			} else {
				stream = await navigator.mediaDevices.getUserMedia({
					video: {
						deviceId: selectedVideoInputDeviceId ? { exact: selectedVideoInputDeviceId } : undefined
					}
				});
			}

			if (request !== videoStreamRequest || destroyed || !camera) return;
			cameraStream = stream;
			await getVideoInputDevices();
			if (request !== videoStreamRequest || destroyed || !camera) return;
			video.srcObject = stream;
			await video.play();
			started = request === videoStreamRequest && !destroyed && camera;
		} catch (err) {
			if (request === videoStreamRequest && !destroyed) {
				camera = false;
				console.error('Error accessing webcam: ', err);
				toast.error($i18n.t('Error accessing media devices.'));
			}
		} finally {
			if (!started && stream) {
				stream.getTracks().forEach((track) => {
					if (track.readyState !== 'ended') track.stop();
				});
				if (video.srcObject === stream) video.srcObject = null;
				if (cameraStream === stream) cameraStream = null;
			}
		}
	};

	const stopVideoStream = (): void => {
		videoStreamRequest++;
		if (cameraStream) {
			const tracks = cameraStream.getTracks();
			tracks.forEach((track) => track.stop());
		}

		cameraStream = null;
		const video = document.getElementById('camera-feed') as HTMLVideoElement | null;
		if (video) video.srcObject = null;
	};

	const takeScreenshot = (): string | undefined => {
		const video = document.getElementById('camera-feed') as HTMLVideoElement | null;
		const canvas = document.getElementById('camera-canvas') as HTMLCanvasElement | null;
		const context = canvas?.getContext('2d');
		if (!video || !canvas || !context || !video.videoWidth || !video.videoHeight) return;
		canvas.width = video.videoWidth;
		canvas.height = video.videoHeight;
		context.drawImage(video, 0, 0, video.videoWidth, video.videoHeight);
		return canvas.toDataURL('image/png');
	};

	const stopCamera = (): void => {
		camera = false;
		stopVideoStream();
	};

	const MIN_DECIBELS = -55;

	const transcribeHandler = async (audioBlob: Blob): Promise<void> => {
		if (destroyed || !$showCallOverlay || audioBlob.size < 100) return;
		// A new recording segment must not cancel a valid previous transcription.
		const request = callRequest;
		try {
			await tick();
			if (destroyed || !$showCallOverlay || request !== callRequest) return;
			const extension = audioBlob.type.includes('webm')
				? 'webm'
				: audioBlob.type.includes('ogg')
					? 'ogg'
					: audioBlob.type.includes('mp4')
						? 'mp4'
						: 'wav';
			const file = blobToFile(audioBlob, `recording.${extension}`);
			const res = await transcribeAudio(localStorage.token, file, $settings?.audio?.stt?.language);
			if (destroyed || !$showCallOverlay || request !== callRequest) return;
			if (res?.text) await submitPrompt(res.text, { _raw: true });
		} catch (error) {
			if (!destroyed && $showCallOverlay && request === callRequest) {
				console.error('Error transcribing call audio:', error);
				toast.error(`${error}`);
			}
		}
	};

	const closeAudioContext = (): void => {
		const context = audioContext;
		audioContext = null;
		if (context && context.state !== 'closed') {
			void context
				.close()
				.catch((error) => console.error('Error closing call audio context:', error));
		}
	};

	const stopAudioStream = (): void => {
		audioStreamRequest++;
		startingRecording = false;
		confirmed = false;
		hasStartedSpeaking = false;
		rmsLevel = 0;
		const recorder = mediaRecorder;
		mediaRecorder = null;
		if (recorder) {
			recorder.onstart = null;
			recorder.ondataavailable = null;
			recorder.onstop = null;
			recorder.onerror = null;
			try {
				if (recorder.state !== 'inactive') recorder.stop();
			} catch (error) {
				console.error('Error stopping call recording:', error);
			}
		}
		audioStream?.getTracks().forEach((track) => track.stop());
		audioStream = null;
		closeAudioContext();
	};

	const recordingError = (error: unknown, request: number): void => {
		if (request !== audioStreamRequest || destroyed || !$showCallOverlay) return;
		stopAudioStream();
		console.error('Error recording call audio:', error);
		toast.error($i18n.t('Error accessing media devices.'));
	};

	const stopRecordingCallback = async (
		recorder: MediaRecorder,
		chunks: Blob[],
		request: number
	): Promise<void> => {
		if (
			request !== audioStreamRequest ||
			recorder !== mediaRecorder ||
			destroyed ||
			!$showCallOverlay
		)
			return;
		const send = confirmed;
		confirmed = false;
		hasStartedSpeaking = false;
		mediaRecorder = null;
		closeAudioContext();
		if (send) {
			pendingTranscriptions++;
			loading = true;
			emoji = null;
		}
		void startRecording();
		if (!send) return;
		try {
			if (cameraStream) {
				const imageUrl = takeScreenshot();
				if (imageUrl) files = [{ type: 'image', url: imageUrl }];
			}
			await transcribeHandler(new Blob(chunks, { type: recorder.mimeType || chunks[0]?.type }));
		} finally {
			pendingTranscriptions--;
			if (!destroyed) loading = pendingTranscriptions > 0;
		}
	};

	const startRecording = async (): Promise<void> => {
		if (destroyed || !$showCallOverlay || startingRecording || mediaRecorder) return;
		const request = ++audioStreamRequest;
		startingRecording = true;
		let stream = audioStream;
		let started = false;
		try {
			if (!stream) {
				stream = await navigator.mediaDevices.getUserMedia({
					audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
				});
			}
			if (request !== audioStreamRequest || destroyed || !$showCallOverlay) return;
			audioStream = stream;
			const recorder = new MediaRecorder(stream);
			const chunks: Blob[] = [];
			mediaRecorder = recorder;
			recorder.ondataavailable = (event: BlobEvent): void => {
				chunks.push(event.data);
			};
			recorder.onstop = async (): Promise<void> => {
				try {
					await stopRecordingCallback(recorder, chunks, request);
				} catch (error) {
					recordingError(error, request);
				}
			};
			recorder.onerror = (event: Event): void => recordingError(event, request);
			analyseAudio(stream, recorder, request);
			started = true;
		} catch (error) {
			recordingError(error, request);
		} finally {
			if (!started && stream && stream !== audioStream)
				stream.getTracks().forEach((track) => {
					if (track.readyState !== 'ended') track.stop();
				});
			if (request === audioStreamRequest) startingRecording = false;
		}
	};

	// Function to calculate the RMS level from time domain data
	const calculateRMS = (data: Uint8Array): number => {
		let sumSquares = 0;
		for (let i = 0; i < data.length; i++) {
			const normalizedValue = (data[i] - 128) / 128; // Normalize the data
			sumSquares += normalizedValue * normalizedValue;
		}
		return Math.sqrt(sumSquares / data.length);
	};

	const analyseAudio = (stream: MediaStream, recorder: MediaRecorder, request: number): void => {
		audioContext = new AudioContext();
		const audioStreamSource = audioContext.createMediaStreamSource(stream);

		const analyser = audioContext.createAnalyser();
		analyser.minDecibels = MIN_DECIBELS;
		audioStreamSource.connect(analyser);

		const bufferLength = analyser.frequencyBinCount;

		const domainData = new Uint8Array(bufferLength);
		const timeDomainData = new Uint8Array(analyser.fftSize);

		let lastSoundTime = Date.now();
		hasStartedSpeaking = false;

		console.log('🔊 Sound detection started', lastSoundTime, hasStartedSpeaking);

		const detectSound = (): void => {
			const processFrame = (): void => {
				if (
					request !== audioStreamRequest ||
					recorder !== mediaRecorder ||
					destroyed ||
					!$showCallOverlay
				) {
					return;
				}

				try {
					if (muted || (assistantSpeaking && !($settings?.voiceInterruption ?? false))) {
						// Suppress mic input when muted or when assistant is speaking without interruption enabled
						analyser.maxDecibels = 0;
						analyser.minDecibels = -1;
					} else {
						analyser.minDecibels = MIN_DECIBELS;
						analyser.maxDecibels = -30;
					}

					analyser.getByteTimeDomainData(timeDomainData);
					analyser.getByteFrequencyData(domainData);

					// Calculate RMS level from time domain data
					rmsLevel = calculateRMS(timeDomainData);

					if (muted || (assistantSpeaking && !($settings?.voiceInterruption ?? false))) {
						rmsLevel = 0;
					}

					// Check if initial speech/noise has started
					const hasSound =
						!muted &&
						!(assistantSpeaking && !($settings?.voiceInterruption ?? false)) &&
						domainData.some((value) => value > 0);
					if (hasSound) {
						// BIG RED TEXT
						console.log('%c%s', 'color: red; font-size: 20px;', '🔊 Sound detected');
						if (recorder.state === 'inactive') {
							recorder.start();
						}

						if (!hasStartedSpeaking) {
							hasStartedSpeaking = true;
							stopAllAudio();
						}

						lastSoundTime = Date.now();
					}

					// Start silence detection only after initial speech/noise has been detected
					if (hasStartedSpeaking) {
						if (Date.now() - lastSoundTime > 2000) {
							confirmed = true;

							if (recorder.state === 'recording') {
								console.log('%c%s', 'color: red; font-size: 20px;', '🔇 Silence detected');
								recorder.stop();
								return;
							}
						}
					}
				} catch (error) {
					recordingError(error, request);
					return;
				}

				window.requestAnimationFrame(processFrame);
			};

			window.requestAnimationFrame(processFrame);
		};

		detectSound();
	};

	let finishedMessages: Record<string, boolean> = {};
	let currentMessageId: string | null = null;
	let currentUtterance: SpeechSynthesisUtterance | null = null;
	let audioAbortController = new AbortController();
	// undefined is pending; null is failed; true selects native speech.
	const audioCache = new Map<string, string | true | null | undefined>();
	const emojiCache = new Map<string, string>();
	let messages: Record<string, string[]> = {};
	let wakeLock: Awaited<ReturnType<Navigator['wakeLock']['request']>> | null = null;

	const getVoiceId = (): string | undefined => {
		if (model?.info?.meta?.tts?.voice) return model.info.meta.tts.voice;
		if ($settings?.audio?.tts?.defaultVoice === $config?.audio?.tts?.voice) {
			return $settings?.audio?.tts?.voice ?? $config?.audio?.tts?.voice;
		}
		return $config?.audio?.tts?.voice;
	};

	const speakSpeechSynthesisHandler = (
		content: string,
		signal: AbortSignal = audioAbortController.signal
	): Promise<void> => {
		if (destroyed || !$showCallOverlay || signal.aborted) return Promise.resolve();
		return new Promise<void>((resolve) => {
			const utterance = new SpeechSynthesisUtterance(content);
			currentUtterance = utterance;
			utterance.rate = $settings.audio?.tts?.playbackRate ?? 1;
			const voice = speechSynthesis.getVoices().find((v) => v.voiceURI === getVoiceId());
			if (voice) utterance.voice = voice;
			let done = false;
			const finish = (): void => {
				if (done) return;
				done = true;
				signal.removeEventListener('abort', finish);
				resetAvatarPlayback();
				utterance.onstart = null;
				utterance.onpause = null;
				utterance.onend = null;
				utterance.onerror = null;
				if (currentUtterance === utterance) {
					currentUtterance = null;
					if (signal.aborted) speechSynthesis.cancel();
				}
				resolve();
			};
			utterance.onstart = () => { if (!signal.aborted) avatarSpeaking = true; };
			utterance.onpause = resetAvatarPlayback;
			utterance.onend = finish;
			utterance.onerror = finish;
			signal.addEventListener('abort', finish, { once: true });
			try {
				// An empty list uses the browser's default voice; no polling is needed.
				speechSynthesis.speak(utterance);
			} catch (error) {
				console.error('Error speaking call audio:', error);
				finish();
			}
		});
	};

	const playAudio = (
		audio: { src: string },
		signal: AbortSignal = audioAbortController.signal
	): Promise<void> => {
		if (destroyed || !$showCallOverlay || signal.aborted) return Promise.resolve();
		const element = callAudioElement;
		if (!element) return Promise.resolve();
		return new Promise<void>((resolve) => {
			let done = false;
			const finish = (): void => {
				if (done) return;
				done = true;
				signal.removeEventListener('abort', finish);
				element.onended = null;
				element.onerror = null;
				element.onplaying = null;
				element.onwaiting = null;
				resetAvatarPlayback();
				element.muted = true;
				element.pause();
				resolve();
			};
			element.onended = finish;
			element.onerror = finish;
			signal.addEventListener('abort', finish, { once: true });
			element.src = audio.src;
			element.muted = false;
			element.onplaying = () => { void analysePlayback(element); };
			element.onwaiting = resetAvatarPlayback;
			element.playbackRate = $settings.audio?.tts?.playbackRate ?? 1;
			try {
				void element
					.play()
					.then(() => {
						if (!done && !signal.aborted && !destroyed && $showCallOverlay) element.muted = false;
					})
					.catch((error) => {
						console.error('Error playing call audio:', error);
						finish();
					});
			} catch (error) {
				console.error('Error playing call audio:', error);
				finish();
			}
		});
	};

	const clearAudioCache = (): void => {
		for (const audio of audioCache.values()) {
			if (typeof audio === 'string') URL.revokeObjectURL(audio);
		}
		audioCache.clear();
		emojiCache.clear();
		messages = {};
		finishedMessages = {};
		emoji = null;
	};

	const stopAllAudio = async (stopChat = true): Promise<void> => {
		if (bridge) return bridge.stopSpeaking();
		resetAvatarPlayback();
		cancelAvatarAnimation();
		audioAbortController.abort();
		clearAudioCache();
		assistantSpeaking = false;
		const streaming = chatStreaming;
		chatStreaming = false;
		if (stopChat && streaming) {
			try {
				await stopResponse();
			} catch (error) {
				console.error('Error stopping call response:', error);
			}

		}
	};

	const fetchAudio = async (
		content: string,
		signal: AbortSignal = audioAbortController.signal
	): Promise<void> => {
		if (destroyed || !$showCallOverlay || signal.aborted || audioCache.has(content)) return;
		audioCache.set(content, undefined);
		let audio: string | true | null = null;
		try {
			if (($settings?.showEmojiInCall ?? false) && modelId) {
				const result = await generateEmoji(
					localStorage.token,
					modelId,
					content,
					chatId ?? undefined
				);
				if (signal.aborted || destroyed || !$showCallOverlay) return;
				if (result) emojiCache.set(content, result);
			}
			if ($settings.audio?.tts?.engine === 'browser-kokoro') {
				if (!$TTSWorker) throw new Error('KokoroTTS Worker is not initialized yet.');
				audio = await $TTSWorker.generate({ text: content, voice: getVoiceId() });
			} else if ($config?.audio?.tts?.engine) {
				const blob = await synthesizeOpenAISpeech(
					localStorage.token,
					getVoiceId(),
					content,
					undefined,
					signal
				);
				if (signal.aborted || destroyed || !$showCallOverlay) return;
				audio = URL.createObjectURL(blob);
			} else audio = true;
		} catch (error) {
			if (!signal.aborted && !destroyed && $showCallOverlay) {
				console.error('Error synthesizing call speech:', error);
				toast.error(`${error}`);
			}
		} finally {
			if (signal.aborted || destroyed || !$showCallOverlay) {
				if (typeof audio === 'string') URL.revokeObjectURL(audio);
			} else audioCache.set(content, audio);
		}
	};

	const monitorAndPlayAudio = async (id: string, signal: AbortSignal): Promise<void> => {
		while (!signal.aborted && !destroyed && $showCallOverlay) {
			const content = messages[id]?.[0];
			if (content !== undefined) {
				const audio = audioCache.get(content);
				if (audio !== undefined) {
					messages[id].shift();
					emoji = ($settings?.showEmojiInCall ?? false) ? (emojiCache.get(content) ?? null) : null;
					if (audio === true) await speakSpeechSynthesisHandler(content, signal);
					else if (typeof audio === 'string') await playAudio({ src: audio }, signal);
				}
			} else if (finishedMessages[id]) {
				if (currentMessageId === id) assistantSpeaking = false;
				return;
			}
			await new Promise<void>((resolve) => setTimeout(resolve, 200));
		}
	};

	const chatStartHandler = (e: Event): void => {
		if (destroyed || !$showCallOverlay) return;
		const { id } = (e as CustomEvent<{ id: string }>).detail;
		chatStreaming = true;
		if (currentMessageId === id) return;
		interrupted = false;
		audioAbortController.abort();
		clearAudioCache();
		currentMessageId = id;
		audioAbortController = new AbortController();
		messages[id] = [];
		assistantSpeaking = true;
		void monitorAndPlayAudio(id, audioAbortController.signal);
	};

	const chatEventHandler = (e: Event): void => {
		const { id, content } = (e as CustomEvent<{ id: string; content: string }>).detail;
		if (
			destroyed ||
			!$showCallOverlay ||
			audioAbortController.signal.aborted ||
			currentMessageId !== id
		)
			return;
		messages[id].push(content);
		void fetchAudio(content, audioAbortController.signal);
	};

	const chatFinishHandler = (e: Event): void => {
		const { id } = (e as CustomEvent<{ id: string }>).detail;
		if (destroyed || !$showCallOverlay || currentMessageId !== id) return;
		finishedMessages[id] = true;
		chatStreaming = false;
	};

	const toggleMute = (): void => {
		if (bridge) return bridge.mute();
		muted = !muted;
		if (muted && hasStartedSpeaking) {
			// Abort the ongoing recording so it doesn't accidentally send a partial sentence
			hasStartedSpeaking = false;
			confirmed = false;
			if (mediaRecorder && mediaRecorder.state === 'recording') {
				try {
					mediaRecorder.stop();
				} catch (error) {
					recordingError(error, audioStreamRequest);
				}
			}
		}
	};

	let wasAssistantSpeaking = false;
	$: if (!bridge) {
		if (assistantSpeaking && !wasAssistantSpeaking) {
			wasAssistantSpeaking = true;
		} else if (!assistantSpeaking && wasAssistantSpeaking) {
			wasAssistantSpeaking = false;
			// Auto unmute when AI finishes speaking
			if (muted) {
				muted = false;
			}
		}
	}

	const handleKeydown = (e: KeyboardEvent): void => {
		// Only handle M key when not typing in an input/textarea
		if (e.key === 'm' || e.key === 'M') {
			const target = e.target;
			if (!(target instanceof HTMLElement)) return;
			if (
				target.tagName !== 'INPUT' &&
				target.tagName !== 'TEXTAREA' &&
				!target.isContentEditable
			) {
				e.preventDefault();
				toggleMute();
			}
		}
	};

	onMount(() => {
		eventTarget.addEventListener('voice:play_animation', playAvatarAnimation);
		eventTarget.addEventListener('voice:cancel_animation', cancelAvatarAnimation);
		return () => {
			eventTarget.removeEventListener('voice:play_animation', playAvatarAnimation);
			eventTarget.removeEventListener('voice:cancel_animation', cancelAvatarAnimation);
		};
	});

	const setWakeLock = async (): Promise<void> => {
		if (destroyed || !$showCallOverlay || !('wakeLock' in navigator)) return;
		if (wakeLock?.released) wakeLock = null;
		if (wakeLock) return;
		try {
			const lock = await navigator.wakeLock.request('screen');
			if (destroyed || !$showCallOverlay || wakeLock) {
				await lock.release();
			} else {
				wakeLock = lock;
			}
		} catch (error) {
			console.error('Error requesting call wake lock:', error);
		}
	};

	const releaseWakeLock = (): void => {
		const lock = wakeLock;
		wakeLock = null;
		if (lock && !lock.released)
			void lock.release().catch((error) => console.error('Error releasing call wake lock:', error));
	};

	const handleVisibilityChange = (): void => {
		if (document.visibilityState === 'visible') void setWakeLock();
	};

	const endCall = (): void => {
		destroyed = true;
		callRequest++;
		stopAudioStream();
		stopCamera();
		releaseWakeLock();
		void stopAllAudio();
		showCallOverlay.set(false);
		dispatch('close');
	};

	onMount(() => {
		$audioQueue?.stop();
		model = ($models ?? []).find((m) => m.id === modelId);
		void startRecording();
		void setWakeLock();
		eventTarget.addEventListener('chat:start', chatStartHandler);
		eventTarget.addEventListener('chat', chatEventHandler);
		eventTarget.addEventListener('chat:finish', chatFinishHandler);
		document.addEventListener('keydown', handleKeydown);
		document.addEventListener('visibilitychange', handleVisibilityChange);
	});

	onDestroy(() => {
		destroyed = true;
		callRequest++;
		stopAudioStream();
		stopCamera();
		releaseWakeLock();
		resetAvatarPlayback();
		playbackSource?.disconnect();
		playbackAnalyser?.disconnect();
		void playbackContext?.close();
		eventTarget.removeEventListener('chat:start', chatStartHandler);
		eventTarget.removeEventListener('chat', chatEventHandler);
		eventTarget.removeEventListener('chat:finish', chatFinishHandler);
		document.removeEventListener('keydown', handleKeydown);
		document.removeEventListener('visibilitychange', handleVisibilityChange);
		void stopAllAudio();
	});
</script>

{#if $showCallOverlay}
	<!-- A media element can only have one Web Audio source, even after its context closes. -->
	<audio bind:this={callAudioElement} class="hidden"></audio>
	<div
		class="max-w-lg w-full h-full max-h-[100dvh] flex flex-col justify-between px-3 pb-3 md:px-6 md:pb-6"
	>
		{#if camera}
			<button
				type="button"
				class="flex justify-center items-center w-full h-20 min-h-20"
				on:click={() => {
					if (assistantSpeaking) {
						stopAllAudio();
					}
				}}
			>
				{#if emoji}
					<div
						class="  transition-all rounded-full"
						style="font-size:{rmsLevel * 100 > 4
							? '4.5'
							: rmsLevel * 100 > 2
								? '4.25'
								: rmsLevel * 100 > 1
									? '3.75'
									: '3.5'}rem;width: 100%; text-align:center;"
					>
						{emoji}
					</div>
				{:else if loading || assistantSpeaking}
					<svg
						class="size-12 text-base-900 dark:text-base-400"
						viewBox="0 0 24 24"
						fill="currentColor"
						xmlns="http://www.w3.org/2000/svg"
						><style>
							.spinner_qM83 {
								animation: spinner_8HQG 1.05s infinite;
							}
							.spinner_oXPr {
								animation-delay: 0.1s;
							}
							.spinner_ZTLf {
								animation-delay: 0.2s;
							}
							@keyframes spinner_8HQG {
								0%,
								57.14% {
									animation-timing-function: cubic-bezier(0.33, 0.66, 0.66, 1);
									transform: translate(0);
								}
								28.57% {
									animation-timing-function: cubic-bezier(0.33, 0, 0.66, 0.33);
									transform: translateY(-6px);
								}
								100% {
									transform: translate(0);
								}
							}
						</style><circle class="spinner_qM83" cx="4" cy="12" r="3" /><circle
							class="spinner_qM83 spinner_oXPr"
							cx="12"
							cy="12"
							r="3"
						/><circle class="spinner_qM83 spinner_ZTLf" cx="20" cy="12" r="3" /></svg
					>
				{:else}
					<div
						class=" {rmsLevel * 100 > 4
							? ' size-[4.5rem]'
							: rmsLevel * 100 > 2
								? ' size-16'
								: rmsLevel * 100 > 1
									? 'size-14'
									: 'size-12'}  transition-all rounded-[25%] bg-cover bg-center bg-no-repeat"
						style={`background-image: url('${WEBUI_API_BASE_URL}/models/model/profile/image?id=${model?.id}&lang=${$i18n.language}&voice=true&v=${model?.info && 'updated_at' in model.info ? model.info.updated_at : ''}');`}
					/>
				{/if}
				<!-- navbar -->
			</button>
		{/if}

		<div class="flex justify-center items-center flex-1 h-full w-full max-h-full">
			{#if !camera}
				<button
					type="button"
					class={showAvatar
						? 'relative w-full h-full min-h-64 flex items-center justify-center'
						: ''}
					aria-label={assistantSpeaking ? $i18n.t('Stop speaking') : $i18n.t('Voice call')}
					on:click={() => {
						if (assistantSpeaking) {
							stopAllAudio();
						}
					}}
				>
					{#if showAvatar && avatar}
						{@const selectedAvatar = avatar}
						{#key selectedAvatar.file_id}
							<div
								class="absolute inset-0"
								class:invisible={readyAvatar !== selectedAvatar.file_id}
							>
								<VoiceAvatar
									bind:this={avatarView}
									config={selectedAvatar}
									speaking={avatarSpeaking}
									listening={hasStartedSpeaking && !muted && !avatarSpeaking}
									level={outputLevel}
									active={!destroyed && $showCallOverlay}
									on:ready={() => {
										readyAvatar = selectedAvatar.file_id;
									}}
									on:error={() => {
										failedAvatar = selectedAvatar.file_id;
									}}
								/>
							</div>
						{/key}
					{/if}
					{#if showAvatar && readyAvatar !== avatar?.file_id}
						<div class="absolute inset-0 grid place-items-center" role="status">
							<Spinner className="size-6 text-base-400 dark:text-base-500" />
							<span class="sr-only">{$i18n.t('Loading avatar...')}</span>
						</div>
					{:else if !showAvatar}
						{#if emoji}
							<div
								class="  transition-all rounded-full"
								style="font-size:{rmsLevel * 100 > 4
									? '13'
									: rmsLevel * 100 > 2
										? '12'
										: rmsLevel * 100 > 1
											? '11.5'
											: '11'}rem;width:100%;text-align:center;"
							>
								{emoji}
							</div>
						{:else if loading || assistantSpeaking}
							<svg
								class="size-44 text-base-900 dark:text-base-400"
								viewBox="0 0 24 24"
								fill="currentColor"
								xmlns="http://www.w3.org/2000/svg"
								><style>
									.spinner_qM83 {
										animation: spinner_8HQG 1.05s infinite;
									}
									.spinner_oXPr {
										animation-delay: 0.1s;
									}
									.spinner_ZTLf {
										animation-delay: 0.2s;
									}
									@keyframes spinner_8HQG {
										0%,
										57.14% {
											animation-timing-function: cubic-bezier(0.33, 0.66, 0.66, 1);
											transform: translate(0);
										}
										28.57% {
											animation-timing-function: cubic-bezier(0.33, 0, 0.66, 0.33);
											transform: translateY(-6px);
										}
										100% {
											transform: translate(0);
										}
									}
								</style><circle class="spinner_qM83" cx="4" cy="12" r="3" /><circle
									class="spinner_qM83 spinner_oXPr"
									cx="12"
									cy="12"
									r="3"
								/><circle class="spinner_qM83 spinner_ZTLf" cx="20" cy="12" r="3" /></svg
							>
						{:else}
							<div
								class=" {rmsLevel * 100 > 4
									? ' size-52'
									: rmsLevel * 100 > 2
										? 'size-48'
										: rmsLevel * 100 > 1
											? 'size-44'
											: 'size-40'} transition-all rounded-[25%] bg-cover bg-center bg-no-repeat"
								style={`background-image: url('${WEBUI_API_BASE_URL}/models/model/profile/image?id=${model?.id}&lang=${$i18n.language}&voice=true&v=${model?.info && 'updated_at' in model.info ? model.info.updated_at : ''}');`}
							/>
						{/if}
					{/if}
				</button>
			{:else}
				<div class="relative flex video-container w-full max-h-full pt-2 pb-4 md:py-6 px-2 h-full">
					<video
						id="camera-feed"
						autoplay
						class="rounded-2xl h-full min-w-full object-cover object-center"
						playsinline
						muted
					></video>

					<canvas id="camera-canvas" style="display:none;"></canvas>

					<div class=" absolute top-4 md:top-8 start-4">
						<button
							type="button"
							aria-label={$i18n.t('Stop camera')}
							class="p-1.5 text-white cursor-pointer backdrop-blur-xl bg-base-1000/10 rounded-full"
							on:click={() => {
								stopCamera();
							}}
						>
							<svg
								xmlns="http://www.w3.org/2000/svg"
								viewBox="0 0 16 16"
								fill="currentColor"
								class="size-6"
							>
								<path
									d="M5.28 4.22a.75.75 0 0 0-1.06 1.06L6.94 8l-2.72 2.72a.75.75 0 1 0 1.06 1.06L8 9.06l2.72 2.72a.75.75 0 1 0 1.06-1.06L9.06 8l2.72-2.72a.75.75 0 0 0-1.06-1.06L8 6.94 5.28 4.22Z"
								/>
							</svg>
						</button>
					</div>
				</div>
			{/if}
		</div>

		<div class="flex flex-col items-center gap-4 pb-4 w-full">
			<div class="z-10 line-clamp-1 text-sm font-normal" role="status" aria-live="polite">
				<button
					type="button"
					on:click={() => {
						if (assistantSpeaking) {
							stopAllAudio();
						}
					}}
				>
					{#if bridge?.connecting}
						{$i18n.t('Connecting')}
					{:else if bridge?.approval}
						{$i18n.t('Waiting for approval')}
					{:else if loading}
						{$i18n.t('Thinking...')}
					{:else if muted}
						{$i18n.t('Muted')}
					{:else if assistantSpeaking}
						{$i18n.t('Tap to interrupt')}
					{:else}
						{$i18n.t('Listening...')}
					{/if}
				</button>
			</div>

			<div class="flex items-center justify-center gap-4 z-10">
				{#if camera}
					<VideoInputMenu
						devices={videoInputDevices.map((device) =>
							device.deviceId === 'screen' ? { ...device, label: $i18n.t('Screen Share') } : device
						)}
						on:change={async (e) => {
							console.log(e.detail);
							selectedVideoInputDeviceId = e.detail;
							localStorage.setItem('selectedVideoInputDeviceId', e.detail);
							await startVideoStream();
						}}
					>
						<button
							aria-label={$i18n.t('Switch camera')}
							class="p-3 rounded-full bg-base-50 dark:bg-base-900"
							type="button"
						>
							<svg
								xmlns="http://www.w3.org/2000/svg"
								viewBox="0 0 20 20"
								fill="currentColor"
								class="size-5"
							>
								<path
									fill-rule="evenodd"
									d="M15.312 11.424a5.5 5.5 0 0 1-9.201 2.466l-.312-.311h2.433a.75.75 0 0 0 0-1.5H3.989a.75.75 0 0 0-.75.75v4.242a.75.75 0 0 0 1.5 0v-2.43l.31.31a7 7 0 0 0 11.712-3.138.75.75 0 0 0-1.449-.39Zm1.23-3.723a.75.75 0 0 0 .219-.53V2.929a.75.75 0 0 0-1.5 0V5.36l-.31-.31A7 7 0 0 0 3.239 8.188a.75.75 0 1 0 1.448.389A5.5 5.5 0 0 1 13.89 6.11l.311.31h-2.432a.75.75 0 0 0 0 1.5h4.243a.75.75 0 0 0 .53-.219Z"
									clip-rule="evenodd"
								/>
							</svg>
						</button>
					</VideoInputMenu>
				{:else if !bridge}
					<Tooltip content={$i18n.t('Camera')}>
						<button
							aria-label={$i18n.t('Camera')}
							class="p-3 rounded-full bg-base-50 dark:bg-base-900"
							type="button"
							on:click={startCamera}
						>
							<svg
								xmlns="http://www.w3.org/2000/svg"
								fill="none"
								viewBox="0 0 24 24"
								stroke-width="1.5"
								stroke="currentColor"
								class="size-5"
							>
								<path
									stroke-linecap="round"
									stroke-linejoin="round"
									d="M6.827 6.175A2.31 2.31 0 0 1 5.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 0 0 2.25 2.25h15A2.25 2.25 0 0 0 21.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 0 0-1.134-.175 2.31 2.31 0 0 1-1.64-1.055l-.822-1.316a2.192 2.192 0 0 0-1.736-1.039 48.774 48.774 0 0 0-5.232 0 2.192 2.192 0 0 0-1.736 1.039l-.821 1.316Z"
								/>
								<path
									stroke-linecap="round"
									stroke-linejoin="round"
									d="M16.5 12.75a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0ZM18.75 10.5h.008v.008h-.008V10.5Z"
								/>
							</svg>
						</button>
					</Tooltip>
				{/if}

				<Tooltip content={muted ? $i18n.t('Unmute') + ' (M)' : $i18n.t('Mute') + ' (M)'}>
					<button
						class="p-3 rounded-full transition-colors duration-200 {muted
							? 'bg-red-500 text-white'
							: 'bg-base-50 dark:bg-base-900'}"
						type="button"
						aria-label={muted ? $i18n.t('Unmute') : $i18n.t('Mute')}
						on:click={toggleMute}
					>
						{#if muted}
							<!-- Mic Off icon -->
							<svg
								xmlns="http://www.w3.org/2000/svg"
								fill="none"
								viewBox="0 0 24 24"
								stroke-width="1.5"
								stroke="currentColor"
								class="size-5"
							>
								<path
									stroke-linecap="round"
									stroke-linejoin="round"
									d="M12 18.75a6 6 0 0 0 6-6v-1.5m-6 7.5a6 6 0 0 1-6-6v-1.5m6 7.5v3.75m-3.75 0h7.5M12 15.75a3 3 0 0 1-3-3V4.5a3 3 0 1 1 6 0v8.25a3 3 0 0 1-3 3Z"
								/>
								<line
									x1="3"
									y1="3"
									x2="21"
									y2="21"
									stroke="currentColor"
									stroke-width="1.5"
									stroke-linecap="round"
								/>
							</svg>
						{:else}
							<!-- Mic On icon -->
							<svg
								xmlns="http://www.w3.org/2000/svg"
								fill="none"
								viewBox="0 0 24 24"
								stroke-width="1.5"
								stroke="currentColor"
								class="size-5"
							>
								<path
									stroke-linecap="round"
									stroke-linejoin="round"
									d="M12 18.75a6 6 0 0 0 6-6v-1.5m-6 7.5a6 6 0 0 1-6-6v-1.5m6 7.5v3.75m-3.75 0h7.5M12 15.75a3 3 0 0 1-3-3V4.5a3 3 0 1 1 6 0v8.25a3 3 0 0 1-3 3Z"
								/>
							</svg>
						{/if}
					</button>
				</Tooltip>

				{#if bridge?.working}
					<Tooltip content={$i18n.t('Stop')}>
						<button
							type="button"
							aria-label={$i18n.t('Stop')}
							class="p-3 rounded-full bg-base-50 dark:bg-base-900"
							on:click={() => bridge?.stopBackend()}
						>
							<svg class="size-5" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
								<rect x="4" y="4" width="12" height="12" rx="2" />
							</svg>
						</button>
					</Tooltip>
				{/if}

				<button
					aria-label={$i18n.t('End call')}
					class="p-3 rounded-full bg-base-50 dark:bg-base-900"
					on:click={() => { bridge?.end(); endCall(); }}
					type="button"
				>
					<svg
						xmlns="http://www.w3.org/2000/svg"
						viewBox="0 0 20 20"
						fill="currentColor"
						class="size-5"
					>
						<path
							d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z"
						/>
					</svg>
				</button>
			</div>
		</div>
	</div>
{/if}
