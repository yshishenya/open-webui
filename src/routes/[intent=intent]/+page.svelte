<script lang="ts">
	import IntentPage from '$lib/components/landing/IntentPage.svelte';
	import type { PageData } from './$types';

	export let data: PageData;
</script>

<IntentPage page={data.intentPage} />
