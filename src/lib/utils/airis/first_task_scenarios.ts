import type { SuggestionPrompt } from '$lib/utils/airis/model-types';

type Translate = (key: string) => string;

/**
 * Three everyday tasks for the empty chat. A click sends the prompt at once, so each one is
 * self-contained: the model answers usefully even when the user has nothing to paste yet.
 */
export const firstTaskScenarios = (t: Translate): SuggestionPrompt[] => [
	{
		id: 'airis-scenario-email',
		title: [t('Reply to an email'), t('I will draft a polite answer')],
		content: t(
			'Help me reply to an email. Ask me to paste the email and tell you what I want to say, then write a ready-to-send reply. If I have no email yet, show a short polite example.'
		)
	},
	{
		id: 'airis-scenario-document',
		title: [t('Understand a document'), t('Plain words and the main points')],
		content: t(
			'Help me understand a document or text. Ask me to paste it, then explain it in plain words and list the main points and anything I must do.'
		)
	},
	{
		id: 'airis-scenario-plan',
		title: [t('Make an action plan'), t('Break a task into steps')],
		content: t(
			'Help me make an action plan. Ask what I want to get done and by when, then break it into clear steps with a realistic order.'
		)
	}
];

/**
 * An empty configured list switches suggestions off, which leaves a new user with a blank
 * screen. Keep an explicit custom list, otherwise offer the everyday scenarios.
 */
export const withFirstTaskScenarios = (
	configured: SuggestionPrompt[] | null | undefined,
	t: Translate
): SuggestionPrompt[] =>
	Array.isArray(configured) && configured.length > 0 ? configured : firstTaskScenarios(t);
