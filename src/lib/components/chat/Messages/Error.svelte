<script lang="ts">
	import Info from '$lib/components/icons/Info.svelte';
	import Markdown from './Markdown.svelte';

	export let content: unknown = '';

	import { getErrorMessage } from '$lib/utils/airis/error_message';

	$: message = getErrorMessage(content) || 'Error submitting message';
</script>

<div
	class="my-1.5 flex w-full items-start gap-2 rounded-2xl bg-base-1000/[0.03] px-3 py-2 text-base-500 dark:bg-base-0/[0.04] dark:text-base-400"
>
	<Info className="mt-0.5 size-4 shrink-0 text-base-400 dark:text-base-500" strokeWidth="1.8" />

	<div
		class="markdown-prose min-w-0 text-[0.8125rem]! leading-5! text-base-500! dark:text-base-400! [&_p]:leading-5!"
	>
		<Markdown content={message} allowRemoteContent={false} editCodeBlock={false} />
	</div>
</div>
