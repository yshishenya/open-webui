<script lang="ts">
	import type { GroupDetails, GroupForm } from '$lib/utils/airis/group-types';
	import type { PermissionSettingsInput } from '$lib/utils/airis/permission-types';
	import { performGroupMutation } from '$lib/utils/airis/group-mutation';
	import { toast } from 'svelte-sonner';
	import { onMount, getContext } from 'svelte';
	import { page } from '$app/stores';

	const i18n = getContext('i18n');

	import { deleteGroupById, updateGroupById } from '$lib/apis/groups';

	export let onDeleted: () => void | Promise<void> = () => setGroups();
	export let open = false;
	export let groups: import('../Groups.svelte').GroupListItem[] = [];
	export let draggable = false;
	export let onDragStart: (event: DragEvent) => void = () => {};
	export let onDragEnd = () => {};
	import EditGroupModal from './EditGroupModal.svelte';

	export let group: import('../Groups.svelte').GroupListItem;
	export let defaultPermissions: PermissionSettingsInput = {};
	export let setGroups: () => void | Promise<void> = () => {};
	export let updateGroup: (group: GroupDetails) => void = () => {};

	let showEdit = false;

	const updateHandler = async (payload: GroupForm): Promise<boolean> =>
		performGroupMutation(
			() => updateGroupById(localStorage.token, group.id, payload),
			() => toast.success($i18n.t('Group updated successfully')),
			setGroups,
			(error) => toast.error(`${error}`),
			$i18n.t('Something went wrong :/')
		);

	const deleteHandler = async (): Promise<boolean> =>
		performGroupMutation(
			() => deleteGroupById(localStorage.token, group.id),
			() => toast.success($i18n.t('Group deleted successfully')),
			onDeleted,
			(error) => toast.error(`${error}`),
			$i18n.t('Something went wrong :/')
		);

	// The table row opens the editor too.
	export const edit = () => (showEdit = true);

	onMount(() => {
		const groupId = $page.url.searchParams.get('id');
		if (open || (groupId && groupId === group.id)) {
			showEdit = true;
		}
	});
</script>

<EditGroupModal
	bind:show={showEdit}
	edit
	{group}
	{groups}
	{defaultPermissions}
	tabs={['general', 'permissions', 'users', 'preview']}
	onSubmit={updateHandler}
	onDelete={deleteHandler}
	onMemberChange={updateGroup}
/>

<!-- The name cell of the Groups table; the row's other cells show members and permissions. -->
<button
	type="button"
	data-focus-row={group.id}
	class="group flex min-w-0 cursor-pointer items-center gap-2 px-1.5 text-start"
	{draggable}
	on:dragstart={onDragStart}
	on:dragend={onDragEnd}
	title={group.path}
	on:click|stopPropagation={edit}
>
	<span class="line-clamp-1 text-base-900 group-hover:underline dark:text-base-0">{group.name}</span
					>
						{#if group?.description}
		<span class="hidden min-w-0 truncate sm:block">{group.description}</span>
						{/if}
</button>
