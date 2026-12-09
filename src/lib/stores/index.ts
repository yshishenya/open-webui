import type { Model as AirisModel, ModelDownload } from '$lib/utils/airis/model-types';
import type { ChatAttachment } from '$lib/utils/airis/chat_history';
import type { CitationEmbed } from '$lib/utils/airis/citations';
import type { NoteListItem } from '$lib/utils/airis/notes';
import type { ChannelDisplayMessage, ChannelListItem } from '$lib/utils/airis/channel-types';
import {
	CONTROL_LABELS,
	isControlVisible,
	type ControlId
} from '$lib/utils/ui-visibility';
import { APP_NAME } from '$lib/constants';
import { type Readable, type Writable, derived, get, writable } from 'svelte/store';
import type { CommentTarget } from '$lib/apis/comments';
import type { Team } from '$lib/apis/teams';
import type { Banner } from '$lib/types';
import type { FolderDetails } from './folderStates';
import type { Socket } from 'socket.io-client';
import type { MachineServer, MachineSkill } from '$lib/apis/machines';
import type { TerminalSkill } from '$lib/apis/terminal';
import type { AudioQueue, NotificationSoundStyle } from '$lib/utils/audio';
import type { KokoroWorker } from '$lib/workers/KokoroWorker';
import type {
	ArtifactContent,
	DirectModelConnections,
	DirectTerminalSettings,
	ToolServerConnection,
	FrontendConfig,
	FolderListItem,
	GenerationParams,
	ImageCompressionSize,
	FloatingAction,
	SpeechSettings,
	StoredTerminalServer,
	FunctionListItem,
	ToolListItem,
	SkillListItem,
	UserPermissions
} from '$lib/utils/airis/frontend-contracts';

import emojiShortCodes from '$lib/emoji-shortcodes.json';
import { isMachine } from '$lib/utils/machines';

// Backend identity and session state
export const WEBUI_NAME = writable(APP_NAME);

export const WEBUI_VERSION = writable(null);
export const WEBUI_DEPLOYMENT_ID = writable(null);

type AppConfig = FrontendConfig & {
	fallback_default_models?: string | null;
	file?: FrontendConfig['file'] & {
		full_context?: boolean;
		full_text_threshold?: number;
		full_text_threshold_type?: string;
	};
	features: FrontendConfig['features'] & {
		enable_automation_webhooks?: boolean;
		enable_calendar_caldav?: boolean;
		enable_calendar_publishing?: boolean;
		enable_calendar_subscriptions?: boolean;
		enable_comments?: boolean;
		enable_machines?: boolean;
		enable_notifications?: boolean;
		enable_skill_lazy_loading?: boolean;
		enable_tasks?: boolean;
		enable_teams?: boolean;
		enable_tool_permissions_auto?: boolean;
		enable_video_generation?: boolean;
		offline_mode?: boolean;
		tether?: boolean;
	};
};

export const config: Writable<AppConfig | undefined> = writable(undefined);
export const user: Writable<SessionUser | null | undefined> = writable(undefined);

// Electron App
export const isApp = writable(false);
export const appInfo = writable(null);
export const appData = writable(null);

// Frontend
export const MODEL_DOWNLOAD_POOL = writable<Record<string, ModelDownload>>({});

export const mobile = writable(false);

export const socket: Writable<null | Socket> = writable(null);
export const socketLost = writable(false);
export const socketConnected = derived(socketLost, (lost) => !lost);

// Runs when a lost connection comes back, not when it is first made.
export const onSocketRestored = (callback: () => void) => {
	let lost = false;
	return socketLost.subscribe((value) => {
		if (lost && !value) callback();
		lost = value;
	});
};

export const activeUserIds: Writable<null | string[]> = writable(null);
export const USAGE_POOL: Writable<null | string[]> = writable(null);

export const theme = writable('system');

export const shortCodesToEmojis = writable(
	Object.entries(emojiShortCodes).reduce<Record<string, string>>((acc, [key, value]) => {
		if (typeof value === 'string') {
			acc[value] = key;
		} else {
			for (const v of value) {
				acc[v] = key;
			}
		}

		return acc;
	}, {})
);

export const TTSWorker = writable<KokoroWorker | null>(null);

export const chatId = writable('');
export const chatTitle = writable('');

export const channels = writable<ChannelListItem[]>([]);
export const channelId = writable<string | null>(null);

export const teams = writable<Team[]>([]);

export {
	chats,
	pinnedChats,
	activity,
	activityMoreWaiting,
	refreshActivity,
	activityView,
	setActivityView,
	activeFolders,
	refreshActiveFolders
} from './chatList';
export const pinnedNotes = writable<NoteListItem[]>([]);
export const tags = writable([]);
export const folders = writable<FolderListItem[]>([]);

export const selectedFolder = writable<FolderDetails | null>(null);

// null until the first list has loaded; an empty list means there are no models
export const models: Writable<Model[] | null> = writable(null);

export const baseModels = derived(models, ($models) =>
	($models ?? []).filter((model) => !isMachine(model.owned_by))
);

export const knowledge: Writable<null | Document[]> = writable(null);
export const tools = writable<ToolListItem[] | null>(null);
export const skills = writable<SkillListItem[] | null>(null);
export const terminalSkills = writable<TerminalSkill[]>([]);
export const machineSkills: Writable<MachineSkill[]> = writable([]);
export const functions = writable<FunctionListItem[] | null>(null);

export type ImageModel = {
	id: string;
	name: string;
	model: string;
	connection_id: string;
	connection_name: string;
	image_generation: boolean;
	image_edit: boolean;
};
export const imageModels: Writable<null | ImageModel[]> = writable(null);

export type VideoModel = {
	id: string;
	name: string;
	model: string;
	connection_id: string;
	connection_name: string;
};
export const videoModels: Writable<null | VideoModel[]> = writable(null);

export type WorkspaceAction = {
	id: string;
	label: string;
	href?: string;
	onClick?: () => void | Promise<void>;
	visible?: boolean;
};

export const workspaceCounts: Writable<Record<WorkspaceSection, number | null>> = writable({
	models: null,
	knowledge: null,
	prompts: null,
	skills: null,
	tools: null
});
export const workspaceActions: Writable<WorkspaceAction[]> = writable([]);

export type WorkspaceSection = 'models' | 'knowledge' | 'prompts' | 'skills' | 'tools';
export const adminUserCount: Writable<number | null> = writable(null);
export const adminGroupCount: Writable<number | null> = writable(null);
export const adminLeaderboardCount: Writable<number | null> = writable(null);
export const adminFeedbackCount: Writable<number | null> = writable(null);

export const toolServers = writable<StoredTerminalServer[]>([]);
export const terminalServers: Writable<StoredTerminalServer[] | null> = writable(null);
export const machines: Writable<(MachineServer & { key?: string })[] | null> = writable(null);

// Persistent Pyodide worker for code interpreter FS
export const pyodideWorker: Writable<Worker | null> = writable(null);

export const banners: Writable<Banner[]> = writable([]);

export const settings: Writable<Settings> = writable({});

// Users who never pinned a model follow the admin default, so changes to it keep reaching them
export const pinnedModels = derived([settings, config], ([$settings, $config]) =>
	$settings?.pinnedModels === undefined
		? ($config?.default_pinned_models ?? '').split(',').filter((id) => id)
		: $settings.pinnedModels
);

// Pins for models the user cannot see are kept in their settings but left out of the sidebar
export const visiblePinnedModels = derived([pinnedModels, models], ([$pinnedModels, $models]) =>
	$pinnedModels.filter((id) =>
		($models ?? []).some((model) => model.id === id && !model.info?.meta?.hidden)
	)
);

export const visibleControls = derived(
	[config, user],
	([$config, $user]) =>
		Object.fromEntries(
			(Object.keys(CONTROL_LABELS) as ControlId[]).map((id) => [
				id,
				isControlVisible(id, { config: $config, user: $user })
			])
		) as Record<ControlId, boolean>
);

export const audioQueue = writable<AudioQueue | null>(null);
export const chatRequestQueues: Writable<
	Record<string, { id: string; prompt: string; files: ChatAttachment[]; error?: string }[]>
> = writable({});

export type ChannelQueuedMessage = {
	id: string;
	prompt: string;
	files: ChatAttachment[];
	user_id: string;
	channel_id: string;
	parent_id: string | null;
	reply_to_message: ChannelDisplayMessage | null;
	sending?: boolean;
	error?: string;
};
export const channelRequestQueues = writable<Record<string, ChannelQueuedMessage[]>>({});

export const sidebarWidth = writable(245);

export type SettingsModalRequest = {
	tab: string;
	state?: Record<string, unknown> | null;
};

export const showSidebar = writable(false);
export const showSearch = writable(false);
export const showSettings: Writable<boolean | string | SettingsModalRequest> = writable(false);
export const showChangelog = writable(false);

export const showOverview = writable(false);
export const showArtifacts = writable(false);
export const showCallOverlay = writable(false);
export const showTabs = writable<
	| boolean
	| 'comments'
	| 'chat'
	| 'voice'
	| (CommentTarget & { tab: 'comments'; comment_id?: string })
>(false);
export const showControls = showTabs;
export const showEmbeds = writable(false);
/** A voice call is open in the main chat's voice tab. */
export const voiceCall = writable(false);
export const showFileNav = writable<{
	machineId: string;
	directory: string;
	chatId: string | null;
} | null>(null);
export type FileNavOpenRequest = string | { path: string; page?: number | null };
export const showFileNavPath: Writable<FileNavOpenRequest | null> = writable(null);
export const showFileNavDir: Writable<string | null> = writable(null);
export const selectedMachineId: Writable<string | null> = writable(null);

export const selectedTerminalId: Writable<string | null> = writable(null);
export const connectedUserTerminals = writable(
	new Map<symbol, { terminalId: string; chatId: string }>()
);

export const artifactCode = writable<string | null>(null);
export const artifactContents: Writable<ArtifactContent[] | null> = writable(null);
type FilePreview = {
	key?: string | null;
	url?: string | null;
	title: string;
	chatId: string;
	file: Record<string, unknown> & {
		id?: string | null;
		attachedFiles?: Readable<unknown>;
	};
};
export const embed = writable<(CitationEmbed & { file?: never; key?: never }) | FilePreview | null>(null);

/** Whether the main chat is temporary, or for a new chat, whether it starts as one. */
export const temporaryChat = writable(false);
export const temporaryChatEnabled = temporaryChat;
export const openEmbeddedChatIds = writable<Set<string>>(new Set());
/** The saved chat whose tab is in front, when it is not the main chat. */
export const activeChatTabId = writable<string | null>(null);
/** A prompt the next new main chat sends. Set only by in-app actions, never from the URL. */
export const newChatPrompt = writable<string | null>(null);
export const chatTabRequest = writable<
	{ parentChatId: string; prompt: string } | { folderId: string; chatId?: string } | null
>(null);

export type QueryData = {
	query: string;
	files: { name: string; mimeType: string; dataUrl: string }[];
};
export type TetherEvent = { type: 'query'; data: QueryData } | { type: 'voice' };
// The legacy call shortcut is separate from acknowledged Tether events.
export type DesktopEvent =
	| { type: 'call'; handoff?: never }
	| (TetherEvent & {
			handoff: { isCurrent: () => boolean; complete: (error?: string) => void };
	  });
export const desktopEvent: Writable<DesktopEvent | null> = writable(null);

export const isLastActiveTab = writable(true);
export const playingNotificationSound = writable(false);

/** A section of the user's own in the sidebar's folder list, holding top-level folders. */
export type FolderListSection = {
	id: string;
	name: string;
	folderIds: string[];
};

export type Settings = {
	pinnedModels?: string[];
	tools?: string[];
	terminalServers?: DirectTerminalSettings[];
	version?: string;
	toolServers?: ToolServerConnection[];
	detectArtifacts?: boolean;
	showUpdateToast?: boolean;
	showChangelog?: boolean;
	showEmojiInCall?: boolean;
	voiceInterruption?: boolean;
	collapseCodeBlocks?: boolean;
	expandDetails?: boolean;
	collapseIntermediateSteps?: boolean;
	notificationSound?: boolean;
	notificationSoundType?: NotificationSoundStyle;
	notificationSoundAlways?: boolean;
	stylizedPdfExport?: boolean;
	imageCompression?: boolean;
	imageCompressionSize?: ImageCompressionSize;
	textScale?: number | null;
	fontFamily?: string | null;
	terminalFileDisplay?: 'sidebar' | 'inline';
	widescreenMode?: boolean;
	largeTextAsFile?: boolean;
	promptAutocomplete?: boolean;
	hapticFeedback?: boolean;
	responseAutoCopy?: boolean;
	richTextInput?: boolean;
	showFormattingToolbar?: boolean;
	showInputSelections?: boolean;
	insertPromptAsRichText?: boolean;
	temporaryChatByDefault?: boolean;
	showFloatingActionButtons?: boolean;
	floatingActionButtons?: FloatingAction[] | null;
	chatFadeStreamingText?: boolean;
	regenerateMenu?: boolean;
	keepFollowUpPrompts?: boolean;
	insertFollowUpPrompt?: boolean;
	displayMultiModelResponsesInTabs?: boolean;
	insertSuggestionPrompt?: boolean;
	enableMessageQueue?: boolean;
	imageCompressionInChannels?: boolean;
	params?: GenerationParams;
	userLocation?: boolean;
	webSearch?: 'always' | null;
	memory?: boolean;
	autoTags?: boolean;
	autoFollowUps?: boolean;
	splitLargeChunks?: boolean;
	backgroundImageUrl?: string | null;
	landingPageMode?: string;
	iframeSandboxAllowScripts?: boolean;
	iframeSandboxAllowForms?: boolean;
	iframeSandboxAllowSameOrigin?: boolean;
	iframeSandboxAllowDownloads?: boolean;
	machinePreviewAllowSameOrigin?: boolean;
	terminalPreviewAllowSameOrigin?: boolean; // former name
	scrollOnBranchChange?: boolean;
	scrollOnResponseGeneration?: boolean;
	showFilesOnTerminalSelect?: boolean;
	directConnections?: DirectModelConnections | null;
	machineFileDisplay?: 'sidebar' | 'inline';
	chatBubble?: boolean;
	copyFormatted?: boolean;
	models?: string[];
	conversationMode?: boolean;
	speechAutoSend?: boolean;
	responseAutoPlayback?: boolean;
	audio?: AudioSettings;
	showUsername?: boolean;
	notificationEnabled?: boolean;
	highContrastMode?: boolean;
	title?: TitleSettings;
	showChatTitleInTab?: boolean;
	splitLargeDeltas?: boolean;
	chatDirection?: 'LTR' | 'RTL' | 'auto';
	ctrlEnterToSend?: boolean;
	keyboardShortcuts?: boolean;
	chatHoverPreview?: boolean;
	renderMarkdownInPreviews?: boolean;
	renderMarkdownInUserMessages?: boolean;
	renderMarkdownInAssistantMessages?: boolean;
	recentEmojis?: string[];
	pinnedMenuItems?: string[];
	pinnedNotesOrder?: string[];
	/** Sidebar section ids ('models', 'notes', 'channels', 'folders', 'chats') in display order. */
	sidebarSectionOrder?: string[];
	/** Sidebar section ids the user has hidden. */
	sidebarSectionHidden?: string[];
	/** Folder page tab ids ('overview', 'files', 'chats', ...) in display order. */
	folderTabOrder?: string[];
	/** Folder page tab ids the user has hidden. */
	folderTabHidden?: string[];
	/** Folder ids in display order, by parent folder id ('root' for top-level folders and folderSections). */
	folderOrder?: Record<string, string[]>;
	/** Whose top-level folders the sidebar lists. */
	folderOwner?: 'all' | 'yours' | 'shared';
	/** Which machine's top-level folders the sidebar lists: 'all', 'none' or a machine id. */
	folderMachine?: string;
	/** How the sidebar orders folders; 'manual' follows folderOrder. */
	folderSort?: 'manual' | 'name' | 'updated_at' | 'created_at';
	/** How the sidebar groups top-level folders that aren't in a section. */
	folderGroup?: 'none' | 'owner' | 'machine';
	/** The user's own sections of top-level folders; folderOrder.root places them among folders. */
	folderSections?: FolderListSection[];

	defaultUploadContext?: 'full' | 'focused';

	system?: string | null;
	seed?: number;
	temperature?: string;
	repeat_penalty?: string;
	top_k?: string;
	top_p?: string;
	num_ctx?: string;
	num_batch?: string;
	num_keep?: string;
	options?: ModelOptions;
};

type ModelOptions = {
	stop?: boolean;
};

type AudioSettings = {
	stt?: SpeechSettings['stt'];
	tts?: SpeechSettings['tts'];
	STTEngine?: string;
	TTSEngine?: string;
	speaker?: string;
	model?: string;
	nonLocalVoices?: boolean;
};

type TitleSettings = {
	auto?: boolean;
	model?: string;
	modelExternal?: string;
	prompt?: string;
};

export type SessionUser = {
	permissions: UserPermissions;
	id: string;
	email: string;
	name: string;
	role: string;
	profile_image_url: string;
	token?: string;
	token_type?: string;
	expires_at?: number | null;
	bio?: string | null;
	gender?: string | null;
	date_of_birth?: string | null;
	status_emoji?: string | null;
	status_message?: string | null;
	status_expires_at?: number | null;
};

export type { ModelDownload, OpenAIModel, OllamaModel } from '$lib/utils/airis/model-types';

export type AgentModel = AirisModel & {
	owned_by: 'machine' | 'terminal';
	agent: { machine_id: string; provider: string; model: string };
};
export type RouterModel = AirisModel & { owned_by: 'router'; router: true };
export type Model = AirisModel & {
	agent?: AgentModel['agent'];
	router?: boolean;
	owner_id?: string;
	base_url?: string;
};
export type DesktopEventFile = QueryData['files'][number];
