import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInstance } from 'i18next';
import { describe, expect, it } from 'vitest';

import fallback from '$lib/data/public-pricing-strings.ru.json';
import { publicPricingLocale, publicPricingT } from './public_pricing_i18n';

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8');

const ruDictionary: Record<string, string> = JSON.parse(
	read('src/lib/i18n/locales/ru-RU/translation.json')
);
const fallbackStrings: Record<string, string> = fallback;

const usedKeys = (source: string): string[] => {
	const unescape = (value: string): string => value.replace(/\\'/g, "'");
	const keys = [...source.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'/g)].map((match) => match[1]);
	const labels = [...source.matchAll(/label:\s*'((?:[^'\\]|\\.)*)'/g)].map((match) => match[1]);
	return [...keys, ...labels].map(unescape);
};

describe('public pricing translations before i18n is ready', () => {
	const notReady = createInstance();

	it('uses Russian labels and formats', () => {
		const t = publicPricingT(notReady);
		expect(t('Model')).toBe('Модель');
		expect(t('Show all models ({{count}})', { count: 18 })).toBe('Показать все модели (18)');
		expect(publicPricingLocale(notReady)).toBe('ru-RU');
	});

	it('returns the key for an unknown string instead of an empty label', () => {
		expect(publicPricingT(notReady)('Unknown label')).toBe('Unknown label');
	});

	it('matches the main Russian dictionary', () => {
		for (const [key, value] of Object.entries(fallbackStrings)) {
			expect(ruDictionary[key], key).toBe(value);
		}
	});

	it('covers every label of the pricing widgets', () => {
		for (const file of ['RatesTable', 'Estimator']) {
			const keys = usedKeys(read(`src/lib/components/pricing/${file}.svelte`));
			expect(keys.length).toBeGreaterThan(10);
			for (const key of keys) {
				expect(fallbackStrings[key], `${file}: ${key}`).toBeTruthy();
			}
		}
	});
});

describe('public pricing translations after i18n is ready', () => {
	it('follows the loaded language', async () => {
		const ready = createInstance();
		await ready.init({
			lng: 'en-US',
			resources: { 'en-US': { translation: { Model: 'Model name' } } },
			keySeparator: false,
			nsSeparator: false
		});

		expect(publicPricingT(ready)('Model')).toBe('Model name');
		expect(publicPricingLocale(ready)).toBe('en-US');
	});
});
