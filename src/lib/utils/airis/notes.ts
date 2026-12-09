import type { NotePage } from '$lib/apis/notes';
import type { Content, JSONContent } from '@tiptap/core';
import type { SessionUser } from '$lib/stores';

const pendingNoteChatKey = (actor: string, noteId: string): string =>
	`airis-pending-note-chat:${JSON.stringify([actor, noteId])}`;

export const readNoteChatOperation = (
	storage: Storage,
	actor: string,
	noteId: string
): string | null => {
	const operation = storage.getItem(pendingNoteChatKey(actor, noteId));
	if (
		operation !== null &&
		!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(operation)
	)
		throw new Error('Invalid saved note chat operation');
	return operation;
};

export const prepareNoteChatOperation = async (
	storage: Storage,
	actor: string,
	noteId: string
): Promise<string> => {
	if (!actor || !noteId || !navigator.locks) throw new Error('Cannot save note chat operation');
	const key = pendingNoteChatKey(actor, noteId);
	return await navigator.locks.request(key, async () => {
		const previous = readNoteChatOperation(storage, actor, noteId);
		if (previous !== null) {
			return previous;
		}
		const operation = crypto.randomUUID();
		storage.setItem(key, operation);
		if (storage.getItem(key) !== operation) throw new Error('Cannot save note chat operation');
		return operation;
	});
};

export const completeNoteChatOperation = (
	storage: Storage,
	actor: string,
	noteId: string,
	operation: string
): void => {
	const key = pendingNoteChatKey(actor, noteId);
	if (storage.getItem(key) === operation) {
		storage.removeItem(key);
		if (storage.getItem(key) !== null) throw new Error('Note operation cleanup failed');
	}
};

export type NoteContent = Record<string, unknown> & {
	md: string;
	html: string;
	json: Content | null;
};
export type NoteVersion = Record<string, unknown> & {
	md?: string | null;
	html?: string | null;
	json?: Content | null;
};
export type NoteFile = Record<string, unknown> & {
	id?: string | null;
	type?: string;
	name?: string;
	url?: string;
	content_type?: string;
	status?: string;
	itemId?: string;
	size?: number;
};
type NoteAccessGrant = Record<string, unknown> & {
	id?: string;
	principal_type: 'user' | 'group' | 'anyone';
	principal_id: string;
	permission: 'read' | 'write';
};
export type NoteRecord = Record<string, unknown> & {
	id: string;
	folder_id?: string | null;
	user_id: string;
	title: string;
	created_at: number;
	updated_at: number;
	write_access?: boolean;
	is_pinned?: boolean | null;
	data: Record<string, unknown> & {
		pages: NotePage[];
		pages_revision: number;
		content: NoteContent;
		files: NoteFile[];
		versions?: NoteVersion[] | null;
	};
	access_grants: NoteAccessGrant[];
};

// Raw model responses and socket updates may omit content/files; detail normalization is separate.
export type NoteData = Record<string, unknown> & {
	pages?: NotePage[];
	pages_revision?: number;
	content?: NoteVersion | null;
	files?: NoteFile[] | null;
	versions?: NoteVersion[] | null;
};
export type NoteModelResponse = {
	id: string;
	folder_id?: string | null;
	user_id: string;
	title: string;
	data: NoteData | null;
	meta: Record<string, unknown> | null;
	is_pinned: boolean | null;
	access_grants: NoteRecord['access_grants'];
	created_at: number;
	updated_at: number;
};
// GET /notes and /notes/pinned filter model fields and truncate content.md.
export type NoteListItem = Pick<
	NoteModelResponse,
	'id' | 'title' | 'data' | 'is_pinned' | 'created_at' | 'updated_at'
> & {
	user?: Pick<SessionUser, 'id' | 'name' | 'email' | 'role' | 'profile_image_url'> | null;
};
// Search retains owner/grants/model fields, but also truncates content.md.
export type NoteSearchItem = NoteModelResponse & Pick<NoteListItem, 'user'>;
export type NoteSearchResponse = { items: NoteSearchItem[]; total: number };
export type NoteEvent = Pick<NoteModelResponse, 'id'> & Partial<Omit<NoteModelResponse, 'id'>> & { page?: NotePage };
export type NoteDownloadType = 'txt' | 'md' | 'pdf';

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const isJsonContent = (value: unknown): value is JSONContent => {
	if (!isRecord(value)) return false;
	if (value.type !== undefined && typeof value.type !== 'string') return false;
	if (value.text !== undefined && typeof value.text !== 'string') return false;
	if (value.attrs !== undefined && !isRecord(value.attrs)) return false;
	if (
		value.content !== undefined &&
		(!Array.isArray(value.content) || !value.content.every(isJsonContent))
	)
		return false;
	if (
		value.marks !== undefined &&
		(!Array.isArray(value.marks) ||
			!value.marks.every(
				(mark: unknown) =>
					isRecord(mark) &&
					typeof mark.type === 'string' &&
					(mark.attrs === undefined || isRecord(mark.attrs))
			))
	)
		return false;
	return true;
};
const isContent = (value: unknown): value is NoteVersion => {
	if (!isRecord(value)) return false;
	for (const key of ['md', 'html']) {
		if (value[key] != null && typeof value[key] !== 'string') return false;
	}
	const json = value.json;
	return (
		json == null ||
		typeof json === 'string' ||
		isJsonContent(json) ||
		(Array.isArray(json) && json.every(isJsonContent))
	);
};
const isNoteFile = (value: unknown): value is NoteFile => {
	if (!isRecord(value)) return false;
	if (value.id != null && typeof value.id !== 'string') return false;
	for (const key of ['type', 'name', 'url', 'content_type', 'status', 'itemId']) {
		if (value[key] !== undefined && typeof value[key] !== 'string') return false;
	}
	return (
		value.size === undefined ||
		(typeof value.size === 'number' && Number.isFinite(value.size) && value.size >= 0)
	);
};

const isNoteAccessGrant = (value: unknown): value is NoteAccessGrant =>
	isRecord(value) &&
	(value.id === undefined || typeof value.id === 'string') &&
	(value.principal_type === 'user' ||
		value.principal_type === 'group' ||
		value.principal_type === 'anyone') &&
	typeof value.principal_id === 'string' &&
	(value.permission === 'read' || value.permission === 'write');

const normalizePageContent = (value: NoteVersion): NotePage['content'] => ({
	...value,
	md: value.md ?? '',
	html: value.html ?? '',
	json: value.json ?? null
});

const normalizePage = (value: unknown): NotePage => {
	if (!isRecord(value) || typeof value.id !== 'string' || typeof value.title !== 'string' ||
		(value.parent_id !== undefined && value.parent_id !== null && typeof value.parent_id !== 'string') ||
		(value.inherit_note_title !== undefined && typeof value.inherit_note_title !== 'boolean') ||
		!isContent(value.content) ||
		(value.versions !== undefined && (!Array.isArray(value.versions) || !value.versions.every(isContent))) ||
		typeof value.revision !== 'number' || !Number.isInteger(value.revision) || value.revision < 0 ||
		typeof value.generation !== 'number' || !Number.isInteger(value.generation) || value.generation < 0)
		throw new Error('Invalid note pages');
	return {
		...value,
		id: value.id,
		title: value.title,
		...(value.parent_id === undefined ? {} : {parent_id: value.parent_id}),
		...(value.inherit_note_title === undefined ? {} : {inherit_note_title: value.inherit_note_title}),
		content: normalizePageContent(value.content),
		...(value.versions === undefined ? {} : { versions: value.versions.map(normalizePageContent) }),
		revision: value.revision,
		generation: value.generation
	};
};

// Missing legacy fields are empty; malformed existing content must not be silently erased.
export const normalizeNote = (value: unknown): NoteRecord => {
	if (
		!isRecord(value) ||
		typeof value.id !== 'string' ||
		typeof value.user_id !== 'string' ||
		typeof value.title !== 'string' ||
		typeof value.created_at !== 'number' ||
		!Number.isInteger(value.created_at) ||
		typeof value.updated_at !== 'number' ||
		!Number.isInteger(value.updated_at) ||
		(value.write_access !== undefined && typeof value.write_access !== 'boolean')
	) {
		throw new Error('Invalid note response');
	}
	const data = value.data ?? {};
	if (!isRecord(data)) throw new Error('Invalid note data');
	const content = data.content ?? {};
	if (!isContent(content)) throw new Error('Invalid note content');
	const versions = data.versions;
	if (versions != null && (!Array.isArray(versions) || !versions.every(isContent)))
		throw new Error('Invalid note versions');
	if (data.pages !== undefined && !Array.isArray(data.pages)) throw new Error('Invalid note pages');
	const pages = Array.isArray(data.pages) ? data.pages.map(normalizePage) : undefined;
	if (pages && new Set(pages.map((page) => page.id)).size !== pages.length) throw new Error('Invalid note pages');
	if (data.pages_revision !== undefined && (typeof data.pages_revision !== 'number' || !Number.isInteger(data.pages_revision) || data.pages_revision < 0)) throw new Error('Invalid note pages revision');
	const files = data.files ?? [];
	const grants = value.access_grants ?? [];
	if (
		!Array.isArray(files) ||
		!files.every(isNoteFile) ||
		!Array.isArray(grants) ||
		!grants.every(isNoteAccessGrant)
	) {
		throw new Error('Invalid note files or access grants');
	}
	return {
		...value,
		id: value.id,
		user_id: value.user_id,
		folder_id: typeof value.folder_id === 'string' ? value.folder_id : null,
		title: value.title,
		created_at: value.created_at,
		updated_at: value.updated_at,
		...(value.write_access === undefined ? {} : { write_access: value.write_access }),
		data: {
			...data,
			pages: pages ?? [{ id: 'main', title: value.title, inherit_note_title: true, content: normalizePageContent(content), versions: (versions ?? []).map(normalizePageContent), revision: 0, generation: 0 }],
			pages_revision: typeof data.pages_revision === 'number' ? data.pages_revision : 0,
			...(versions === undefined ? {} : { versions }),
			content: {
				...content,
				md: content.md ?? '',
				html: content.html ?? '',
				json: content.json ?? null
			},
			files
		},
		access_grants: grants
	};
};

export const readNoteResponse = async (response: Response): Promise<unknown> => {
	const value: unknown = await response.json();
	if (!response.ok) {
		throw isRecord(value) && typeof value.detail === 'string'
			? value.detail
			: new Error(`Note request failed (${response.status})`);
	}
	if (!isRecord(value)) throw new Error('Invalid note response');
	return value;
};
