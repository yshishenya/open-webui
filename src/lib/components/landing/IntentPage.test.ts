// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
import { buildIntentAuthUrl, intentPages } from '$lib/utils/airis/intent_pages';

const currentPath = vi.hoisted(() => ({ value: '/' }));

vi.mock('$app/stores', () => ({
	page: {
		subscribe: (run: (value: { url: URL }) => void) => {
			run({ url: new URL(`https://chat.airis.you${currentPath.value}`) });
			return () => {};
		}
	}
}));
vi.mock('$lib/utils/analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('./NavHeader.svelte', async () => await import('./__mocks__/Empty.svelte'));
vi.mock('./FooterLinks.svelte', async () => await import('./__mocks__/Empty.svelte'));

const { default: IntentPage } = await import('./IntentPage.svelte');
const { default: IntentPageLinks } = await import('./IntentPageLinks.svelte');

const read = (relativePath: string): string =>
	readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf8');
const count = (html: string, pattern: RegExp): number => html.match(pattern)?.length ?? 0;
const decode = (html: string): string =>
	html
		.replace(/&amp;/g, '&')
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&quot;/g, '"')
		.replace(/&nbsp;/g, ' ');
const stripTags = (html: string): string =>
	decode(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');

const renderPage = (slug: string): { head: string; body: string } => {
	const page = intentPages.find((item) => item.slug === slug);
	if (!page) throw new Error(`Unknown intent page: ${slug}`);
	currentPath.value = `/${slug}`;
	return render(IntentPage, { props: { page } });
};

describe('intent page template', () => {
	it.each(intentPages.map((page) => [page.slug, page] as const))(
		'renders /%s with one title, description, canonical and H1',
		(slug, page) => {
			const { head, body } = renderPage(slug);

			expect(count(head, /<title>/g)).toBe(1);
			expect(decode(head)).toContain(`<title>${page.title} - Airis</title>`);
			expect(count(head, /<meta name="description"/g)).toBe(1);
			expect(decode(head)).toContain(`<meta name="description" content="${page.description}"`);
			expect(count(head, /<link rel="canonical"/g)).toBe(1);
			expect(head).toContain(`<link rel="canonical" href="https://chat.airis.you/${slug}"`);

			expect(count(body, /<h1[\s>]/g)).toBe(1);
			expect(stripTags(body)).toContain(page.h1);
			const headings = count(body, /<h2[\s>]/g);
			expect(headings).toBeGreaterThanOrEqual(4);
			expect(headings).toBeLessThanOrEqual(6);
		}
	);

	it.each(intentPages.map((page) => [page.slug, page] as const))(
		'renders /%s with its full text, FAQ markup and one primary button to /auth',
		(slug, page) => {
			const { head, body } = renderPage(slug);
			const text = stripTags(body);

			for (const paragraph of [
				page.lead,
				...page.about.paragraphs,
				...page.cost.paragraphs,
				...page.free.paragraphs,
				...page.limits.items
			]) {
				expect(text, paragraph.slice(0, 40)).toContain(paragraph);
			}
			for (const step of page.start.steps) expect(text).toContain(step.text);
			for (const item of page.faq) {
				expect(text).toContain(item.question);
				expect(text).toContain(item.answer);
			}
			expect(count(body, /<details/g)).toBe(page.faq.length);

			const jsonLd = head.match(/<script type="application\/ld\+json">(.*?)<\/script>/s);
			expect(count(head, /application\/ld\+json/g)).toBe(1);
			const data = JSON.parse(jsonLd?.[1] ?? '{}') as { '@type': string; mainEntity: unknown[] };
			expect(data['@type']).toBe('FAQPage');
			expect(data.mainEntity).toHaveLength(page.faq.length);

			const authHref = buildIntentAuthUrl(slug);
			expect(count(body, /airis-public-btn-primary/g)).toBe(1);
			const primary = body.match(/<a[^>]*airis-public-btn-primary[^>]*>/)?.[0] ?? '';
			expect(decode(primary)).toContain(`href="${authHref}"`);
			expect(decode(primary)).toContain(`utm_campaign=${slug}`);

			expect(body).toContain('href="/pricing"');
			for (const other of intentPages) {
				if (other.slug === slug) expect(body).not.toContain(`href="/${other.slug}"`);
				else expect(body).toContain(`href="/${other.slug}"`);
			}
		}
	);
});

describe('links to intent pages from existing public pages', () => {
	it('lists every intent page in the shared links block', () => {
		const { body } = render(IntentPageLinks);
		for (const page of intentPages) expect(body).toContain(`href="/${page.slug}"`);
		expect(count(body, /<h2[\s>]/g)).toBe(1);
	});

	it('is placed on /welcome and /features', () => {
		expect(read('./WelcomeProductLanding.svelte')).toContain('<IntentPageLinks />');
		expect(read('../../../routes/features/+page.svelte')).toContain('<IntentPageLinks />');
	});
});
