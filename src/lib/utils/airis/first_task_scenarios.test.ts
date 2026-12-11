import { describe, expect, it } from 'vitest';

import { firstTaskScenarios, withFirstTaskScenarios } from './first_task_scenarios';

const t = (key: string): string => key;

describe('first task scenarios', () => {
	it('offers three self-contained everyday tasks', () => {
		const scenarios = firstTaskScenarios(t);
		expect(scenarios).toHaveLength(3);
		expect(new Set(scenarios.map((scenario) => scenario.id)).size).toBe(3);
		for (const scenario of scenarios) {
			expect(scenario.content.trim().length).toBeGreaterThan(40);
			expect(Array.isArray(scenario.title) && scenario.title.every((part) => part.length > 0)).toBe(
				true
			);
		}
	});

	it.each([[null], [undefined], [[]]])(
		'fills an empty or missing list so a new user never sees a blank screen (%j)',
		(configured) => {
			expect(withFirstTaskScenarios(configured, t)).toEqual(firstTaskScenarios(t));
		}
	);

	it('keeps a custom list set by an administrator', () => {
		const custom = [{ content: 'Custom prompt', title: ['Custom', 'prompt'] }];
		expect(withFirstTaskScenarios(custom, t)).toBe(custom);
	});
});
