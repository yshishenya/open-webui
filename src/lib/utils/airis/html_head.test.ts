import { describe, expect, it } from 'vitest';

import { dropDefaultTitle } from './html_head';

const DEFAULT = '<title>Airis</title>';

const countTitles = (html: string): number => html.split('<title').length - 1;

describe('dropDefaultTitle', () => {
	it('removes the default title when a page title follows it', () => {
		const html = `<head>${DEFAULT}<title>Pricing | Airis</title></head>`;

		const result = dropDefaultTitle(html);

		expect(result).toBe('<head><title>Pricing | Airis</title></head>');
		expect(countTitles(result)).toBe(1);
	});

	it('keeps a single default title unchanged', () => {
		const html = `<head>${DEFAULT}</head>`;

		expect(dropDefaultTitle(html)).toBe(html);
	});

	it('keeps html without any title unchanged', () => {
		const html = '<head><meta charset="utf-8" /></head><body></body>';

		expect(dropDefaultTitle(html)).toBe(html);
		expect(dropDefaultTitle('')).toBe('');
	});

	it('keeps the default title when it appears after the page title', () => {
		const html = `<head><title>Welcome | Airis</title>${DEFAULT}</head>`;

		expect(dropDefaultTitle(html)).toBe(html);
	});

	it('ignores a title that belongs to inline SVG in the body', () => {
		const html = `<head>${DEFAULT}</head><body><svg><title>Logo</title></svg></body>`;

		expect(dropDefaultTitle(html)).toBe(html);
	});

	it('leaves exactly one title when the default title is duplicated', () => {
		const html = `<head>${DEFAULT}${DEFAULT}</head>`;

		const result = dropDefaultTitle(html);

		expect(result).toBe(`<head>${DEFAULT}</head>`);
		expect(countTitles(result)).toBe(1);
	});
});
