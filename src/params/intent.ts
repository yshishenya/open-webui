import type { ParamMatcher } from '@sveltejs/kit';
import { isIntentPageSlug } from '$lib/utils/airis/intent_pages';

/** Only the slugs listed in the intent page data match, so app routes are never shadowed. */
export const match: ParamMatcher = (param) => isIntentPageSlug(param);
