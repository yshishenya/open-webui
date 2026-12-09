import { WEBUI_API_BASE_URL } from '$lib/constants';
import type {
	FolderListItem,
	SelectedFolder,
	ChatListItem
} from '$lib/utils/airis/frontend-contracts';

const rethrowFolderError = (error: unknown): never => {
	if (error !== null && typeof error === 'object' && 'detail' in error) {
		throw error.detail ?? error;
	}
	throw error;
};

// The folder cache uses the HTTP status to invalidate inaccessible resources.
const readFolderResponse = async (res: Response) => {
	if (res.ok) return res.json();
	const body = await res.json().catch((error: Error) => {
		throw Object.assign(error, { status: res.status });
	});
	throw Object.assign(new Error(body?.detail ?? body?.message ?? res.statusText), {
		status: res.status
	});
};

export type FolderAccessGrant = {
	id?: string;
	principal_type: 'user' | 'group';
	principal_id: string;
	permission: 'read' | 'write';
};

type FolderResponse = SelectedFolder & {
	access_grants?: FolderAccessGrant[];
};

type FolderReadResponse = {
	folder_id: string;
	folder_ids: string[];
	updated_count: number;
	folder_unread_counts: Record<string, number>;
};

type SharedFolderChatsResponse = {
	chats: Array<ChatListItem & { user_id: string; owner_name: string; readonly: boolean }>;
	folder_permission: 'read' | 'write';
	total?: number;
	has_more?: boolean;
};

export type FolderForm = {
	name?: string;
	data?: Record<string, unknown>;
	meta?: Record<string, unknown>;
	parent_id?: string | null;
};

export const createNewFolder = async (
	token: string,
	folderForm: FolderForm
): Promise<FolderResponse> => {
	const res = await fetch(`${WEBUI_API_BASE_URL}/folders/`, {
		method: 'POST',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		},
		body: JSON.stringify(folderForm)
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch(rethrowFolderError);

	return res;
};

export type ActiveFolder = {
	id: string;
	name: string;
	machine_id?: string | null;
	directory?: string | null;
	waiting: boolean;
	running: boolean;
	terminals: number;
	ports: number[];
	tabs: string[];
	updated_at: number;
};

export const getActiveFolders = async (token: string = ''): Promise<ActiveFolder[]> => {
	const res = await fetch(`${WEBUI_API_BASE_URL}/folders/active`, {
		headers: {
			Accept: 'application/json',
			authorization: `Bearer ${token}`
		}
	});
	if (!res.ok) throw await res.json();
	return res.json();
};

export const getFolders = async (token: string = ''): Promise<FolderListItem[]> => {
	const res = await fetch(`${WEBUI_API_BASE_URL}/folders/`, {
		method: 'GET',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		}
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.then((json) => {
			return json;
		})
		.catch(rethrowFolderError);

	return res;
};

export const getFolderById = async (token: string, id: string): Promise<FolderResponse> => {
	const res = await fetch(`${WEBUI_API_BASE_URL}/folders/${id}`, {
		method: 'GET',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		}
	})
		.then(readFolderResponse)
		.then((json) => {
			return json;
		})
		.catch(rethrowFolderError);

	return res;
};

export const updateFolderById = async (
	token: string,
	id: string,
	folderForm: FolderForm
): Promise<FolderResponse> => {
	const res = await fetch(`${WEBUI_API_BASE_URL}/folders/${id}/update`, {
		method: 'POST',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		},
		body: JSON.stringify(folderForm)
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.then((json) => {
			return json;
		})
		.catch(rethrowFolderError);

	return res;
};

export const updateFolderIsExpandedById = async (
	token: string,
	id: string,
	isExpanded: boolean
): Promise<FolderResponse> => {
	const res = await fetch(`${WEBUI_API_BASE_URL}/folders/${id}/update/expanded`, {
		method: 'POST',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		},
		body: JSON.stringify({
			is_expanded: isExpanded
		})
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.then((json) => {
			return json;
		})
		.catch(rethrowFolderError);

	return res;
};

export const updateFolderParentIdById = async (
	token: string,
	id: string,
	parentId?: string | null
): Promise<FolderResponse> => {
	const res = await fetch(`${WEBUI_API_BASE_URL}/folders/${id}/update/parent`, {
		method: 'POST',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		},
		body: JSON.stringify({
			parent_id: parentId
		})
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.then((json) => {
			return json;
		})
		.catch(rethrowFolderError);

	return res;
};

export const deleteFolderById = async (
	token: string,
	id: string,
	deleteContents: boolean
): Promise<boolean> => {
	const searchParams = new URLSearchParams();
	searchParams.append('delete_contents', deleteContents ? 'true' : 'false');

	const res = await fetch(`${WEBUI_API_BASE_URL}/folders/${id}?${searchParams.toString()}`, {
		method: 'DELETE',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		}
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.then((json) => {
			return json;
		})
		.catch(rethrowFolderError);

	return res;
};

export const markFolderChatsReadById = async (
	token: string,
	id: string
): Promise<FolderReadResponse> => {
	const res = await fetch(`${WEBUI_API_BASE_URL}/folders/${id}/read`, {
		method: 'POST',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		}
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch(rethrowFolderError);

	return res;
};

export const updateFolderAccessById = async (
	token: string,
	id: string,
	accessGrants: unknown[],
	shareMode?: 'continue' | null
): Promise<FolderResponse> => {
	const res = await fetch(`${WEBUI_API_BASE_URL}/folders/${id}/access/update`, {
		method: 'POST',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		},
		body: JSON.stringify({ access_grants: accessGrants, share_mode: shareMode })
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch(rethrowFolderError);

	return res;
};

export const getSharedFolders = async (token: string): Promise<SelectedFolder[]> => {
	const res = await fetch(`${WEBUI_API_BASE_URL}/folders/shared`, {
		method: 'GET',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		}
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch(rethrowFolderError);

	return res;
};

export type ChatParticipant = {
	id: string;
	name: string | null;
};

export const getSharedFolderChats = async (
	token: string,
	folderId: string,
	params: Omit<import('$lib/stores/folderStates').FolderChatQuery, 'page'> & {
		page?: number | null;
	} = {}
): Promise<SharedFolderChatsResponse> => {
	const searchParams = new URLSearchParams();
	if (params.page !== undefined && params.page !== null) {
		searchParams.append('page', `${params.page}`);
	}
	if (params.sortBy) {
		searchParams.append('sort_by', params.sortBy);
	}
	if (params.sortDir) {
		searchParams.append('sort_dir', params.sortDir);
	}
	if (params.workspace) searchParams.set('workspace', 'true');
	if (params.search?.trim()) searchParams.set('search', params.search.trim());
	for (const tag of params.tagIds ?? []) searchParams.append('tag_ids', tag);
	for (const id of params.userIds ?? []) searchParams.append('user_ids', id);
	for (const status of [params.status ?? []].flat()) searchParams.append('status', status);
	for (const priority of [params.priority ?? []].flat()) searchParams.append('priority', priority);
	if (params.activity) searchParams.set('activity', params.activity);
	if (params.updatedAtGte !== undefined)
		searchParams.set('updated_at_gte', String(params.updatedAtGte));
	const query = searchParams.toString();

	const res = await fetch(
		`${WEBUI_API_BASE_URL}/folders/${folderId}/shared/chats${query ? `?${query}` : ''}`,
		{
			method: 'GET',
			headers: {
				Accept: 'application/json',
				'Content-Type': 'application/json',
				authorization: `Bearer ${token}`
			}
		}
	)
		.then(readFolderResponse)
		.catch(rethrowFolderError);

	return res;
};

export const getFolderUsers = async (token: string, id: string, signal?: AbortSignal) => {
	let error = null;

	const res = await fetch(`${WEBUI_API_BASE_URL}/folders/${encodeURIComponent(id)}/users`, {
		signal,
		method: 'GET',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		}
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			if (signal?.aborted) return null;
			error = err.detail;
			console.error(err);
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

export const getFolderNotes = async (
	token: string,
	id: string,
	page: number = 1,
	query: string = ''
) => {
	let error = null;

	const params = new URLSearchParams({ page: String(page), ...(query ? { query } : {}) });
	const res = await fetch(
		`${WEBUI_API_BASE_URL}/folders/${encodeURIComponent(id)}/notes?${params}`,
		{
			method: 'GET',
			headers: {
				Accept: 'application/json',
				'Content-Type': 'application/json',
				authorization: `Bearer ${token}`
			}
		}
	)
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			error = err?.detail ?? err;
			console.error(err);
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

export const getFolderTags = async (token: string, id: string, signal?: AbortSignal) => {
	let error = null;

	const res = await fetch(`${WEBUI_API_BASE_URL}/folders/${encodeURIComponent(id)}/tags`, {
		signal,
		method: 'GET',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		}
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			if (signal?.aborted) return null;
			error = err.detail;
			console.error(err);
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

export const updateFolderChatPriority = async (
	token: string,
	folderId: string,
	chatId: string,
	priority: string | null
) => {
	let error = null;

	const res = await fetch(
		`${WEBUI_API_BASE_URL}/folders/${encodeURIComponent(folderId)}/chats/${encodeURIComponent(chatId)}/priority`,
		{
			method: 'PATCH',
			headers: {
				Accept: 'application/json',
				'Content-Type': 'application/json',
				authorization: `Bearer ${token}`
			},
			body: JSON.stringify({ priority })
		}
	)
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch(rethrowFolderError);

	return res;
};

export const updateFolderChatStatus = async (
	token: string,
	folderId: string,
	chatId: string,
	status: string | null
) => {
	let error = null;

	const res = await fetch(
		`${WEBUI_API_BASE_URL}/folders/${encodeURIComponent(folderId)}/chats/${encodeURIComponent(chatId)}/status`,
		{
			method: 'PATCH',
			headers: {
				Accept: 'application/json',
				'Content-Type': 'application/json',
				authorization: `Bearer ${token}`
			},
			body: JSON.stringify({ status })
		}
	)
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			error = err.detail;
			console.error(err);
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};
