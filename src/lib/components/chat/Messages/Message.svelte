<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import type { ChatHistory } from '$lib/utils/airis/chat_history';
	import { settings } from '$lib/stores';
	import { isInternalMessage, needsDateSeparator } from '$lib/utils';

	import DateSeparator from '$lib/components/common/DateSeparator.svelte';
	import MultiResponseMessages from './MultiResponseMessages.svelte';
	import ResponseMessage from './ResponseMessage.svelte';
	import UserMessage from './UserMessage.svelte';

	type ResponseProps = ComponentProps<typeof ResponseMessage>;
	type MultiResponseProps = ComponentProps<typeof MultiResponseMessages>;
	export let chatId: string;
	export let selectedModels: string[] = [];
	export let idx = 0;

	export let history: ChatHistory;
	export let messageId: string;

	export let user: ComponentProps<typeof UserMessage>['user'];

	export let setInputText: (text: string) => void = () => {};
	export let gotoMessage: ComponentProps<typeof UserMessage>['gotoMessage'];
	export let showPreviousMessage: ResponseProps['showPreviousMessage'];
	export let showNextMessage: ResponseProps['showNextMessage'];
	export let updateChat: ResponseProps['updateChat'];

	export let editMessage: ResponseProps['editMessage'];
	export let saveMessage: ResponseProps['saveMessage'];
	export let deleteMessage: ResponseProps['deleteMessage'];
	export let rateMessage: ResponseProps['rateMessage'];
	export let actionMessage: ResponseProps['actionMessage'];
	export let submitMessage: ResponseProps['submitMessage'];

	export let regenerateResponse: ResponseProps['regenerateResponse'];
	export let continueResponse: ResponseProps['continueResponse'];
	export let mergeResponses: MultiResponseProps['mergeResponses'];

	export let addMessages;
	export let onToolCallResolved: ComponentProps<typeof ResponseMessage>['onToolCallResolved'] = () => {};
	export let forkHandler: ComponentProps<typeof ResponseMessage>['forkHandler'] = null;
	export let triggerScroll;
	export let readOnly = false;
	export let shareMode: 'view' | 'continue' | null = null;
	export let writeAccess: boolean | undefined = undefined;
	export let allowDelete = true;
	export let allowToolApproval: boolean = false;
	export let compactPreview = false;
	export let editCodeBlock = true;
	export let topPadding = false;
	export let onInsertToNote: ((content: string) => void) | null = null;
	export let onOpenArtifacts: ((code?: string) => void) | null = null;

	// Shown at the top of the reply to it.
	$: shownInReply =
		isInternalMessage(history.messages[messageId]) &&
		history.messages[messageId].childrenIds?.length > 0;

	// Compare against the parent in history, as older messages may not be rendered yet.
	const showsDateSeparator = (history: ChatHistory, messageId: string) => {
		const message = history.messages[messageId];
		if (!message?.timestamp || isInternalMessage(message)) return false;

		const visited = new Set([messageId]);
		let previous = history.messages[message.parentId ?? ''];
		while (previous && (!previous.timestamp || isInternalMessage(previous))) {
			if (visited.has(previous.id)) return false;
			visited.add(previous.id);
			previous = history.messages[previous.parentId ?? ''];
		}

		if (!previous?.timestamp) return true;
		return needsDateSeparator(
			message.timestamp * 1000,
			previous.timestamp * 1000,
			(previous.meta?.response_ended_at ?? previous.timestamp) * 1000
		);
	};

	$: dateSeparator = !compactPreview && showsDateSeparator(history, messageId);

	// Keep the latest turn's real height when assigning a chat ID remounts the message list, and once
	// it is no longer the latest: virtualizing it on screen blanks it before it is drawn again.
	let wasCurrentTurn = false;
	$: if (
		messageId === history.currentId ||
		messageId === history.messages[history.currentId ?? '']?.parentId
	)
		wasCurrentTurn = true;

	// WebKit's content-visibility implementation has paint bugs that leave
	// on-screen messages blank (#26712), so skip virtualization there
	// iOS WebViews and home screen apps carry no Safari token, hence the vendor check
	const isWebKit =
		typeof navigator !== 'undefined' &&
		(navigator.vendor === 'Apple Computer, Inc.' || /^((?!chrome|android).)*safari/i.test(navigator.userAgent));

	// Firefox scroll anchoring ignores content-visibility height changes, so scrolling up jumps
	const isFirefox = typeof navigator !== 'undefined' && /firefox/i.test(navigator.userAgent);
</script>

<div
	role="listitem"
	aria-live={messageId === history.currentId ? 'polite' : undefined}
	class="flex flex-col justify-between px-3.5 mb-3 w-full {($settings?.widescreenMode ?? null)
		? 'max-w-full'
		: 'max-w-[58rem]'} mx-auto rounded-lg group message-listitem"
	class:hidden={shownInReply}
	class:message-virtualized={!isWebKit && !isFirefox && !wasCurrentTurn}
>
	{#if history.messages[messageId]}
		{#if dateSeparator}
			<DateSeparator timestamp={(history.messages[messageId].timestamp ?? 0) * 1000} />
		{/if}

		{#if history.messages[messageId].role === 'user'}
			<UserMessage
				{user}
				{chatId}
				{history}
				{messageId}
				isFirstMessage={idx === 0}
				siblings={history.messages[messageId].parentId !== null
					? (history.messages[history.messages[messageId].parentId!]?.childrenIds ?? [])
					: (Object.values(history.messages)
							.filter((message) => message.parentId === null)
							.map((message) => message.id) ?? [])}
				{gotoMessage}
				{showPreviousMessage}
				{showNextMessage}
				{editMessage}
				{deleteMessage}
				{allowDelete}
				{readOnly}
				{writeAccess}
				{shareMode}
				{compactPreview}
				{editCodeBlock}
				{topPadding}
			/>
		{:else if compactPreview || (history.messages[history.messages[messageId].parentId!]?.models?.length ?? 1) === 1}
			<ResponseMessage
				{chatId}
				{history}
				{messageId}
				{selectedModels}
				isLastMessage={messageId === history.currentId}
				siblings={history.messages[history.messages[messageId].parentId!]?.childrenIds ?? []}
				{setInputText}
				{gotoMessage}
				{showPreviousMessage}
				{showNextMessage}
				{updateChat}
				{editMessage}
				{saveMessage}
				{rateMessage}
				{actionMessage}
				{submitMessage}
				{deleteMessage}
				{allowDelete}
				{allowToolApproval}
				{continueResponse}
				{regenerateResponse}
				{addMessages}
				{onToolCallResolved}
				{forkHandler}
				{readOnly}
				{compactPreview}
				{editCodeBlock}
				{topPadding}
				{onInsertToNote}
				{onOpenArtifacts}
				{writeAccess}
				{shareMode}
			/>
		{:else}
			{#key messageId}
				<MultiResponseMessages
					bind:history
					{chatId}
					{messageId}
					{selectedModels}
					isLastMessage={messageId === history?.currentId}
					{setInputText}
					{updateChat}
					{editMessage}
					{saveMessage}
					{rateMessage}
					{actionMessage}
					{submitMessage}
					{deleteMessage}
					{allowDelete}
					{allowToolApproval}
					{continueResponse}
					{regenerateResponse}
					{mergeResponses}
					{triggerScroll}
					{addMessages}
					{onToolCallResolved}
					{forkHandler}
					{readOnly}
					{compactPreview}
					{editCodeBlock}
					{topPadding}
					{onInsertToNote}
					{onOpenArtifacts}
					{writeAccess}
					{shareMode}
				/>
			{/key}
		{/if}
	{/if}
</div>

<style>
	/* Browser-native virtualization: skip rendering of off-screen messages
	   without destroying their component trees. Replaces the JS-based
	   culling that caused catastrophic mount/destroy thrashing. */
	.message-virtualized {
		content-visibility: auto;
		contain-intrinsic-size: auto 150px;
	}
</style>
