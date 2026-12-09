<script lang="ts">
	import { getContext } from 'svelte';
	import type { Writable } from 'svelte/store';
	import type { i18n as I18n } from 'i18next';
	import type {
		ModelConnection,
		ModelConnectionConfig,
		ConnectionSave,
		ConnectionDelete
	} from '$lib/utils/airis/frontend-contracts';
	import { toast } from 'svelte-sonner';
	import { getErrorMessage } from '$lib/utils/airis/error_message';
	const i18n = getContext<Writable<I18n>>('i18n');

	import Tooltip from '$lib/components/common/Tooltip.svelte';
	import { WEBUI_BASE_URL } from '$lib/constants';
	import Switch from '$lib/components/common/Switch.svelte';
	import AddConnectionModal from '$lib/components/AddConnectionModal.svelte';

	import Cog6 from '$lib/components/icons/Cog6.svelte';
	import ManageOllamaModal from './ManageOllamaModal.svelte';
	import Download from '$lib/components/icons/Download.svelte';

	export let onDelete: ConnectionDelete = () => {};
	export let onSubmit: ConnectionSave = () => {};

	export let url = '';
	export let idx = 0;
	export let config: ModelConnectionConfig | null = {};

	let showManageModal = false;
	let showConfigModal = false;
	let saving = false;
	let enabled = true;
	$: enabled = config?.enable ?? true;
	const submitConnection = async (connection: ModelConnection): Promise<boolean> => {
		if (saving) return false;
		saving = true;
		try {
			if ((await onSubmit(connection)) === false) return false;
			url = connection.url;
			config = { ...connection.config, key: connection.key };
			return true;
		} finally {
			saving = false;
		}
	};
	const toggleConnection = async (): Promise<void> => {
		try {
			await submitConnection({
				url,
				key: config?.key ?? '',
				config: { ...config, enable: enabled }
			});
		} catch (error) {
			toast.error(getErrorMessage(error));
		} finally {
			enabled = config?.enable ?? true;
		}
	};
</script>

<AddConnectionModal
	ollama
	edit
	bind:show={showConfigModal}
	connection={{
		url,
		key: config?.key ?? '',
		config: config
	}}
	{onDelete}
	onSubmit={submitConnection}
/>

<ManageOllamaModal bind:show={showManageModal} urlIdx={idx} />

<div class="group/setting-row flex w-full items-center gap-1.5 text-xs">
	<img
		src={config?.profile_image_url
			? config.profile_image_url.startsWith('/')
				? `${WEBUI_BASE_URL}${config.profile_image_url}`
				: config.profile_image_url
			: `${WEBUI_BASE_URL}/static/favicon.png`}
		alt=""
		class="size-5 shrink-0 rounded-md object-cover"
		class:opacity-50={!(config?.enable ?? true)}
	/>
	<Tooltip
		className="w-full relative"
		content={$i18n.t(`Airis will make requests to "{{url}}/api/chat"`, {
			url
		})}
		placement="top-start"
	>
		<button
			type="button"
			class="flex min-w-0 items-center gap-1.5 text-start cursor-pointer text-base-800 dark:text-base-200 transition-colors duration-150 group-hover/setting-row:text-base-900 group-focus-within/setting-row:text-base-900 dark:group-hover/setting-row:text-white dark:group-focus-within/setting-row:text-white w-full bg-transparent outline-hidden"
			class:opacity-50={!(config?.enable ?? true)}
			on:click={() => (showConfigModal = true)}
		>
			<span class="truncate">{url || $i18n.t('Enter URL (e.g. http://localhost:11434)')}</span>
			<span
				class="shrink-0 rounded-full bg-base-100 px-1.5 py-0.5 text-[0.625rem] leading-none text-base-500 dark:bg-base-0/6 dark:text-base-400"
				>Ollama</span
			>
		</button>
	</Tooltip>

	<div class="flex gap-1 items-center">
		<Tooltip content={$i18n.t('Manage')} className="self-start">
			<button
				aria-label={$i18n.t('Manage')}
				class="self-center p-1 bg-transparent hover:bg-base-100 dark:hover:bg-base-850 rounded-lg transition"
				on:click={() => {
					showManageModal = true;
				}}
				type="button"
			>
				<Download />
			</button>
		</Tooltip>

		<Tooltip content={$i18n.t('Configure')} className="self-start">
			<button
				aria-label={$i18n.t('Configure')}
				class="self-center p-1 bg-transparent hover:bg-base-100 dark:hover:bg-base-850 rounded-lg transition"
				on:click={() => {
					showConfigModal = true;
				}}
				type="button"
			>
				<Cog6 />
			</button>
		</Tooltip>

		<Tooltip content={(config?.enable ?? true) ? $i18n.t('Enabled') : $i18n.t('Disabled')}>
			<Switch bind:state={enabled} ariaLabel={$i18n.t('Enabled')} disabled={saving} on:change={toggleConnection} />
		</Tooltip>
	</div>
</div>
