<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { user } from '$lib/stores';
	import { getPublicLeadMagnetConfig, getPublicRateCards } from '$lib/apis/billing';
	import type { PublicLeadMagnetConfig, PublicRateCardResponse } from '$lib/apis/billing';
	import { sanitizeRedirectPath } from '$lib/utils/airis/return_to';
	import { NavHeader, WelcomeProductLanding } from '$lib/components/landing';
	import type { MfaChallenge } from '$lib/apis/auths/mfa';

	type TelegramAuthPayload = {
		id: number;
		first_name?: string;
		last_name?: string;
		username?: string;
		photo_url?: string;
		auth_date: number;
		hash: string;
		[key: string]: string | number | undefined;
	};

	type TelegramAuthResponse = {
		next_step?: MfaChallenge['next_step'] | 'pending';
		requires_email?: boolean;
		temp_session?: string;
		name?: string;
		token?: string;
	};

	let leadMagnetConfig: PublicLeadMagnetConfig | null = null;
	let rateCard: PublicRateCardResponse | null = null;

	let redirectParam = '';
	let redirectUrl = '/';
	let shouldAutoRedirect = false;

	const welcomeJsonLd = {
		'@context': 'https://schema.org',
		'@graph': [
			{
				'@type': 'Organization',
				'@id': 'https://chat.airis.you/#organization',
				name: 'Airis',
				url: 'https://chat.airis.you/welcome',
				logo: 'https://chat.airis.you/static/favicon.svg',
				email: 'support@airis.you'
			},
			{
				'@type': 'WebSite',
				'@id': 'https://chat.airis.you/#website',
				name: 'Airis',
				url: 'https://chat.airis.you/welcome',
				inLanguage: 'ru-RU',
				publisher: { '@id': 'https://chat.airis.you/#organization' }
			},
			{
				'@type': 'WebPage',
				'@id': 'https://chat.airis.you/welcome#webpage',
				url: 'https://chat.airis.you/welcome',
				name: 'AI-модели без VPN — в одном чате | Airis',
				description:
					'GPT, Claude, Gemini и другие доступные AI-модели в Airis. Работайте без VPN, начинайте бесплатно и пополняйте баланс в рублях без обязательной подписки.',
				inLanguage: 'ru-RU',
				author: { '@id': 'https://chat.airis.you/#organization' },
				dateModified: '2026-12-20',
				isPartOf: { '@id': 'https://chat.airis.you/#website' },
				about: { '@id': 'https://chat.airis.you/#organization' }
			}
		]
	};
	const welcomeJsonLdJson = JSON.stringify(welcomeJsonLd).replace(/</g, '\\u003c');
	const welcomeJsonLdTag = `<script type="application/ld+json">${welcomeJsonLdJson}</` + 'script>';

	const loadPublicLandingConfig = async (): Promise<void> => {
		[leadMagnetConfig, rateCard] = await Promise.all([
			getPublicLeadMagnetConfig(),
			getPublicRateCards()
		]);
	};

	onMount(() => {
		redirectParam =
			sanitizeRedirectPath(new URLSearchParams(window.location.search).get('redirect')) ?? '';
		redirectUrl = redirectParam || '/';
		shouldAutoRedirect = Boolean(redirectParam);

		// Redirect authenticated users to their intended destination
		if ($user && shouldAutoRedirect) {
			goto(redirectUrl);
			return;
		}
		void loadPublicLandingConfig();
	});

	// Telegram widget callback
	if (typeof window !== 'undefined') {
		const windowWithTelegramAuth = window as Window & {
			onTelegramAuth?: (userData: TelegramAuthPayload) => Promise<void>;
		};

		windowWithTelegramAuth.onTelegramAuth = async (userData: TelegramAuthPayload) => {
			try {
				const response = await fetch('/api/v1/oauth/telegram/callback', {
					method: 'POST',
					credentials: 'same-origin',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify(userData)
				});

				const data = (await response.json()) as TelegramAuthResponse;
				if (!response.ok) throw new Error('Telegram authentication failed');

				if (data.next_step) {
					localStorage.removeItem('token');
					if (redirectParam) localStorage.setItem('redirectPath', redirectParam);
					window.location.replace(data.next_step === 'pending' ? '/auth?pending=1' : '/auth?mfa=1');
				} else if (data.requires_email && data.temp_session && data.name) {
					// Store temp session and redirect to email collection
					sessionStorage.setItem('telegram_temp_session', data.temp_session);
					sessionStorage.setItem('telegram_name', data.name);
					goto('/auth/telegram-complete');
				} else if (data.token) {
					// Login successful
					localStorage.setItem('token', data.token);
					goto(redirectUrl);
				}
			} catch (error) {
				console.error('Telegram auth error:', error);
			}
		};
	}
</script>

<svelte:head>
	<title>AI-модели без VPN — в одном чате | Airis</title>
	<meta
		name="description"
		content="GPT, Claude, Gemini и другие доступные AI-модели в Airis. Работайте без VPN, начинайте бесплатно и пополняйте баланс в рублях без обязательной подписки."
	/>
	<meta name="author" content="Команда Airis" />
	<link rel="author" href="https://chat.airis.you/about" />
	<link rel="canonical" href="https://chat.airis.you/welcome" />
	<meta property="og:title" content="AI-модели без VPN — в одном чате | Airis" />
	<meta
		property="og:description"
		content="GPT, Claude, Gemini и другие доступные AI-модели в Airis. Работайте без VPN и начинайте бесплатно."
	/>
	<meta property="og:type" content="website" />
	<meta property="og:url" content="https://chat.airis.you/welcome" />
	<meta property="og:site_name" content="Airis" />
	<meta property="og:locale" content="ru_RU" />
	<meta property="og:image" content="https://chat.airis.you/landing/airis-hero@2x.png" />
	<meta property="og:image:width" content="2400" />
	<meta property="og:image:height" content="1395" />
	<meta property="og:image:alt" content="Airis — AI-модели в одном чате" />
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content="AI-модели без VPN — в одном чате | Airis" />
	<meta
		name="twitter:description"
		content="GPT, Claude, Gemini и другие доступные AI-модели в Airis. Работайте без VPN и начинайте бесплатно."
	/>
	<meta name="twitter:image" content="https://chat.airis.you/landing/airis-hero@2x.png" />
	<!-- eslint-disable-next-line svelte/no-at-html-tags -- built from our own static page data -->
	{@html welcomeJsonLdTag}
</svelte:head>

<div class="min-h-screen bg-[#17112f] text-white font-primary">
	<NavHeader currentPath="/welcome" />
	<WelcomeProductLanding {leadMagnetConfig} {rateCard} />
</div>
