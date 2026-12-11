// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
	INTENT_FACTS,
	RATE_SNAPSHOT,
	buildFaqJsonLd,
	buildFaqJsonLdTag,
	buildIntentAuthUrl,
	formatRub,
	getIntentCostExample,
	getIntentPage,
	getIntentPageText,
	getIntentRateRows,
	getRelatedIntentPages,
	intentPagePaths,
	intentPages,
	isIntentPagePath,
	isIntentPageSlug
} from './intent_pages';
import { isPublicMarketingRoute } from './public_routes';

const countWords = (text: string): number =>
	text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
const unique = (values: string[]): number => new Set(values).size;

describe('intent page data', () => {
	it('offers the agreed number of pages with one-segment addresses', () => {
		expect(intentPages.length).toBeGreaterThanOrEqual(4);
		for (const page of intentPages) {
			expect(page.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
		}
	});

	it('keeps slug, title, description and H1 unique across pages', () => {
		expect(unique(intentPages.map((page) => page.slug))).toBe(intentPages.length);
		expect(unique(intentPages.map((page) => page.title))).toBe(intentPages.length);
		expect(unique(intentPages.map((page) => page.description))).toBe(intentPages.length);
		expect(unique(intentPages.map((page) => page.h1))).toBe(intentPages.length);
	});

	it('keeps titles and descriptions within search snippet length', () => {
		for (const page of intentPages) {
			expect(page.title.length, page.slug).toBeGreaterThanOrEqual(30);
			expect(`${page.title} - Airis`.length, page.slug).toBeLessThanOrEqual(72);
			expect(page.description.length, page.slug).toBeGreaterThanOrEqual(110);
			expect(page.description.length, page.slug).toBeLessThanOrEqual(175);
		}
	});

	it('gives every page 400-700 words of body copy', () => {
		for (const page of intentPages) {
			const words = countWords(getIntentPageText(page));
			expect(words, `${page.slug}: ${words} words`).toBeGreaterThanOrEqual(400);
			expect(words, `${page.slug}: ${words} words`).toBeLessThanOrEqual(700);
		}
	});

	it('gives every page a FAQ with distinct questions and non-empty answers', () => {
		for (const page of intentPages) {
			expect(page.faq.length, page.slug).toBeGreaterThanOrEqual(4);
			expect(unique(page.faq.map((item) => item.question)), page.slug).toBe(page.faq.length);
			for (const item of page.faq) {
				expect(item.question.trim().endsWith('?'), item.question).toBe(true);
				expect(item.answer.trim().length, item.question).toBeGreaterThan(20);
			}
		}
	});

	it('fills every content block of the shared template', () => {
		for (const page of intentPages) {
			expect(page.about.paragraphs.length, page.slug).toBeGreaterThanOrEqual(2);
			expect(page.start.steps.length, page.slug).toBe(3);
			expect(page.cost.paragraphs.length, page.slug).toBeGreaterThanOrEqual(1);
			expect(page.cost.rateModels.length, page.slug).toBeGreaterThanOrEqual(1);
			expect(page.free.paragraphs.length, page.slug).toBeGreaterThanOrEqual(1);
			expect(page.limits.items.length, page.slug).toBeGreaterThanOrEqual(3);
			const headings = [
				page.about.title,
				page.start.title,
				page.cost.title,
				page.free.title,
				page.limits.title,
				page.faqTitle
			];
			expect(unique(headings), page.slug).toBe(6);
		}
	});
});

describe('intent page facts', () => {
	it('names only models that exist in the rate snapshot', () => {
		for (const page of intentPages) {
			for (const model of page.cost.rateModels) {
				expect(RATE_SNAPSHOT[model], `${page.slug}: ${model}`).toBeDefined();
			}
		}
		expect(RATE_SNAPSHOT[INTENT_FACTS.freeModel]).toBeDefined();
		expect(Object.keys(RATE_SNAPSHOT)).toHaveLength(INTENT_FACTS.textModelCount);
	});

	it('formats rates and the worked example from the snapshot', () => {
		expect(formatRub(3)).toBe('0,03');
		expect(formatRub(1500)).toBe('15,00');
		const claude = getIntentPage('claude');
		expect(claude).toBeDefined();
		if (!claude) return;
		expect(getIntentRateRows(claude)[1]).toEqual({
			model: 'Claude Sonnet 5.5',
			request: '0,60',
			reply: '3,00'
		});
		expect(getIntentCostExample(claude)).toContain('на Claude Haiku 5.5 — 0,18 ₽');
		expect(getIntentCostExample(claude)).toContain('на Claude Fable 5.1 — 18,00 ₽');
		const all = getIntentPage('neyroseti');
		expect(all && getIntentCostExample(all)).toContain(
			'на GPT 6 Luna — 0,18 ₽, на Claude Fable 5.1 — 18,00 ₽'
		);
	});

	it('states the agreed minimum top-up and never another amount', () => {
		expect(INTENT_FACTS.minTopUpRub).toBe(500);
		for (const page of intentPages) {
			const text = `${page.description} ${getIntentPageText(page)}`;
			const topUps = [...text.matchAll(/(?:пополнени[ея]|сумма)[^.]*?(\d[\d\s]*)\s₽/giu)].map(
				(match) => match[1].replace(/\s/g, '')
			);
			for (const amount of topUps) expect(amount, page.slug).toBe('500');
		}
	});

	it('does not promise video generation or a fixed number of free requests', () => {
		for (const page of intentPages) {
			const text = `${page.title} ${page.description} ${getIntentPageText(page)}`;
			for (const sentence of text.split(/(?<=[.!?])\s+/)) {
				if (/видео/i.test(sentence)) expect(sentence, page.slug).toMatch(/нет\.?$/);
			}
			expect(text, page.slug).not.toMatch(/\d+\s+бесплатн\S+\s+(?:запрос|сообщени|задач)/i);
			expect(text, page.slug).not.toMatch(/безлимит|неограниченн/i);
		}
	});
});

describe('intent page links and markup', () => {
	it('sends the primary button to /auth with the page UTM label', () => {
		for (const page of intentPages) {
			const url = new URL(buildIntentAuthUrl(page.slug), 'https://chat.airis.you');
			expect(url.pathname).toBe('/auth');
			expect(url.searchParams.get('utm_source')).toBe('airis');
			expect(url.searchParams.get('utm_medium')).toBe('intent_page');
			expect(url.searchParams.get('utm_campaign')).toBe(page.slug);
			expect(url.searchParams.get('src')).toMatch(/^intent_[a-z0-9_]+$/);
		}
	});

	it('links every page to all the others', () => {
		for (const page of intentPages) {
			const related = getRelatedIntentPages(page.slug).map((item) => item.slug);
			expect(related).toHaveLength(intentPages.length - 1);
			expect(related).not.toContain(page.slug);
		}
	});

	it('builds FAQPage JSON-LD that mirrors the visible FAQ', () => {
		for (const page of intentPages) {
			const data = buildFaqJsonLd(page) as {
				'@type': string;
				mainEntity: Array<{ name: string; acceptedAnswer: { text: string } }>;
			};
			expect(data['@type']).toBe('FAQPage');
			expect(data.mainEntity.map((item) => item.name)).toEqual(
				page.faq.map((item) => item.question)
			);
			expect(data.mainEntity.map((item) => item.acceptedAnswer.text)).toEqual(
				page.faq.map((item) => item.answer)
			);

			const tag = buildFaqJsonLdTag(page);
			const body = tag
				.replace(/^<script type="application\/ld\+json">/, '')
				.replace(/<\/script>$/, '');
			expect(body).not.toContain('<');
			expect(JSON.parse(body)).toEqual(data);
		}
	});

	it('recognises only its own addresses as public pages', () => {
		for (const page of intentPages) {
			expect(isIntentPageSlug(page.slug)).toBe(true);
			expect(isIntentPagePath(`/${page.slug}`)).toBe(true);
			expect(isIntentPagePath(`/${page.slug}/`)).toBe(true);
			expect(isPublicMarketingRoute(`/${page.slug}`)).toBe(true);
		}
		for (const pathname of ['/', '/auth', '/claude/extra', '/claudes', '/admin', '/c/claude']) {
			expect(isIntentPagePath(pathname), pathname).toBe(false);
		}
		expect(isPublicMarketingRoute('/auth')).toBe(false);
	});

	it('does not reuse the address of an existing route', () => {
		const taken = new Set(
			[...readdirSync('src/routes'), ...readdirSync('src/routes/(app)')].filter(
				(name) => !/[+([]/.test(name)
			)
		);
		for (const page of intentPages) expect(taken.has(page.slug), page.slug).toBe(false);
	});

	it('is listed in the sitemap and allowed in robots.txt', () => {
		const sitemap = readFileSync('static/sitemap.xml', 'utf8');
		const robots = readFileSync('static/robots.txt', 'utf8').split('\n');
		for (const pathname of intentPagePaths) {
			expect(sitemap, pathname).toContain(`<loc>https://chat.airis.you${pathname}</loc>`);
			expect(robots, pathname).toContain(`Allow: ${pathname}`);
		}
	});
});
