const DEFAULT_TITLE_TAG = '<title>Airis</title>';

/**
 * Removes the generic default `<title>` from a rendered HTML chunk when a more
 * specific `<title>` follows it. Crawlers take the first title in the document,
 * so the static default from `app.html` must not precede a page-level title.
 * Chunks without a following title (e.g. the SPA fallback shell) are unchanged.
 */
export const dropDefaultTitle = (html: string): string => {
	const index = html.indexOf(DEFAULT_TITLE_TAG);
	if (index === -1) return html;

	const rest = html.slice(index + DEFAULT_TITLE_TAG.length);
	// Only a title inside <head> counts: inline SVG in the body may carry its own <title>.
	const headEnd = rest.indexOf('</head>');
	const head = headEnd === -1 ? rest : rest.slice(0, headEnd);
	if (!head.includes('<title')) return html;

	return html.slice(0, index) + rest;
};
