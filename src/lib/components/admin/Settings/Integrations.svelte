<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { onDestroy, onMount, getContext, tick } from 'svelte';
	import { getBackendConfig, getModels as _getModels } from '$lib/apis';
	import { catalogLogoImage } from '$lib/utils';
	import type { Writable } from 'svelte/store';
	import type { i18n as i18nType } from 'i18next';

	const i18n = getContext<Writable<i18nType>>('i18n');

	import { config, terminalServers, models, settings, user, machines, socket, tools } from '$lib/stores';
	import { getTools } from '$lib/apis/tools';
	import { getMachines, templatesApi } from '$lib/apis/machines';
	import { WEBUI_API_BASE_URL } from '$lib/constants';

	import Switch from '$lib/components/common/Switch.svelte';
	import Spinner from '$lib/components/common/Spinner.svelte';
	import Tooltip from '$lib/components/common/Tooltip.svelte';
	import Plus from '$lib/components/icons/Plus.svelte';
	import Dropdown from '$lib/components/common/Dropdown.svelte';
	import DropdownMenu from '$lib/components/common/DropdownMenu.svelte';
	import Cog6 from '$lib/components/icons/Cog6.svelte';
	import Cloud from '$lib/components/icons/Cloud.svelte';
	import Connection from '$lib/components/chat/Settings/Tools/Connection.svelte';
	import SensitiveInput from '$lib/components/common/SensitiveInput.svelte';

	import AddToolServerModal from '$lib/components/AddToolServerModal.svelte';
	import CatalogModal from '$lib/components/common/CatalogModal.svelte';
	import GlobeAlt from '$lib/components/icons/GlobeAlt.svelte';
	import Server from '$lib/components/icons/Server.svelte';
	import CodeBracket from '$lib/components/icons/CodeBracket.svelte';
	import AddMachineModal from '$lib/components/AddMachineModal.svelte';
	import UserMachinesModal from '$lib/components/chat/UserMachinesModal.svelte';
	import ExternalKnowledge from './ExternalKnowledge.svelte';
	import Apps from './Apps.svelte';
	import AdminSettingSection from './AdminSettingSection.svelte';
	import AdminSettingRow from './AdminSettingRow.svelte';

	import {
		getToolServerConnections,
		setToolServerConnections,
		getMachineConnections,
		setMachineConnections,
		getConnectionsConfig,
		setConnectionsConfig,
		getConnectorsCatalog,
		getConnectorAuth
	} from '$lib/apis/configs';


	/** Opened from the chat's machine menu: start Add Machine on this type ('local' or 'url'). */
	export let addMachine = '';

	import type {
		TerminalServerConnection as MachineConnection,
		ToolServerConnection
	} from '$lib/utils/airis/frontend-contracts';

	let servers: ToolServerConnection[] | null = null;
	let showConnectionModal = false;
	let addOpenAPIConnection = false;
	let showConnectorCatalogModal = false;
	// A connector picked in Search connectors, opened in Add Connection with its URL, name and auth type filled in.
	let catalogConnector: any = null;

	// GitHub-style servers declare the Authorization header they want; for the rest, ask the server itself.
	const selectConnector = async (connector: any) => {
		const wantsKey = (connector.headers ?? []).some(
			(header: string) => header.toLowerCase() === 'authorization'
		);
		const detected = wantsKey
			? null
			: await getConnectorAuth(localStorage.token, connector.url).catch(() => null);
		catalogConnector = {
			type: connector.type,
			url: connector.url,
			auth_type: detected?.auth_type ?? 'bearer',
			key: '',
			info: {
				id: connector.id,
				name: connector.name,
				description: connector.description,
				...(connector.logo_url
					? { profile_image_url: await catalogLogoImage(connector.logo_url) }
					: {})
			},
			config: { enable: true }
		};
		addOpenAPIConnection = false;
		showConnectionModal = true;
	};

	// Machine admin connections
	let machineConnections: MachineConnection[] | null = null;
	let showAddMachineModal = false;
	let editingMachine: MachineConnection | null = null;
	let savingMachines = false;
	let addMachineTarget: 'url' | 'local' = 'url';
	$: if (!showAddMachineModal) addMachineTarget = 'url';

	// Terminals connections and their machines: the same dialog the machine menu opens.
	let writable: { id: string; name: string }[] = [];
	$: if ($machines)
		templatesApi('/connections')
			.then((rows) => (writable = rows))
			.catch(() => (writable = []));
	let showMachine = false;
	let machineId: string | null = null;
	let machineConnection: { id: string; name: string } | null = null;
	const openMachine = (connection: { id: string; name: string }, id: string | null = null) => {
		machineConnection = connection;
		machineId = id;
		showMachine = true;
	};
	const machinesOf = (items: any[] | null, connectionId: string) =>
		(items ?? []).filter(
			(m) => m.template_id && m.id.slice(0, m.id.lastIndexOf(':')) === `template:${connectionId}`
		);

	// Every section loads in parallel behind one spinner.
	let connectionsLoaded = false;
	let knowledgeLoaded = false;
	let appsLoaded = false;

	$: loaded =
		connectionsLoaded && knowledgeLoaded && (appsLoaded || !$config?.features?.enable_apps);

	let connectionsConfig: Awaited<ReturnType<typeof getConnectionsConfig>> | null = null;
	const updateDirectIntegrations = async (): Promise<void> => {
		if (destroyed || !connectionsConfig || saving) return;
		const res = await setConnectionsConfig(localStorage.token, connectionsConfig).catch((error) => {
			toast.error(`${error}`);
		});

		if (res) {
			toast.success($i18n.t('Connections settings updated'));
			const nextConfig = await getBackendConfig();
			if (!destroyed) config.set(nextConfig);
		}
	};

	let saving = false;
	let loadError = false;
	let destroyed = false;
	const loadAbort = new AbortController();
	onDestroy(() => {
		destroyed = true;
		loadAbort.abort();
	});
	const loadConnections = async (): Promise<void> => {
		loadError = false;
		try {
			const loadedConnections = await getConnectionsConfig(localStorage.token);
			const res = await getToolServerConnections(localStorage.token, loadAbort.signal);
			if (!destroyed) connectionsConfig = loadedConnections;
			if (!destroyed) servers = structuredClone(res.TOOL_SERVER_CONNECTIONS);
		} catch {
			if (!destroyed) {
				loadError = true;
				toast.error($i18n.t('Connection failed'));
			}
		}
	};
	const saveConnections = async (next: ToolServerConnection[]): Promise<boolean> => {
		if (saving || destroyed || servers === null) return false;
		saving = true;
		try {
			const res = await setToolServerConnections(localStorage.token, {
				TOOL_SERVER_CONNECTIONS: structuredClone(next)
			});
			if (!res || !Array.isArray(res.TOOL_SERVER_CONNECTIONS))
				throw new Error('Failed to save connections');
			if (!destroyed) {
				servers = res.TOOL_SERVER_CONNECTIONS;
				toast.success($i18n.t('Connections saved successfully'));
			}
			return true;
		} catch {
			if (!destroyed) toast.error($i18n.t('Failed to save connections'));
			return false;
		} finally {
			saving = false;
		}
	};
	const updateHandler = (): Promise<boolean> => saveConnections(servers ?? []);
	const addConnectionHandler = (server: ToolServerConnection): Promise<boolean> =>
		saveConnections([...(servers ?? []), server]);
	const editConnectionHandler = (idx: number, server: ToolServerConnection): Promise<boolean> =>
		saveConnections((servers ?? []).map((c, i) => (i === idx ? server : c)));
	const deleteConnectionHandler = (idx: number): Promise<boolean> =>
		saveConnections((servers ?? []).filter((_, i) => i !== idx));

	const refreshMachineStores = async (): Promise<void> => {
		const token = localStorage.token;
		const system = await getMachines(token);
		if (destroyed || token !== localStorage.token) return;
		const entries = system.map((machine) => ({
			...machine,
			url: `${WEBUI_API_BASE_URL}/machines/${encodeURIComponent(machine.id)}`,
			key: token
		}));
		machines.set(entries);
		terminalServers.update((current) => [...(current ?? []).filter((t) => !t.id), ...entries]);
	};

	const saveMachines = async (next: MachineConnection[]): Promise<void> => {
		if (destroyed || savingMachines || machineConnections === null) {
			throw new Error($i18n.t('Failed to save machines'));
		}
		savingMachines = true;
		try {
			const res = await setMachineConnections(localStorage.token, { MACHINE_CONNECTIONS: next });
			if (destroyed) return;
			machineConnections = res.MACHINE_CONNECTIONS;
			toast.success($i18n.t('Machines saved'));
			await Promise.all([
				refreshMachineStores(),
				getBackendConfig(localStorage.token).then((value) => {
					if (!destroyed) config.set(value);
				})
			]).catch(() => toast.error($i18n.t('Connection failed')));
		} finally {
			savingMachines = false;
		}
	};

	const sameMachine = (a: MachineConnection, b: MachineConnection): boolean =>
		a === b || Boolean(a.id && a.id === b.id);

	const submitMachine = async (server: MachineConnection): Promise<void> => {
		const selected = editingMachine;
		const entries = machineConnections;
		if (!entries) throw new Error($i18n.t('Failed to load machines'));
		// SSH and local installs already exist on the backend. Keep their assigned URL and key.
		if (!selected && (server.ssh || server.local)) {
			const { MACHINE_CONNECTIONS } = await getMachineConnections(localStorage.token, loadAbort.signal);
			const installed = MACHINE_CONNECTIONS.find((entry) => entry.id === server.id);
			if (!installed) throw new Error($i18n.t('Failed to load machines'));
			const updated = {
				...installed,
				...server,
				name: server.name || installed.name,
				url: installed.url,
				key: installed.key,
				ssh: installed.ssh,
				local: installed.local
			};
			await saveMachines(MACHINE_CONNECTIONS.map((entry) => entry === installed ? updated : entry));
		} else if (selected) {
			const current = entries.find((entry) => sameMachine(entry, selected));
			if (!current) throw new Error($i18n.t('Failed to load machines'));
			await saveMachines(entries.map((entry) => entry === current ? server : entry));
		} else {
			await saveMachines([...entries, server]);
		}
	};

	const deleteMachine = async (): Promise<void> => {
		const selected = editingMachine;
		if (!selected || !machineConnections) return;
		if (selected.ssh || selected.local) {
			// AddMachineModal already removed the managed machine through its dedicated endpoint.
			machineConnections = machineConnections.filter((entry) => !sameMachine(entry, selected));
			await refreshMachineStores();
		} else {
			await saveMachines(machineConnections.filter((entry) => !sameMachine(entry, selected)));
		}
	};

	const toggleMachine = async (machine: MachineConnection): Promise<void> => {
		if (!machineConnections) return;
		try {
			await saveMachines(machineConnections.map((entry) =>
				sameMachine(entry, machine) ? { ...entry, enabled: entry.enabled === false } : entry
			));
		} catch (error) {
			toast.error(String(error));
			machineConnections = [...machineConnections];
		}
	};

	onMount(async () => {
		$socket?.on('events', machinesChanged);

		const [machineRes] = await Promise.all([
			getMachineConnections(localStorage.token, loadAbort.signal).catch(() => null),
			loadConnections()
		]);
		if (destroyed) return;
		if (machineRes) {
			machineConnections = machineRes.MACHINE_CONNECTIONS;
		} else {
			toast.error($i18n.t('Failed to load machines'));
		}
		connectionsLoaded = true;
		if (machineConnections && (addMachine === 'local' || addMachine === 'url')) {
			addMachineTarget = addMachine;
			showAddMachineModal = true;
		}
	});

	// An SSH install or upgrade finished (here or in another tab): show the machine's new state.
	const machinesChanged = async (event: { data?: { type?: string } }) => {
		if (event?.data?.type !== 'machines:changed') return;
		const previous = machineConnections;
		const res = await getMachineConnections(localStorage.token, loadAbort.signal).catch(() => null);
		if (!destroyed && previous === machineConnections && res?.MACHINE_CONNECTIONS) {
			machineConnections = res.MACHINE_CONNECTIONS;
		}
	};

	onDestroy(() => $socket?.off('events', machinesChanged));
</script>

<AddToolServerModal
	openapi={addOpenAPIConnection}
	connection={catalogConnector}
	bind:show={showConnectionModal}
	onSubmit={addConnectionHandler}
/>

<CatalogModal
	bind:show={showConnectorCatalogModal}
	title={$i18n.t('settings.admin.integrations.searchConnectors.label')}
	emptyText={$i18n.t('No connectors found')}
	load={async () => (await getConnectorsCatalog(localStorage.token)).connectors}
	subtitle={(connector) => connector.description}
	tooltip={(connector) => connector.url}
	onSelect={selectConnector}
/>

<AddMachineModal
	bind:show={showAddMachineModal}
	edit={editingMachine !== null}
	connection={editingMachine}
	allowLocal={!(machineConnections ?? []).some((c) => c.local)}
	initialTarget={addMachineTarget}
	onSubmit={submitMachine}
	onDelete={deleteMachine}
/>

{#if showMachine && machineConnection}
	<UserMachinesModal bind:show={showMachine} {machineId} connections={[machineConnection]} />
{/if}

<form
	class="flex h-full flex-col justify-between text-sm"
	on:submit|preventDefault={() => {
		updateHandler();
	}}
>
	<div class="flex-1 min-h-0 overflow-y-auto scrollbar-hover pe-1.5">
		{#if !loaded}
			<div class="flex h-full justify-center">
				<div class="my-auto">
					<Spinner className="size-5" />
				</div>
			</div>
		{/if}

		<!-- Mounted while hidden so the sections inside can load. -->
		<div class={loaded ? '' : 'hidden'}>
			<fieldset
				disabled={!$config?.features?.enable_tool_servers}
				class="min-w-0 disabled:opacity-50"
			>
				<AdminSettingSection
					title={$i18n.t('settings.admin.integrations.sections.tools.title')}
					first
				>
					<div>
						<div class="mb-2 flex items-center justify-between">
							<Tooltip
								content={$i18n.t('Connect MCP or OpenAPI servers that give models tools.')}
								placement="top-start"
								className="w-fit"
							>
								<div
									class="text-xs text-base-800 dark:text-base-200 underline decoration-dotted decoration-base-400/70 underline-offset-4 dark:decoration-base-500 cursor-help"
								>
									{$i18n.t('settings.admin.integrations.connectors.label')}
								</div>
							</Tooltip>

							<Dropdown closeOnSelect align="end">
								<button
									aria-label={$i18n.t('settings.admin.integrations.addConnection.label')}
									title={$i18n.t('settings.admin.integrations.addConnection.label')}
									disabled={servers === null}
									class="flex size-6 items-center justify-center rounded-lg text-base-400 transition-colors hover:bg-base-1000/5 hover:text-base-900 aria-expanded:bg-base-1000/5 aria-expanded:text-base-900 disabled:opacity-50 disabled:pointer-events-none dark:text-base-600 dark:hover:bg-base-0/5 dark:hover:text-base-0 dark:aria-expanded:bg-base-0/5 dark:aria-expanded:text-base-0"
									type="button"
								>
									<Plus />
								</button>

								<div slot="content">
									<DropdownMenu className="min-w-[10.625rem] shadow-sm">
										{#if !$config?.features?.offline_mode}
											<button
												class="flex h-[1.6875rem] w-full cursor-pointer select-none items-center gap-2 rounded-xl bg-transparent px-2 text-[0.8125rem] hover:text-base-900 dark:hover:text-base-100"
												type="button"
												on:click={() => (showConnectorCatalogModal = true)}
											>
												<GlobeAlt className="size-3.5 shrink-0" />
												{$i18n.t('settings.admin.integrations.searchConnectors.label')}
											</button>
											<hr class="mx-1 my-0.5 border-base-50/30 dark:border-base-800/30" />
										{/if}
										<button
											class="flex h-[1.6875rem] w-full cursor-pointer select-none items-center gap-2 rounded-xl bg-transparent px-2 text-[0.8125rem] hover:text-base-900 dark:hover:text-base-100"
											type="button"
											on:click={() => {
												catalogConnector = null;
												addOpenAPIConnection = false;
												showConnectionModal = true;
											}}
										>
											<Server className="size-3.5 shrink-0" />
											{$i18n.t('settings.admin.integrations.mcp.label')}
										</button>
										<button
											class="flex h-[1.6875rem] w-full cursor-pointer select-none items-center gap-2 rounded-xl bg-transparent px-2 text-[0.8125rem] hover:text-base-900 dark:hover:text-base-100"
											type="button"
											on:click={() => {
												catalogConnector = null;
												addOpenAPIConnection = true;
												showConnectionModal = true;
											}}
										>
											<CodeBracket className="size-3.5 shrink-0" />
											{$i18n.t('settings.admin.integrations.openApi.label')}
										</button>
									</DropdownMenu>
								</div>
							</Dropdown>
						</div>

						<div class="flex flex-col gap-1">
							{#each servers ?? [] as server, idx}
								<Connection
									bind:connection={server}
									onSubmit={(next) => editConnectionHandler(idx, next)}
									onDelete={() => {
										deleteConnectionHandler(idx);
									}}
								/>
							{/each}
						</div>

						{#if (servers ?? []).length === 0}
							<div class="text-[0.6875rem] text-base-500 dark:text-base-400">
								{servers === null
									? $i18n.t('Failed to load connections')
									: $i18n.t('No connectors configured.')}
							</div>
						{/if}
					</div>
				</AdminSettingSection>

				<AdminSettingSection title={$i18n.t('settings.admin.integrations.sections.machines.title')}>
					<div>
						<div class="mb-2 flex items-center justify-between">
							<div class="flex items-center gap-1.5 text-xs text-base-800 dark:text-base-200">
								<Tooltip
									content={$i18n.t(
										'Machines run Open Terminal. Admins and users granted access can browse files and use terminal tools on them.'
									)}
									placement="top-start"
									className="w-fit"
								>
									<div
										class="underline decoration-dotted decoration-base-400/70 underline-offset-4 dark:decoration-base-500 cursor-help"
									>
										{$i18n.t('settings.admin.integrations.openTerminal.label')}
									</div>
								</Tooltip>
								<Tooltip content={$i18n.t('Learn more about Open Terminal')}>
									<a
										class="text-base-400 transition-colors hover:text-base-700 dark:text-base-600 dark:hover:text-base-300"
										href="https://github.com/open-webui/open-terminal"
										target="_blank"
										rel="noopener noreferrer"
										aria-label={$i18n.t('Learn more about Open Terminal')}>↗</a
									>
								</Tooltip>
							</div>

							<Tooltip content={$i18n.t('Add Machine')}>
								<button
									aria-label={$i18n.t('Add Machine')}
									disabled={savingMachines || machineConnections === null}
									class="flex size-6 items-center justify-center rounded-lg text-base-400 transition-colors hover:bg-base-1000/5 hover:text-base-900 disabled:opacity-50 disabled:pointer-events-none dark:text-base-600 dark:hover:bg-base-0/5 dark:hover:text-base-0"
									on:click={() => {
										editingMachine = null;
										showAddMachineModal = true;
									}}
									type="button"
								>
									<Plus />
								</button>
							</Tooltip>
						</div>

						<div class="flex flex-col gap-1.5">
							{#each machineConnections ?? [] as connection, idx}
								{@const server = writable.find((c) => c.id === connection.id)}
								<div class="group/setting-row flex w-full gap-2 items-center">
									<Tooltip className="w-full relative" content={''} placement="top-start">
										<div class="flex w-full">
											<div
												class="flex-1 relative flex gap-1.5 items-center {connection?.enabled ===
												false
													? 'opacity-50'
													: ''}"
											>
												<Tooltip
													content={$i18n.t('settings.admin.integrations.openTerminal.label')}
												>
													<Cloud className="size-4" strokeWidth="1.5" />
												</Tooltip>

												<button
													type="button"
													on:click={() => {
														editingMachine = connection;
														showAddMachineModal = true;
													}}
													class="outline-hidden w-full min-w-0 truncate text-start cursor-pointer bg-transparent text-xs text-base-800 dark:text-base-200 transition-colors duration-150 group-hover/setting-row:text-base-900 group-focus-within/setting-row:text-base-900 dark:group-hover/setting-row:text-white dark:group-focus-within/setting-row:text-white"
												>
													{connection.name ||
														(connection.local ? $i18n.t('Local') : connection.url) ||
														$i18n.t('New Machine')}
												</button>
											</div>
										</div>
									</Tooltip>

									<div class="flex gap-1 items-center">
										{#if server}
											<Tooltip content={$i18n.t('New machine')}>
												<button
													aria-label={`${$i18n.t('New machine')}: ${server.name}`}
													class="flex size-6 items-center justify-center rounded-lg text-base-400 transition-colors hover:bg-base-1000/5 hover:text-base-900 dark:text-base-600 dark:hover:bg-base-0/5 dark:hover:text-base-0"
													on:click={() => openMachine(server)}
													type="button"
												>
													<Plus />
												</button>
											</Tooltip>
										{/if}

										<Tooltip content={$i18n.t('Configure')}>
											<button
												aria-label={$i18n.t('Configure')}
												class="self-center p-1 bg-transparent hover:bg-base-1000/5 dark:hover:bg-base-0/5 rounded-lg transition"
												on:click={() => {
													editingMachine = connection;
													showAddMachineModal = true;
												}}
												type="button"
											>
												<Cog6 />
											</button>
										</Tooltip>

										<Tooltip
											content={connection?.enabled !== false
												? $i18n.t('Enabled')
												: $i18n.t('Disabled')}
										>
											<Switch
												id={`terminal-${idx}-control`}
												state={connection?.enabled !== false}
												ariaLabel={`${$i18n.t('Enabled')}: ${connection.name || (connection.local ? $i18n.t('Local') : connection.url) || $i18n.t('New Machine')}`}
												disabled={savingMachines}
												on:change={() => toggleMachine(connection)}
											/>
										</Tooltip>
									</div>
								</div>
								{#if server}
									{#each machinesOf($machines, server.id) as machine (machine.id)}
										<!-- The name lines up with the connection's name, the gear with its gear. -->
										<div
											class="group/setting-row flex w-full gap-2 items-center ps-[1.375rem] pe-[2.125rem]"
										>
											<button
												type="button"
												on:click={() => openMachine(server, machine.id)}
												class="flex-1 outline-hidden min-w-0 truncate text-start cursor-pointer bg-transparent text-xs text-base-800 dark:text-base-200 transition-colors duration-150 group-hover/setting-row:text-base-900 group-focus-within/setting-row:text-base-900 dark:group-hover/setting-row:text-white dark:group-focus-within/setting-row:text-white"
											>
												{machine.name}
											</button>

											<Tooltip content={$i18n.t('Configure')}>
												<button
													aria-label={`${$i18n.t('Configure')}: ${machine.name}`}
													class="self-center p-1 bg-transparent hover:bg-base-1000/5 dark:hover:bg-base-0/5 rounded-lg transition"
													on:click={() => openMachine(server, machine.id)}
													type="button"
												>
													<Cog6 />
												</button>
											</Tooltip>
										</div>
									{/each}
								{/if}
							{/each}
						</div>

						{#if (machineConnections ?? []).length === 0}
							<div class="text-[0.6875rem] text-base-500 dark:text-base-400">
								{machineConnections === null
									? $i18n.t('Failed to load machines')
									: $i18n.t('No machines configured.')}
							</div>
						{/if}
					</div>
				</AdminSettingSection>
				</fieldset>

			<AdminSettingSection title={$i18n.t('settings.admin.integrations.sections.knowledge.title')}>
				<ExternalKnowledge bind:loaded={knowledgeLoaded} />
			</AdminSettingSection>

			{#if connectionsConfig}
			<AdminSettingSection
				title={$i18n.t('settings.admin.connections.sections.userConnections.title')}
			>
				<AdminSettingRow
					label={$i18n.t('settings.admin.connections.directIntegrations.label')}
					description={$i18n.t('settings.admin.connections.directIntegrations.description')}
					let:labelId
				>
					<Switch
						disabled={!$config?.features?.enable_tool_servers}
						bind:state={connectionsConfig.ENABLE_DIRECT_INTEGRATIONS}
						on:change={updateDirectIntegrations}
						ariaLabelledbyId={labelId}
					/>
				</AdminSettingRow>
			</AdminSettingSection>
			{:else if loadError}
				<button type="button" on:click={loadConnections}>{$i18n.t('Retry')}</button>
			{/if}
			{#if $config?.features?.enable_apps}
				<Apps bind:loaded={appsLoaded} />
			{/if}
		</div>
	</div>

	<div class="flex justify-end pt-3 text-sm font-normal">
		<button
			class="flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-base-900 px-2.5 text-xs font-normal text-base-0 transition hover:bg-base-1000 disabled:opacity-60 dark:bg-base-100 dark:text-base-900 dark:hover:bg-base-0"
			type="submit"
			disabled={saving || !loaded || servers === null}
		>
			{$i18n.t('Save')}
		</button>
	</div>
</form>
