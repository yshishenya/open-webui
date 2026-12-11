import { error } from '@sveltejs/kit';
import { getIntentPage, intentPages } from '$lib/utils/airis/intent_pages';
import type { EntryGenerator, PageLoad } from './$types';

export const prerender = true;

export const entries: EntryGenerator = () => intentPages.map((page) => ({ intent: page.slug }));

export const load: PageLoad = ({ params }) => {
	const intentPage = getIntentPage(params.intent);
	if (!intentPage) error(404, 'Not found');
	return { intentPage };
};
