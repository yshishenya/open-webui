<script lang="ts">
	import { applyTetherToken } from '$lib/utils/tether';
	import ProductEmailChoice from '$lib/components/airis/ProductEmailChoice.svelte';
	import DOMPurify from 'dompurify';
	import MfaChallengeForm from '$lib/components/auth/MfaChallenge.svelte';
	import { mfaRequest, type MfaChallenge } from '$lib/apis/auths/mfa';
	let mfaChallenge: MfaChallenge | null = null;
	let pendingApproval = false;
	import { marked } from 'marked';

	import { toast } from 'svelte-sonner';

	import { onMount, getContext, tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';

	import { getBackendConfig } from '$lib/apis';
		import {
			ldapUserSignIn,
			getSessionUser,
			getTelegramAuthState,
			telegramSignIn,
			userSignIn,
			userSignUp,
			updateUserTimezone
		} from '$lib/apis/auths';

	import { WEBUI_BASE_URL } from '$lib/constants';
	import { WEBUI_NAME, config, user, socket, type SessionUser } from '$lib/stores';

	import { generateInitialsImage, getUserTimezone } from '$lib/utils';

		import Spinner from '$lib/components/common/Spinner.svelte';
		import OnBoarding from '$lib/components/OnBoarding.svelte';
		import SensitiveInput from '$lib/components/common/SensitiveInput.svelte';
		import TelegramLoginWidget from '$lib/components/auth/TelegramLoginWidget.svelte';
	import { sanitizeRedirectPath } from '$lib/utils/airis/return_to';
	import { vkIdLogin, type VkIdProvider } from '$lib/utils/airis/vkid';
	import { trackEvent } from '$lib/utils/analytics';

	const i18n = getContext('i18n');
	const analyticsSource = (): string =>
		$page.url.searchParams.get('src')?.replace(/[^a-z0-9_-]/gi, '_').slice(0, 64) ||
		'direct';

	let loaded = false;

	let mode = $config?.features.enable_ldap ? 'ldap' : 'signin';

	let form = null;
	let requestedMode: string | null = null;
	let signupEnabled = true;
	let verificationNotice = '';
	let passwordAuthEnabled = false;
	let emailSignInEnabled = false;
	let ldapSignInEnabled = false;
	let choiceEmailPrimaryMode: 'signin' | 'signup' | 'ldap' = 'signin';
	let choiceEmailPrimaryLabelKey = 'Continue with Email';
	let choiceEmailSecondaryMode: 'signin' | 'ldap' | null = null;

	let name = '';
	let email = '';
	let password = '';
	let confirmPassword = '';
	let legalAccepted = false;
	let productEmailsOptIn = true;

	let ldapUsername = '';
			let panel: 'choice' | 'email' = 'choice';
			let panelAuto = true;
			let submitting = false;
			let telegramLoading = false;
			let vkidLoadingProvider: VkIdProvider | null = null;
			let vkidConsentProvider: VkIdProvider | null = null;

			type SocialProvider = 'yandex' | 'vk' | 'github';
			let oauthRedirectingTo: SocialProvider | null = null;

	$: yandexEnabled = Boolean($config?.oauth?.providers?.yandex);
	$: githubEnabled = Boolean($config?.oauth?.providers?.github);
	$: vkEnabled = Boolean($config?.oauth?.providers?.vk);
	$: vkIdEnabled = Boolean($config?.oauth?.providers?.vk?.app_id);
	$: telegramEnabled = Boolean($config?.telegram?.enabled) && Boolean($config?.telegram?.bot_username);
	$: telegramVisible = telegramEnabled;
	$: hasSocialProviders = yandexEnabled || githubEnabled || vkEnabled || telegramVisible;

	$: signupEnabled = $config?.features.enable_signup ?? true;
	$: passwordAuthEnabled =
		($config?.features.enable_login_form ?? false) ||
		($config?.features.enable_ldap ?? false) ||
		signupEnabled;
	$: emailSignInEnabled = Boolean($config?.features.enable_login_form);
	$: ldapSignInEnabled = Boolean($config?.features.enable_ldap);

	$: choiceEmailPrimaryMode =
		($config?.onboarding ?? false)
			? 'signup'
			: emailSignInEnabled
				? 'signin'
				: signupEnabled
					? 'signup'
					: ldapSignInEnabled
						? 'ldap'
						: 'signin';

	$: choiceEmailPrimaryLabelKey =
		choiceEmailPrimaryMode === 'ldap' ? 'Continue with LDAP' : 'Continue with Email';

	$: choiceEmailSecondaryMode =
		choiceEmailPrimaryMode === 'signup' && (emailSignInEnabled || ldapSignInEnabled)
			? emailSignInEnabled
				? 'signin'
				: 'ldap'
			: null;

	const setSessionUser = async (
		sessionUser:
			| (SessionUser & { token?: string })
			| MfaChallenge
			| { next_step: 'pending' }
			| null,
		redirectPath: string | null = null
	): Promise<void> => {
		if (sessionUser) {
			if ('next_step' in sessionUser && sessionUser.next_step === 'pending') {
				pendingApproval = true;
				return;
			}
			if ('challenge_token' in sessionUser) {
				mfaChallenge = sessionUser;
				password = '';
				confirmPassword = '';
				return;
			}
			if (window.tether && sessionUser.token) {
				try {
					const access = await window.tether.signedIn(sessionUser.token);
					sessionUser = { ...sessionUser, token: access.token, expires_at: access.expiresAt };
					await applyTetherToken(access);
				} catch (error) {
					toast.error(String(error));
					return;
				}
			}
			trackEvent(mode === 'signup' ? 'signup_completed' : 'login_completed', {
				method: 'auth',
				source: analyticsSource()
			});
			mfaChallenge = null;
			pendingApproval = false;
			toast.success($i18n.t(`You're now logged in.`));
			if (sessionUser.token) {
				localStorage.token = sessionUser.token;
			}
			$socket?.emit('user-join', { auth: { token: sessionUser.token } });
			await user.set(sessionUser);
			await config.set(await getBackendConfig());

			// Update user timezone
			const timezone = getUserTimezone();
			if (sessionUser.token && timezone) {
				updateUserTimezone(sessionUser.token, timezone);
			}

			const safeRedirect =
				sanitizeRedirectPath(redirectPath ?? sessionStorage.getItem('auth:continue') ?? $page.url.searchParams.get('redirect')) || '/';
			await goto(safeRedirect);
			localStorage.removeItem('redirectPath');
		}
	};

	const signInHandler = async () => {
		const sessionUser = await userSignIn(email, password).catch((error) => {
			toast.error(`${error}`);
			return null;
		});

		await setSessionUser(sessionUser);
	};

	const signUpHandler = async () => {
		if ($config?.features?.enable_signup_password_confirmation) {
			if (password !== confirmPassword) {
				toast.error($i18n.t('Passwords do not match.'));
				return;
			}
		}

		if (!legalAccepted) {
			toast.error($i18n.t('You must accept the terms and privacy policy'));
			return;
		}

		const registration = await userSignUp(
			name,
			email,
			password,
			generateInitialsImage(name),
			legalAccepted,
			productEmailsOptIn
		).catch((error) => {
			toast.error(`${error}`);
			return null;
		});

		if (registration?.verification_required) {
			verificationNotice = `Откройте ссылку из письма на ${email}, чтобы войти в Airis. Ссылка действует 24 часа.`;
			mode = 'signin';
			password = '';
			confirmPassword = '';
			trackEvent('signup_completed', { method: 'auth', source: analyticsSource() });
		}
	};

	const ldapSignInHandler = async () => {
		const sessionUser = await ldapUserSignIn(ldapUsername, password).catch((error) => {
			toast.error(`${error}`);
			return null;
		});
		await setSessionUser(sessionUser);
	};

	const submitHandler = async () => {
		if (submitting) return;
		verificationNotice = '';
		if (mode === 'signup') {
			trackSignupStart('email');
		}
		submitting = true;
		try {
			if (mode === 'ldap') {
				await ldapSignInHandler();
			} else if (mode === 'signin') {
				await signInHandler();
			} else {
				await signUpHandler();
			}
		} finally {
			submitting = false;
		}
	};

	const trackSignupStart = (method: string): void => {
		if (mode === 'signup') trackEvent('signup_started', { method, source: analyticsSource() });
	};

		const startSocialLogin = (provider: SocialProvider): void => {
			if (oauthRedirectingTo) return;
			trackSignupStart(provider);
			oauthRedirectingTo = provider;

		if (provider === 'yandex') {
			window.location.href = `${WEBUI_BASE_URL}/api/v1/oauth/yandex/login`;
			return;
		}
		if (provider === 'github') {
			window.location.href = `${WEBUI_BASE_URL}/oauth/github/login`;
			return;
		}
			if (provider === 'vk') {
				// VK ID uses the embedded widget. This is the legacy redirect-based flow.
				window.location.href = `${WEBUI_BASE_URL}/api/v1/oauth/vk/login`;
			}
		};

		const vkIdDirectAuthHandler = async (provider: VkIdProvider): Promise<void> => {
			if (vkidLoadingProvider || oauthRedirectingTo || submitting) return;

			const appId = $config?.oauth?.providers?.vk?.app_id;
			const redirectUrl = $config?.oauth?.providers?.vk?.redirect_url || '';

			if (!appId) {
				toast.error($i18n.t('VK ID is not configured'));
				return;
			}

			vkidLoadingProvider = provider;
			trackSignupStart('vkid');
			try {
				const requestEmailConsent = vkidConsentProvider === provider;
				const { authResponse, authData } = await vkIdLogin(
					provider,
					appId,
					redirectUrl,
					requestEmailConsent
				);
				const callbackResponse = await fetch(`${WEBUI_BASE_URL}/api/v1/oauth/vkid/callback`, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						code: authResponse.code,
						device_id: authResponse.device_id,
						access_token: authData?.access_token,
						user_id: authData?.user_id,
						email: authData?.email
					})
				});

				const callbackData = (await callbackResponse.json()) as Record<string, unknown>;
				if (!callbackResponse.ok) {
					if (
						callbackResponse.status === 400 &&
						callbackResponse.headers.get('X-Airis-Auth-Error') === 'provider_email_required'
					) {
						vkidConsentProvider = provider;
						if (!requestEmailConsent) {
							throw new Error(
								'Почта не получена. Нажмите ту же кнопку входа ещё раз, чтобы запросить разрешение на её передачу.'
							);
						}
					}
					throw new Error(
						String(callbackData.detail || callbackData.message || 'VK ID authentication failed')
					);
				}

				if (callbackData.next_step === 'pending') {
					await setSessionUser({ next_step: 'pending' });
					return;
				}
				if (
					(callbackData.next_step === 'enroll' ||
						callbackData.next_step === 'verify' ||
						callbackData.next_step === 'recover') &&
					typeof callbackData.challenge_token === 'string' &&
					typeof callbackData.expires_in === 'number'
				) {
					await setSessionUser({
						next_step: callbackData.next_step,
						challenge_token: callbackData.challenge_token,
						expires_in: callbackData.expires_in
					});
					return;
				}

				const token = typeof callbackData.token === 'string' ? callbackData.token : '';
				if (!token) {
					throw new Error('VK ID authentication failed');
				}

				const sessionUser = await getSessionUser(token).catch((error) => {
					throw error;
				});
				if (!sessionUser) {
					throw new Error('VK ID authentication failed');
				}
				await setSessionUser(sessionUser);
			} catch (error) {
				toast.error(`${error}`);
			} finally {
				vkidLoadingProvider = null;
			}
		};

			const telegramAuthHandler = async (payload: Record<string, unknown>) => {
				if (telegramLoading) return;

			telegramLoading = true;
			trackSignupStart('telegram');
			try {
				const { state } = await getTelegramAuthState();
				const sessionUser = await telegramSignIn(state, payload);
				await setSessionUser(sessionUser);
			} catch (error) {
				if (error === 'NOT_LINKED') {
					toast.error(
						$i18n.t('Telegram account is not linked. Sign in and link it in Settings.')
					);
				} else {
					toast.error(`${error}`);
				}
			} finally {
				telegramLoading = false;
			}
		};

	const closeAuth = (): void => {
		// Make /auth feel like a modal, but avoid navigating into OAuth/provider pages.
		try {
			const referrer = typeof document !== 'undefined' ? document.referrer : '';
			if (typeof window !== 'undefined' && referrer) {
				const refUrl = new URL(referrer);
				const isSameOrigin = refUrl.origin === window.location.origin;
				const refPath = refUrl.pathname;
				const isOauthHop =
					refPath.startsWith('/oauth/') || refPath.startsWith('/api/v1/oauth/');
				const isAuthPath = refPath === '/auth';

				if (isSameOrigin && !isOauthHop && !isAuthPath) {
					void goto(`${refUrl.pathname}${refUrl.search}${refUrl.hash}`);
					return;
				}
			}
		} catch {
			// Fall through to a safe close target.
		}

		void goto('/welcome');
	};

	const oauthCallbackHandler = async () => {
		// Get the value of the 'token' cookie
		function getCookie(name: string): string | null {
			const match = document.cookie.match(
				new RegExp('(?:^|; )' + name.replace(/([.$?*|{}()[\]\\/+^])/g, '\\$1') + '=([^;]*)')
			);
			return match ? decodeURIComponent(match[1]) : null;
		}

		const token = getCookie('token');
		if (!token) {
			return;
		}

		const sessionUser = await getSessionUser(token).catch((error) => {
			toast.error(`${error}`);
			return null;
		});

		if (!sessionUser) {
			return;
		}

		localStorage.token = token;
		await setSessionUser(sessionUser, sessionStorage.getItem('auth:continue') || localStorage.getItem('redirectPath'));
	};

	let onboarding = false;

	async function setLogoImage(): Promise<void> {
		await tick();
		const logo = document.querySelector<HTMLImageElement>('#logo');

		if (logo) {
			logo.src = `${WEBUI_BASE_URL}/static/favicon.svg`;
			logo.style.filter = '';
		}
	}

	onMount(async () => {
		const redirectPath = sanitizeRedirectPath($page.url.searchParams.get('redirect'));
		const logout = $page.url.searchParams.get('state') === 'logout';
		if (
			$user &&
			!logout &&
			!$page.url.searchParams.has('mfa') &&
			!$page.url.searchParams.has('pending')
		) {
			await goto(redirectPath || '/');
			return;
		}
		if (redirectPath) {
			localStorage.setItem('redirectPath', redirectPath);
		}

		const error = $page.url.searchParams.get('error');
		const message = $page.url.searchParams.get('message');
		if (error) {
			toast.error(message || error);
		}

		if ($page.url.searchParams.has('mfa')) {
			localStorage.removeItem('token');
			try {
				mfaChallenge = await mfaRequest('challenge');
			} catch (error) {
				toast.error(error instanceof Error ? error.message : String(error));
			}
			loaded = true;
			return;
		}
		if ($page.url.searchParams.has('pending')) {
			pendingApproval = true;
			loaded = true;
			return;
		}
		if (!logout) await oauthCallbackHandler();
		form = $page.url.searchParams.get('form');
		requestedMode = form ?? $page.url.searchParams.get('mode');
		if (requestedMode === 'signup' && ($config?.features.enable_signup ?? true)) {
			mode = 'signup';
		} else if (requestedMode === 'signin' && $config?.features.enable_login_form) {
			mode = $config?.features.enable_ldap ? 'ldap' : 'signin';
		}

		// Auto-redirect to SSO when OAUTH_AUTO_REDIRECT is enabled and the
		// deployment is unambiguously SSO-only (single provider, no login form,
		// no LDAP). Suppressed after logout, by ?form=, ?error=, onboarding,
		// trusted-header auth, or an existing session/token.
		if ($config?.oauth?.auto_redirect && !logout && !form && !error) {
			const providers = Object.keys($config?.oauth?.providers ?? {});
			if (
				providers.length === 1 &&
				$config?.features?.auth !== false &&
				$config?.features?.enable_login_form === false &&
				!$config?.features?.enable_ldap &&
				!$config?.features?.auth_trusted_header &&
				!$config?.onboarding &&
				!localStorage.token &&
				!document.cookie.split('; ').some((c) => c.startsWith('token='))
			) {
				window.location.href = `${WEBUI_BASE_URL}/oauth/${providers[0]}/login`;
				return;
			}
		}

		// Default panel: choice (social + email) unless the caller explicitly asks for a form,
		// or we have no social providers configured.
		const configReady = $config !== undefined;
		const shouldOpenEmailPanel =
			requestedMode === 'signup' ||
			requestedMode === 'signin' ||
			requestedMode === 'ldap' ||
			($config?.onboarding ?? false) ||
			(configReady && !hasSocialProviders);
		panel = shouldOpenEmailPanel ? 'email' : 'choice';

		loaded = true;
		setLogoImage();
		trackEvent('auth_viewed', { mode, source: analyticsSource() });
		if (mode === 'signup') {
			trackEvent('signup_form_viewed', { source: analyticsSource() });
		}

		if (($config?.features.auth_trusted_header ?? false) || $config?.features.auth === false) {
			await signInHandler();
		} else {
			onboarding = $config?.onboarding ?? false;
		}
	});

	// Panel auto-selection should respect late-loaded config (common on cold start) but never
	// override an explicit user action.
	$: if (loaded && panelAuto && $config !== undefined) {
		const shouldOpenEmailPanel =
			requestedMode === 'signup' ||
			requestedMode === 'signin' ||
			requestedMode === 'ldap' ||
			($config?.onboarding ?? false) ||
			!hasSocialProviders;
		panel = shouldOpenEmailPanel ? 'email' : 'choice';
	}
</script>

<svelte:head>
	<!-- LICENSE covers this Open WebUI browser-title identifier.
	Do not alter, remove, obscure, or replace it except as LICENSE permits:
	https://docs.openwebui.com/license. -->
	<title>
		{`${$WEBUI_NAME}`}
	</title>
</svelte:head>

<OnBoarding
	bind:show={onboarding}
	getStartedHandler={() => {
		onboarding = false;
		mode = $config?.features.enable_ldap ? 'ldap' : 'signup';
	}}
/>

<div class="w-full min-h-[100dvh] relative font-primary text-white" id="auth-page">
	<div id="main-content" tabindex="-1" class="sr-only start-0 top-0"></div>
	<!-- Background: OLED dark with subtle soft glow -->
	<div
		class="absolute inset-0 bg-[radial-gradient(900px_650px_at_10%_-10%,rgba(255,255,255,0.10),transparent),radial-gradient(900px_650px_at_90%_110%,rgba(255,255,255,0.06),transparent),linear-gradient(180deg,#0b0b0c_0%,#000000_70%)]"
	></div>
	<div
		class="absolute inset-0 pointer-events-none opacity-70 bg-[radial-gradient(600px_420px_at_20%_20%,rgba(56,189,248,0.10),transparent),radial-gradient(700px_500px_at_80%_75%,rgba(99,102,241,0.08),transparent)]"
	></div>

	<div class="w-full absolute top-0 left-0 right-0 h-8 drag-region"></div>

	{#if loaded && !onboarding}
			<div
				class="fixed inset-0 z-50 flex justify-center overflow-y-auto overscroll-contain px-4 py-10 sm:py-14"
				id="auth-container"
			>
			<div class="w-full max-w-sm">
				{#if mfaChallenge}
					<MfaChallengeForm
						challenge={mfaChallenge}
						onComplete={setSessionUser}
						onCancel={() => {
							mfaChallenge = null;
							window.location.href = '/auth?state=logout&form=signin';
						}}
					/>
				{:else if pendingApproval}
					<p class="py-14 text-sm text-white/60">
						{$i18n.t('Your account is awaiting administrator approval.')}
					</p>
				{:else if ($config?.features.auth_trusted_header ?? false) || $config?.features.auth === false}
					<div class="py-14">
						<div
							class="flex items-center justify-center gap-3 text-xl text-center font-semibold text-white/90"
						>
							<div>
								{$i18n.t('Signing in to {{WEBUI_NAME}}', { WEBUI_NAME: $WEBUI_NAME })}
							</div>
							<Spinner className="size-5" />
						</div>
					</div>
				{:else}
					<div
						class="relative overflow-hidden rounded-[32px] border border-white/10 bg-[#0b0b0c]/75 shadow-[0_35px_120px_rgba(0,0,0,0.75)] backdrop-blur-xl animate-[fade-up_650ms_ease-out_both]"
					>
						<div
							class="absolute inset-0 pointer-events-none bg-[radial-gradient(600px_420px_at_15%_0%,rgba(255,255,255,0.10),transparent),radial-gradient(700px_500px_at_85%_110%,rgba(255,255,255,0.06),transparent)]"
						></div>

							<button
								type="button"
								class="absolute top-4 right-4 z-20 size-10 pointer-events-auto rounded-full border border-white/10 bg-white/5 hover:bg-white/10 transition flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
								on:click={closeAuth}
								aria-label={$i18n.t('Close')}
							>
							<svg
								xmlns="http://www.w3.org/2000/svg"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								stroke-width="2"
								stroke-linecap="round"
								stroke-linejoin="round"
								class="size-5 text-white/80"
								aria-hidden="true"
							>
								<path d="M18 6 6 18" />
								<path d="m6 6 12 12" />
							</svg>
						</button>

						<div class="relative px-6 pt-12 pb-7 sm:px-7 sm:pt-12 sm:pb-8">
							{#if $config?.metadata?.auth_logo_position === 'center'}
								<div class="flex justify-center mb-5 animate-[fade-up_650ms_ease-out_both]">
									<!-- LICENSE covers the Open WebUI sign-in logo: https://docs.openwebui.com/license. -->
									<img
										id="logo"
										crossorigin="anonymous"
										src="{WEBUI_BASE_URL}/static/favicon.svg"
										class="size-14 rounded-2xl border border-white/10 bg-white/5"
										alt=""
									/>
								</div>
							{/if}

									{#if panel === 'choice'}
										<div class="text-center">
											<div
												class="text-balance text-[2rem] sm:text-[2.15rem] font-semibold tracking-tight leading-[1.05] animate-[fade-up_650ms_ease-out_both]"
											>
												{$i18n.t('Sign in or sign up')}
											</div>
											<div class="mt-3 text-sm text-white/60 animate-[fade-up_650ms_ease-out_80ms_both]">
												{$i18n.t('Select an auth method')}
											</div>

									<div
										class="mt-5 flex justify-center text-white/70 animate-[fade-up_650ms_ease-out_140ms_both]"
									>
										<svg
											xmlns="http://www.w3.org/2000/svg"
											viewBox="0 0 24 24"
											fill="none"
											stroke="currentColor"
											stroke-width="2"
											stroke-linecap="round"
											stroke-linejoin="round"
											class="size-6"
											aria-hidden="true"
										>
											<path d="M12 5v14" />
											<path d="m19 12-7 7-7-7" />
										</svg>
									</div>
								</div>

									<div class="mt-6 space-y-3 animate-[fade-up_650ms_ease-out_200ms_both]">
										{#if yandexEnabled}
												<button
													type="button"
													class="group w-full min-h-[56px] rounded-full border border-white/10 bg-white/5 hover:bg-white/10 transition flex items-center px-4 gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 disabled:opacity-60 disabled:cursor-not-allowed"
													on:click={() => startSocialLogin('yandex')}
													disabled={oauthRedirectingTo !== null || submitting || telegramLoading || vkidLoadingProvider !== null}
												>
													<span
														class="size-10 rounded-full overflow-hidden bg-white flex items-center justify-center"
														aria-hidden="true"
													>
														<img
															src="{WEBUI_BASE_URL}/static/brand/yandex.png"
															class="block size-full object-contain"
															alt=""
															aria-hidden="true"
														/>
													</span>
													<span class="text-sm font-semibold"
														>{$i18n.t('Continue with {{provider}}', {
															provider: $i18n.t('Yandex')
														})}</span
													>
												<span class="ml-auto text-white/70">
													{#if oauthRedirectingTo === 'yandex'}
														<Spinner className="size-4" />
												{:else}
													<svg
														xmlns="http://www.w3.org/2000/svg"
														viewBox="0 0 24 24"
														fill="none"
														stroke="currentColor"
														stroke-width="2"
														stroke-linecap="round"
														stroke-linejoin="round"
														class="size-5 transition group-hover:translate-x-0.5"
														aria-hidden="true"
													>
														<path d="M5 12h14" />
														<path d="m13 5 7 7-7 7" />
													</svg>
												{/if}
											</span>
											</button>
										{/if}

											{#if vkEnabled || githubEnabled || telegramVisible}
												<div class="mt-1 flex items-center justify-center gap-2 sm:gap-3">
													{#if telegramVisible}
															<div
																class={`relative size-12 rounded-full border border-white/10 bg-white/5 transition overflow-hidden ${
																	submitting ||
																	telegramLoading ||
																	oauthRedirectingTo !== null ||
																	vkidLoadingProvider !== null
																		? 'opacity-60 cursor-not-allowed'
																		: 'hover:bg-white/10 cursor-pointer'
																}`}
																aria-label={$i18n.t('Continue with {{provider}}', { provider: 'Telegram' })}
															>
															<div class="absolute inset-0 flex items-center justify-center pointer-events-none">
																<img
																	src="{WEBUI_BASE_URL}/static/brand/telegram.svg"
																	class="block size-8 object-contain"
																	alt=""
																	aria-hidden="true"
																/>
																{#if telegramLoading}
																	<div class="absolute inset-0 flex items-center justify-center">
																		<Spinner className="size-4" />
																	</div>
																{/if}
															</div>

															<div class="absolute inset-0 telegram-widget-root">
																<TelegramLoginWidget
																	botUsername={$config?.telegram?.bot_username ?? ''}
																	size="small"
																	radius={18}
																	showUserPic={false}
																	containerClass="telegram-widget-icon"
																	on:auth={(event) => {
																		telegramAuthHandler(event.detail);
																	}}
																/>
															</div>

										{#if submitting || telegramLoading || oauthRedirectingTo !== null || vkidLoadingProvider !== null}
											<!-- svelte-ignore element_invalid_self_closing_tag -->
											<div class="absolute inset-0 cursor-not-allowed" />
																{/if}
															</div>
															{/if}

													{#if vkEnabled}
															<button
																type="button"
																class="relative size-12 rounded-full border border-white/10 bg-white/5 hover:bg-white/10 transition flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 disabled:opacity-60 disabled:cursor-not-allowed"
																	on:click={() => {
																		if (vkIdEnabled) {
																			void vkIdDirectAuthHandler('vk');
																		} else {
																			startSocialLogin('vk');
																		}
																	}}
																disabled={oauthRedirectingTo !== null || submitting || vkidLoadingProvider !== null}
																aria-label={$i18n.t('Continue with {{provider}}', { provider: 'VK' })}
															>
																	<img
																			src="{WEBUI_BASE_URL}/static/brand/vk.svg"
																			class="block size-8 object-contain"
																			alt=""
																			aria-hidden="true"
																		/>
																{#if vkidLoadingProvider === 'vk'}
																	<div class="absolute inset-0 flex items-center justify-center">
																		<Spinner className="size-4" />
																	</div>
																{/if}
																</button>
															{/if}

															{#if vkEnabled && vkIdEnabled}
																<button
																	type="button"
																	class="relative size-12 rounded-full border border-white/10 bg-white/5 hover:bg-white/10 transition flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 disabled:opacity-60 disabled:cursor-not-allowed"
																	on:click={() => {
																		void vkIdDirectAuthHandler('ok');
																	}}
																	disabled={oauthRedirectingTo !== null || submitting || vkidLoadingProvider !== null}
																	aria-label={$i18n.t('Continue with {{provider}}', { provider: 'OK' })}
																>
																	<img
																		src="{WEBUI_BASE_URL}/static/brand/ok.svg"
																		class="block size-8 object-contain"
																		alt=""
																		aria-hidden="true"
																	/>
																	{#if vkidLoadingProvider === 'ok'}
																		<div class="absolute inset-0 flex items-center justify-center">
																			<Spinner className="size-4" />
																		</div>
																	{/if}
																</button>

																<button
																	type="button"
																	class="relative size-12 rounded-full border border-white/10 bg-white/5 hover:bg-white/10 transition flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 disabled:opacity-60 disabled:cursor-not-allowed"
																	on:click={() => {
																		void vkIdDirectAuthHandler('mail');
																	}}
																	disabled={oauthRedirectingTo !== null || submitting || vkidLoadingProvider !== null}
																	aria-label={$i18n.t('Continue with {{provider}}', { provider: 'Mail.ru' })}
																>
																	<img
																		src="{WEBUI_BASE_URL}/static/brand/mailru.svg"
																		class="block size-8 object-contain"
																		alt=""
																		aria-hidden="true"
																	/>
																	{#if vkidLoadingProvider === 'mail'}
																		<div class="absolute inset-0 flex items-center justify-center">
																			<Spinner className="size-4" />
																		</div>
																	{/if}
																</button>
															{/if}

														{#if githubEnabled}
															<button
																type="button"
																class="size-12 rounded-full border border-white/10 bg-white/5 hover:bg-white/10 transition flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 disabled:opacity-60 disabled:cursor-not-allowed"
															on:click={() => startSocialLogin('github')}
															disabled={oauthRedirectingTo !== null || submitting || telegramLoading || vkidLoadingProvider !== null}
																aria-label={$i18n.t('Continue with {{provider}}', { provider: 'GitHub' })}
															>
																	<img
																		src="{WEBUI_BASE_URL}/static/brand/github.svg"
																	class="block size-7 object-contain"
																	alt=""
																	aria-hidden="true"
																/>
														</button>
													{/if}
												</div>

											{/if}
										</div>

										{#if passwordAuthEnabled}
											<div class="mt-6 flex items-center gap-3 animate-[fade-up_650ms_ease-out_260ms_both]">
												<div class="h-px flex-1 bg-white/10"></div>
											<div class="text-xs font-semibold uppercase tracking-widest text-white/40">
												{$i18n.t('or')}
											</div>
											<div class="h-px flex-1 bg-white/10"></div>
										</div>

										<div class="mt-5 space-y-3 animate-[fade-up_650ms_ease-out_320ms_both]">
												<button
													type="button"
													class="group w-full min-h-[56px] rounded-full border border-white/10 bg-white/5 hover:bg-white/10 transition flex items-center justify-center gap-3 px-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 disabled:opacity-60 disabled:cursor-not-allowed"
													on:click={() => {
														panel = 'email';
														panelAuto = false;
														mode = choiceEmailPrimaryMode;
													}}
													disabled={oauthRedirectingTo !== null || submitting}
												>
												<span
													class="size-10 rounded-full bg-white/10 border border-white/10 flex items-center justify-center text-white/90"
													aria-hidden="true"
												>
												<svg
													xmlns="http://www.w3.org/2000/svg"
													viewBox="0 0 24 24"
													fill="none"
													stroke="currentColor"
													stroke-width="2"
													stroke-linecap="round"
													stroke-linejoin="round"
													class="size-5"
													aria-hidden="true"
												>
													<rect x="3" y="5" width="18" height="14" rx="2" />
													<path d="m3 7 9 6 9-6" />
													</svg>
													</span>
													<span class="text-sm font-semibold"
														>{$i18n.t(choiceEmailPrimaryLabelKey)}</span
													>
												</button>

												{#if emailSignInEnabled}
													<div class="flex justify-center">
														<a
															href="/forgot-password"
															class="text-xs font-semibold text-white/60 hover:text-white/90 hover:underline transition"
														>
															{$i18n.t('Forgot password?')}
														</a>
													</div>
												{/if}

												{#if choiceEmailSecondaryMode}
													<button
														type="button"
														class="w-full text-center text-sm font-semibold text-white/60 hover:text-white/90 transition underline underline-offset-4 decoration-white/20 hover:decoration-white/40"
														on:click={() => {
															if (!choiceEmailSecondaryMode) return;
															panel = 'email';
															panelAuto = false;
															mode = choiceEmailSecondaryMode;
														}}
														disabled={oauthRedirectingTo !== null || submitting}
													>
														{$i18n.t('Already have an account?')}
													</button>
												{/if}
											</div>
										{/if}

									<div
										class="mt-6 text-xs leading-relaxed text-white/40 animate-[fade-up_650ms_ease-out_380ms_both]"
									>
										{$i18n.t('By continuing, you agree to the')}
										<a
											href="/terms"
											target="_blank"
											rel="noreferrer"
											class="underline underline-offset-4 decoration-white/20 hover:decoration-white/50 transition"
											>{$i18n.t('Terms of Service')}</a
										>
										{$i18n.t('and')}
										<a
											href="/privacy"
											target="_blank"
											rel="noreferrer"
											class="underline underline-offset-4 decoration-white/20 hover:decoration-white/50 transition"
											>{$i18n.t('Privacy Policy')}</a
										>.
									</div>
								{:else}
								<div class="animate-[fade-up_650ms_ease-out_both]">
									<div class="flex items-center justify-between">
										{#if hasSocialProviders}
												<button
													type="button"
														class="inline-flex items-center gap-2 text-xs font-semibold text-white/60 hover:text-white/90 transition"
														on:click={() => {
															panel = 'choice';
															panelAuto = false;
														}}
														disabled={submitting}
													>
												<svg
													xmlns="http://www.w3.org/2000/svg"
													viewBox="0 0 24 24"
													fill="none"
													stroke="currentColor"
													stroke-width="2"
													stroke-linecap="round"
													stroke-linejoin="round"
													class="size-4"
													aria-hidden="true"
												>
													<path d="M15 18l-6-6 6-6" />
												</svg>
														{$i18n.t('Back')}
													</button>
												{:else}
													<div></div>
												{/if}
											<div></div>
										</div>

									<div class="mt-5 text-center">
										<div class="text-2xl font-semibold tracking-tight">
											{#if $config?.onboarding ?? false}
												{$i18n.t('Create Admin Account')}
											{:else if mode === 'signup'}
												{$i18n.t(`Sign up to {{WEBUI_NAME}}`, { WEBUI_NAME: $WEBUI_NAME })}
											{:else if mode === 'ldap'}
												{$i18n.t(`Sign in to {{WEBUI_NAME}} with LDAP`, { WEBUI_NAME: $WEBUI_NAME })}
											{:else}
												{$i18n.t(`Sign in to {{WEBUI_NAME}}`, { WEBUI_NAME: $WEBUI_NAME })}
											{/if}
											</div>
											<div class="mt-2 text-sm text-white/60">
												{#if verificationNotice}
													<span role="status">{verificationNotice}</span>
												{:else if mode === 'signup'}
													{$i18n.t('This may take a minute')}
												{:else if mode === 'ldap'}
													{$i18n.t('Username and Password')}
												{:else}
													{$i18n.t('Email and Password')}
												{/if}
											</div>
										</div>

									{#if passwordAuthEnabled}
										<form
											class="mt-6 space-y-3 text-left"
											on:submit={(e) => {
												e.preventDefault();
												submitHandler();
											}}
										>
											{#if mode === 'signup'}
												<div>
													<label for="name" class="sr-only">{$i18n.t('Name')}</label>
														<input
															bind:value={name}
															type="text"
															id="name"
																	class="ym-disable-keys w-full min-h-[52px] rounded-2xl border border-white/10 bg-white/5 px-4 text-sm text-white placeholder:text-white/40 outline-none focus-visible:ring-2 focus-visible:ring-white/20 focus-visible:border-white/20"
															autocomplete="name"
															placeholder={$i18n.t('Enter Your Full Name')}
															required
														/>
												</div>
											{/if}

											{#if mode === 'ldap'}
												<div>
													<label for="username" class="sr-only">{$i18n.t('Username')}</label>
														<input
															bind:value={ldapUsername}
															type="text"
															id="username"
																	class="ym-disable-keys w-full min-h-[52px] rounded-2xl border border-white/10 bg-white/5 px-4 text-sm text-white placeholder:text-white/40 outline-none focus-visible:ring-2 focus-visible:ring-white/20 focus-visible:border-white/20"
															autocomplete="username"
															name="username"
															placeholder={$i18n.t('Enter Your Username')}
															required
														/>
												</div>
											{:else}
												<div>
													<label for="email" class="sr-only">{$i18n.t('Email')}</label>
														<input
															bind:value={email}
															type={mode === 'signup' ? 'email' : 'text'}
															inputmode="email"
															autocapitalize="off"
															autocorrect="off"
															spellcheck="false"
															id="email"
															class="w-full min-h-[52px] rounded-2xl border border-white/10 bg-white/5 px-4 text-sm text-white placeholder:text-white/40 outline-none focus-visible:ring-2 focus-visible:ring-white/20 focus-visible:border-white/20"
															autocomplete="email"
															name="email"
															placeholder={$i18n.t('Enter Your Email')}
															required
														/>
												</div>
											{/if}

												<div>
													<label for="password" class="sr-only">{$i18n.t('Password')}</label>
														<SensitiveInput
															bind:value={password}
															type="password"
														id="password"
														outerClassName="w-full min-h-[52px] flex items-center rounded-2xl border border-white/10 bg-white/5 px-4 outline-none focus-within:ring-2 focus-within:ring-white/20 focus-within:border-white/20"
														inputClassName="w-full text-sm bg-transparent outline-none text-white placeholder:text-white/40"
														showButtonClassName="pl-2 pr-0.5 text-white/60 hover:text-white/90 transition focus-visible:outline-none"
														placeholder={$i18n.t('Enter Your Password')}
														autocomplete={mode === 'signup' ? 'new-password' : 'current-password'}
														name="password"
															required
														/>
												</div>

												{#if mode === 'signin' && emailSignInEnabled}
													<div class="mt-1 flex justify-end">
														<a
															href={`/forgot-password${email ? `?email=${encodeURIComponent(email)}` : ''}`}
															class="text-xs font-semibold text-white/60 hover:text-white/90 hover:underline transition"
														>
															{$i18n.t('Forgot password?')}
														</a>
													</div>
												{/if}

												{#if mode === 'signup' && $config?.features?.enable_signup_password_confirmation}
													<div>
														<label for="confirm-password" class="sr-only">
														{$i18n.t('Confirm Password')}
													</label>
														<SensitiveInput
															bind:value={confirmPassword}
															type="password"
															id="confirm-password"
															outerClassName="w-full min-h-[52px] flex items-center rounded-2xl border border-white/10 bg-white/5 px-4 outline-none focus-within:ring-2 focus-within:ring-white/20 focus-within:border-white/20"
															inputClassName="w-full text-sm bg-transparent outline-none text-white placeholder:text-white/40"
															showButtonClassName="pl-2 pr-0.5 text-white/60 hover:text-white/90 transition focus-visible:outline-none"
															placeholder={$i18n.t('Confirm Your Password')}
															autocomplete="new-password"
															name="confirm-password"
															required
														/>
												</div>
											{/if}

												{#if mode === 'signup'}
													<div class="pt-1">
														<div class="flex items-start gap-2 text-xs text-white/60">
																<input
																	id="legal-accept"
																	type="checkbox"
																	bind:checked={legalAccepted}
																	class="mt-0.5 size-4 rounded border-white/20 bg-white/5 text-white focus:ring-white/20"
																/>
															<label for="legal-accept" class="leading-relaxed">
																{$i18n.t('I accept the')}
																<a
																	href="/terms"
																	target="_blank"
																	rel="noreferrer"
																	class="text-white/90 font-semibold hover:underline"
																	>{$i18n.t('Terms of Service')}</a
																>
																{$i18n.t('and')}
																<a
																	href="/privacy"
																	target="_blank"
																	rel="noreferrer"
																	class="text-white/90 font-semibold hover:underline"
											>{$i18n.t('Privacy Policy')}</a
										>
										{$i18n.t('and')} {$i18n.t('give consent to')}
										<a
											href="/documents/consent"
											target="_blank"
											rel="noreferrer"
											class="text-white/90 font-semibold hover:underline"
											>{$i18n.t('personal data processing')}</a
										>
										.
															</label>
														</div>
												</div>
											{/if}

											{#if mode === 'signup'}
												<div class="py-2 text-white/60"><ProductEmailChoice bind:checked={productEmailsOptIn} disabled={submitting} /></div>
											{/if}

											<button
												class="mt-2 w-full min-h-[56px] rounded-full font-semibold text-sm transition bg-white text-black hover:bg-white/90 active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
												type="submit"
												disabled={(mode === 'signup' && !legalAccepted) || submitting}
											>
													{#if submitting}
														<span class="inline-flex items-center gap-2">
															<Spinner className="size-4" />
															<span>{$i18n.t('Loading…')}</span>
														</span>
													{:else}
													{mode === 'ldap'
														? $i18n.t('Authenticate')
														: mode === 'signin'
															? $i18n.t('Sign in')
															: ($config?.onboarding ?? false)
																? $i18n.t('Create Admin Account')
																: $i18n.t('Create Account')}
												{/if}
											</button>
										</form>

										{#if signupEnabled && !($config?.onboarding ?? false) && mode !== 'ldap'}
												<div class="mt-4 text-sm text-center text-white/60">
												{mode === 'signin'
													? $i18n.t("Don't have an account?")
													: $i18n.t('Already have an account?')}
												<button
													type="button"
													class="ml-2 font-semibold underline underline-offset-4 decoration-white/20 hover:decoration-white/50 transition"
													on:click={() => {
														if (mode === 'signin') {
															mode = 'signup';
														} else {
															mode = 'signin';
														}
													}}
												>
													{mode === 'signin' ? $i18n.t('Create Account') : $i18n.t('Sign in')}
												</button>
											</div>
										{/if}

										{#if $config?.features.enable_ldap && $config?.features.enable_login_form}
											<div class="mt-3">
													<button
														class="flex justify-center items-center text-xs w-full text-center underline underline-offset-4 decoration-white/20 hover:decoration-white/50 transition text-white/60 hover:text-white/90"
														type="button"
														on:click={() => {
														if (mode === 'ldap')
															mode = ($config?.onboarding ?? false) ? 'signup' : 'signin';
														else mode = 'ldap';
													}}
												>
													<span
														>{mode === 'ldap'
															? $i18n.t('Continue with Email')
															: $i18n.t('Continue with LDAP')}</span
													>
												</button>
											</div>
										{/if}
										{:else}
											<div class="mt-6 rounded-2xl border border-white/10 bg-white/5 p-4 text-center text-sm text-white/60">
												{$i18n.t('Email sign-in is disabled.')}
											</div>
										{/if}
								</div>
							{/if}
						</div>
					</div>
				{/if}

					{#if $config?.metadata?.login_footer}
						<div class="mt-6 px-2">
								<div class="text-[0.7rem] leading-relaxed text-white/50 marked">
								<!-- eslint-disable-next-line svelte/no-at-html-tags -->
								{@html DOMPurify.sanitize(marked($config?.metadata?.login_footer))}
							</div>
						</div>
					{/if}
			</div>
		</div>
	{/if}
</div>

	<style>
		:global(.telegram-widget-root),
		:global(.telegram-widget-root > div) {
			width: 100%;
			height: 100%;
		}

		:global(.telegram-widget-root > div) {
			position: relative;
		}

		:global(.telegram-widget-root > div > .telegram-widget-icon) {
			position: absolute;
			inset: 0;
			width: 100%;
			height: 100%;
		}

		:global(.telegram-widget-icon iframe) {
			position: absolute;
			inset: 0;
			width: 100% !important;
			height: 100% !important;
			display: block !important;
			border: none !important;
			/* iOS Safari can ignore pointer events on fully-transparent iframes. */
			opacity: 0.001 !important;
			cursor: pointer !important;
		}
	</style>
