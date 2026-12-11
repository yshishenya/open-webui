import type { Handle } from '@sveltejs/kit';

import { dropDefaultTitle } from '$lib/utils/airis/html_head';

// Crawlers take the first <title>, and app.html ships a generic default one before
// the page head. Drop it whenever the page renders its own title (SPA fallback keeps it).
export const handle: Handle = ({ event, resolve }) =>
	resolve(event, { transformPageChunk: ({ html }) => dropDefaultTitle(html) });
