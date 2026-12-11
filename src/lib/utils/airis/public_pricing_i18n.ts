import type { i18n as I18n } from 'i18next';

import strings from '$lib/data/public-pricing-strings.ru.json';
import { getI18nLocale } from './i18n_locale';

type Vars = Record<string, string | number>;
type I18nState = Pick<I18n, 'isInitialized' | 't' | 'resolvedLanguage' | 'language'>;

export type PublicPricingT = (key: string, vars?: Vars) => string;

const RU_STRINGS: Record<string, string> = strings;
const FALLBACK_LOCALE = 'ru-RU';

const fill = (template: string, vars: Vars = {}): string =>
	template.replace(/\{\{\s*(\w+)\s*\}\}/g, (placeholder: string, name: string) =>
		name in vars ? String(vars[name]) : placeholder
	);

/**
 * Translator for the public pricing widgets.
 *
 * The UI language loads in the browser after the backend config arrives, so
 * prerendered HTML and the first paint have no translations yet. Public pages
 * are written in Russian, so until i18n is ready the widgets use the Russian
 * strings from the main dictionary (kept in sync by a test) instead of empty
 * labels.
 */
export const publicPricingT =
	(i18n: I18nState): PublicPricingT =>
	(key, vars) =>
		i18n.isInitialized ? String(i18n.t(key, vars)) : fill(RU_STRINGS[key] ?? key, vars);

/** Number and date locale matching {@link publicPricingT}. */
export const publicPricingLocale = (i18n: I18nState): string =>
	i18n.isInitialized ? getI18nLocale(i18n) : FALLBACK_LOCALE;
