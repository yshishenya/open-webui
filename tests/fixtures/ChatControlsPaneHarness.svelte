<script lang="ts">
	import { readable } from 'svelte/store';
	import Tabs from '$lib/components/chat/Tabs.svelte';

	let tabs: Tabs;
	let fullWidth = false;
	const mainArtifacts = readable([{ type: 'html', content: '<p>Preview</p>' }]);
	export const openArtifacts = (): void => tabs.openArtifacts();
</script>

<div id="chat-container" data-full-width={fullWidth}>
	<input aria-label="Draft" />
	<Tabs
		bind:this={tabs}
		bind:fullWidth
		title="Test chat"
		{mainArtifacts}
		getEmbeddedDraft={(prompt = '', files = []) => ({
			selectedModels: [],
			params: {},
			history: { messages: {}, currentId: null },
			chatFiles: [],
			temporary: false,
			prompt,
			files
		})}
	/>
</div>
