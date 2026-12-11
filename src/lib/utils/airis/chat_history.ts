import type { OutputItem } from '$lib/components/chat/Messages/structuredOutput';
import type { BillingBlockedErrorCode } from '$lib/utils/airis/billing_block';

export type ChatAttachment = Record<string, unknown> & {
	machine_id?: string | null;
	terminal_id?: string;
	session_id?: string | null;
	path?: string;
	type?: string;
	content_type?: string | null;
	id?: string | null;
	url?: string | null;
	name?: string;
	size?: number;
	itemId?: string;
	status?: string;
	collection_name?: string | null;
	context?: string;
	content?: string;
	file?: File | string | (Record<string, unknown> & { data?: Record<string, unknown> | null });
};

export type ChatStatus = Record<string, unknown> & {
	action?: string;
	done?: boolean;
	hidden?: boolean;
	description?: string;
	urls?: string[];
	items?: { link: string; title?: string | null }[] | null;
	query?: string;
	queries?: string[];
	count?: number;
};

export type ChatCodeExecution = Record<string, unknown> & {
	id: string;
	name?: string;
	code?: string;
	language?: string;
	result?: {
		error?: string;
		output?: string;
		files?: { name: string; url: string }[];
	};
};

export type ChatAnnotation = Record<string, unknown> & {
	rating?: number;
	type?: string;
	reason?: string | null;
	comment?: string;
	tags?: string[];
	details?: { rating?: number | null } | null;
};

export type ChatVoiceMetadata = {
	model?: string;
	call_id?: string;
	input_item_id?: string;
	function_call_id?: string;
	task_ids?: string[];
	superseded?: boolean;
	speech?: {item_id: string; transcript: string; response_id?: string; model?: string; interrupted?: boolean}[];
};

/** Client history after the existing graph repair boundary. */
export type ChatHistoryMessage = {
	id: string;
	parentId: string | null;
	childrenIds: string[];
	role: string;
	user?: string | { id?: string; name?: string };
	user_id?: string;
	bridgeStopping?: boolean;
	bridgeCancelled?: boolean;
	meta?: {
		internal?: boolean;
		type?: string;
		status?: string;
		voice?: ChatVoiceMetadata;
		task_id?: string;
		run_id?: string;
		response_started_at?: number;
		response_ended_at?: number;
		delegation_id?: string;
		delegation_ids?: string[];
		subagent_chat_id?: string;
		subagent_chat_ids?: string[];
	};
	content?: string;
	timestamp?: number;
	model?: string;
	modelName?: string;
	modelIdx?: number;
	models?: string[];
	selectedModelId?: string;
	operation_id?: string;
	arena?: boolean;
	strategy?: string;
	done?: boolean;
	merged?: { status?: boolean; content?: string; timestamp?: number };
	files?: ChatAttachment[];
	contextSummary?: string;
	contextBreakdown?: { system: number; tools: number; summary: number };
	contextSummaryReplyId?: string | null;
	context_summary?: string;
	usage?: {
		input_tokens?: number;
		prompt_tokens?: number;
		output_tokens?: number;
		completion_tokens?: number;
		[key: string]: unknown;
	};
	info?: {
		usage?: ChatHistoryMessage['usage'];
		openai?: boolean;
		prompt_tokens?: number;
		completion_tokens?: number;
		total_tokens?: number;
		eval_count?: number;
		eval_duration?: number;
		prompt_eval_count?: number;
		prompt_eval_duration?: number;
		total_duration?: number;
		load_duration?: number;
		[key: string]: unknown;
	};
	tool_calls?: unknown[];
	sources?: unknown[];
	citations?: unknown[];
	error?: boolean | { content: unknown; billing_block?: BillingBlockedErrorCode };
	output?: OutputItem[];
	originalContent?: string;
	status?: ChatStatus;
	statusHistory?: ChatStatus[];
	code_executions?: ChatCodeExecution[];
	embeds?: string[];
	followUps?: string[];
	favorite?: boolean | null;
	lastSentence?: string;
	ttsSentContentPartCount?: number;
	annotation?: ChatAnnotation;
	feedbackId?: string;
};

export type ChatHistory = {
	messages: Record<string, ChatHistoryMessage>;
	currentId: string | null;
};

export type ChatMessageEdit = {
	content?: string;
	files?: ChatHistoryMessage['files'];
	output?: OutputItem[];
};

/** Finish a response and its actual assistant siblings without repairing the graph. */
export const finishResponseGroup = (history: ChatHistory, messageId: string | null): boolean => {
	const response = messageId ? history.messages[messageId] : undefined;
	if (!response || response.role !== 'assistant') return false;
	const parent = response.parentId ? history.messages[response.parentId] : undefined;
	let changed = false;
	for (const id of [response.id, ...(parent?.childrenIds ?? [])]) {
		const message = history.messages[id];
		if (message?.role === 'assistant' && message.parentId === response.parentId) {
			changed ||= message.done !== true;
			message.done = true;
		}
	}
	return changed;
};

/** Select the last reachable unique node without rewriting stored links. */
export const getLastMessageId = (
	history: { messages: Record<string, Pick<ChatHistoryMessage, 'parentId' | 'childrenIds'>> },
	messageId: string | null | undefined
): string | null => {
	let currentId =
		messageId === null
			? Object.keys(history.messages)
					.filter((id) => history.messages[id]?.parentId === null)
					.at(-1)
			: messageId;
	let lastId: string | null = null;
	const visited = new Set<string>();
	while (currentId != null && !visited.has(currentId)) {
		const message = history.messages[currentId];
		if (!message) break;
		visited.add(currentId);
		lastId = currentId;
		currentId = message.childrenIds?.at(-1);
	}
	return lastId;
};
