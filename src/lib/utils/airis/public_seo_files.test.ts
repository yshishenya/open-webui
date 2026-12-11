import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { isPublicMarketingRoute } from './public_routes';

const readStatic = (name: string): string =>
	readFileSync(join(process.cwd(), 'static', name), 'utf-8');

const robots = readStatic('robots.txt');
const sitemap = readStatic('sitemap.xml');

const allowRules: string[] = robots
	.split('\n')
	.map((line) => line.trim())
	.filter((line) => line.startsWith('Allow:'))
	.map((line) => line.slice('Allow:'.length).trim());

const sitemapUrls: { loc: string; path: string; lastmod: string | null }[] = Array.from(
	sitemap.matchAll(/<url>([\s\S]*?)<\/url>/g)
).map((match) => {
	const body = match[1];
	const loc = /<loc>([^<]+)<\/loc>/.exec(body)?.[1] ?? '';
	const lastmod = /<lastmod>([^<]+)<\/lastmod>/.exec(body)?.[1] ?? null;
	return { loc, path: loc ? new URL(loc).pathname : '', lastmod };
});

describe('public SEO files', () => {
	it('lists sitemap urls', () => {
		expect(sitemapUrls.length).toBeGreaterThan(0);
		for (const url of sitemapUrls) {
			expect(url.loc).toMatch(/^https:\/\/chat\.airis\.you\//);
		}
	});

	it('allows every sitemap path in robots.txt (prefix match)', () => {
		for (const { path } of sitemapUrls) {
			const covered = allowRules.some((rule) => path.startsWith(rule));
			expect(covered, `${path} is not covered by an Allow rule`).toBe(true);
		}
	});

	it('includes /guide in the sitemap', () => {
		expect(sitemapUrls.map((url) => url.path)).toContain('/guide');
	});

	it('has a YYYY-MM-DD lastmod for every sitemap url', () => {
		for (const { path, lastmod } of sitemapUrls) {
			expect(lastmod, `${path} has no lastmod`).not.toBeNull();
			expect(lastmod).toMatch(/^\d{4}-\d{2}-\d{2}$/);
			expect(Number.isNaN(Date.parse(lastmod as string))).toBe(false);
		}
	});

	it('contains only public marketing routes in the sitemap', () => {
		for (const { path } of sitemapUrls) {
			expect(isPublicMarketingRoute(path), `${path} is not a public marketing route`).toBe(true);
		}
	});

	it('keeps robots.txt closed by default and does not allow private areas', () => {
		expect(robots).toMatch(/^Disallow: \/$/m);
		expect(allowRules).toContain('/_app/');
		for (const privatePath of ['/auth', '/billing', '/api']) {
			const allowed = allowRules.some((rule) => privatePath.startsWith(rule));
			expect(allowed, `${privatePath} must not be allowed`).toBe(false);
		}
	});

	// Pages load prices from the database through this public endpoint; crawlers
	// that run JavaScript need it to see them. Nothing else under /api is open.
	it('opens only the public pricing API to crawlers', () => {
		expect(allowRules.filter((rule) => rule.startsWith('/api'))).toEqual([
			'/api/v1/billing/public/'
		]);
	});
});
