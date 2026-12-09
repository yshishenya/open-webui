<script lang="ts">
	import type { Writable } from 'svelte/store';
	import type { i18n as i18nType } from 'i18next';
	import { getContext } from 'svelte';
	import { toast } from 'svelte-sonner';
	const i18n = getContext<Writable<i18nType>>('i18n');

	import Modal from '$lib/components/common/Modal.svelte';
	import AccessControl from '$lib/components/workspace/common/AccessControl.svelte';
	import XMark from '../icons/XMark.svelte';
	import { updateFolderAccessById } from '$lib/apis/folders';
	import { checkMachineAccess } from '$lib/apis/machines';
	import { machines, user } from '$lib/stores';
	import { machineIdOf } from '$lib/utils/machines';
	import {
		loadFolderDetails,
		updateFolderDetails,
		markFolderChatsDirty
	} from '$lib/stores/folderStates';

	import type { FolderAccessGrant as AccessGrant } from '$lib/apis/folders';
	import type { SelectedFolder } from '$lib/utils/airis/frontend-contracts';

	export let show = false;
	export let folder: Partial<
		Pick<SelectedFolder, 'id' | 'name' | 'parent_id' | 'data' | 'access_grants'>
	> & { machine_id?: string | null } | null = null;

	let accessGrants: AccessGrant[] = [];
	let loading = false;
	let shareMode: 'continue' | null = null;

	// Sharing a folder does not share the machine its directory is on.
	$: machineId = machineIdOf(folder?.data) ?? folder?.machine_id;
	$: machineName = ($machines ?? []).find(({ id }) => id === machineId)?.name || $i18n.t('Machine');
	let withoutMachine = 0;
	let accessCheck = 0;
	const checkAccess = async (id: string | null | undefined, grants: AccessGrant[]) => {
		const check = ++accessCheck;
		const principals = grants.map(({ principal_type, principal_id }) => ({
			principal_type,
			principal_id
		}));
		const missing =
			id && principals.length
				? await checkMachineAccess(localStorage.token, id, principals).catch(() => [])
				: [];
		if (check === accessCheck) withoutMachine = missing.length;
	};
	$: if (show) checkAccess(machineId, accessGrants);

	// Fetch fresh folder data (with access_grants) when modal opens
	$: if (show && folder?.id) {
		loadAccessGrants();
	}

	const loadAccessGrants = async (): Promise<void> => {
		if (!folder?.id) return;
		loading = true;
		try {
			const freshFolder = await loadFolderDetails(localStorage.token, folder.id, true);
			if (freshFolder) {
				accessGrants = freshFolder.access_grants ?? [];
				shareMode = freshFolder.data?.share_mode === 'continue' ? 'continue' : null;
			}
		} catch (e) {
			toast.error(`${e}`);
			accessGrants = (folder?.access_grants as AccessGrant[] | undefined) ?? [];
			shareMode = folder?.data?.share_mode === 'continue' ? 'continue' : null;
		} finally {
			loading = false;
		}
	};

	const handleAccessChange = async (): Promise<void> => {
		if (!folder?.id || loading) return;
		loading = true;
		try {
			const res = await updateFolderAccessById(
				localStorage.token,
				folder.id,
				accessGrants,
				shareMode
			);
			if (res) {
				updateFolderDetails(folder.id, res);
				markFolderChatsDirty(folder.id);
				await loadFolderDetails(localStorage.token, folder.id, true);
				accessGrants = res.access_grants ?? accessGrants;
				toast.success($i18n.t('Saved'));
			}
		} catch (e) {
			toast.error(`${e}`);
			await loadAccessGrants();
		} finally {
			loading = false;
		}
	};
</script>

<Modal ariaLabel={`${$i18n.t('Access')}: ${folder?.name ?? ''}`} size="sm" bind:show>
	<div>
		<div class=" flex justify-between dark:text-base-100 px-5 pt-3 pb-1">
			<div class=" text-sm self-center">
				{$i18n.t('Access')}: {folder?.name ?? ''}
			</div>
			<button
				aria-label={$i18n.t('Close')}
				class="self-center rounded-lg py-1 text-base-500 transition hover:text-base-700 dark:text-base-400 dark:hover:text-base-200 px-0"
				on:click={() => {
					show = false;
				}}
			>
				<XMark className={'size-4'} />
			</button>
		</div>

		<div class="w-full px-5 pb-4 dark:text-base-0" inert={loading} aria-busy={loading}>
			<AccessControl
				bind:accessGrants
				labels={{
					private: $i18n.t('Restricted'),
					empty: folder?.parent_id ? $i18n.t('No direct access grants.') : undefined
				}}
				onChange={handleAccessChange}
				accessRoles={['read', 'write']}
				defaultPermission="write"
				share={$user?.role === 'admin' || $user?.permissions?.sharing?.folders}
				sharePublic={false}
				shareUsers={$user?.role === 'admin' || $user?.permissions?.access_grants?.allow_users}
				allowGroups={$user?.role === 'admin' ||
					($user?.permissions?.access_grants?.allow_groups ?? true)}
			>
				{#if folder?.parent_id}
					<p class="text-xs text-base-500 dark:text-base-400">
						{$i18n.t('Access granted to parent folders also applies here.')}
					</p>
				{/if}
				<label class="flex w-full items-center justify-between mt-3 mb-1 text-xs">
					<span>{$i18n.t('Sharing mode')}</span>
					<select
						class="bg-transparent text-xs outline-none pe-5"
						bind:value={shareMode}
						disabled={loading}
						on:change={handleAccessChange}
					>
						<option value={null}>{$i18n.t('Clone only')}</option>
						<option value="continue">{$i18n.t('Allow replies')}</option>
					</select>
				</label>
			</AccessControl>
			{#if withoutMachine}
				<p class="mt-2 text-xs text-base-500 dark:text-base-400">
					{$i18n.t(
						"Some people you've shared with can't use {{MACHINE}}. They'll see this folder's chats, not its files.",
						{ MACHINE: machineName }
					)}
				</p>
			{/if}
		</div>
	</div>
</Modal>
