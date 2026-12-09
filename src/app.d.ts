// See https://kit.svelte.dev/docs/types#app
// for information about these interfaces
declare module 'svelte/elements' {
	interface SvelteWindowAttributes {
		'on:comments:updated'?: (event: Event) => void;
	}
}

declare global {
	const APP_VERSION: string;
	const APP_BUILD_HASH: string;

	// Browser SDKs are installed by the existing script loaders.
	let gapi: import('$lib/utils/google-drive-picker').GoogleDriveLoader | undefined;
	const google: import('$lib/utils/google-drive-picker').GoogleDriveSdk;

	// Some parts of the app treat dict as a generic map type.
	type dict = Record<string, unknown>;

	interface Navigator {
		gpu?: unknown;
	}

	interface Window {
		pdfjsLib?: unknown;
		tether?: {
			version: 1;
			isFocused?(): Promise<boolean>;
			focus?(): Promise<void>;
			onEvent?(
				callback: (
					event:
						| import('$lib/stores').TetherEvent
						| { type: 'theme:update'; data: { theme: 'system' | 'light' | 'dark' } }
				) => Promise<void>
			): () => void;
			signedIn(token: string): Promise<{ token: string; expiresAt: number | null }>;
			refresh(force?: boolean): Promise<{ token: string; expiresAt: number | null } | null>;
			signedOut(): Promise<void>;
			onToken(
				callback: (access: { token: string; expiresAt: number | null } | null) => void
			): () => void;
		};
	}

	class AudioWorkletProcessor {
		readonly port: MessagePort;
	}
	function registerProcessor(name: string, processor: typeof AudioWorkletProcessor): void;

	const APP_BUILD_CHANNEL: 'main' | 'dev' | 'unknown';
	const APP_LICENSES: { name: string; version: string; license: string; url: string }[];

	namespace App {
		interface PageState {
			inbox?: boolean;
			inboxUserId?: string;
			tab?: string;
			settings?: boolean;
		}
		// interface Error {}
		// interface Locals {}
		// interface PageData {}
		// interface Platform {}
	}
}

export {};
