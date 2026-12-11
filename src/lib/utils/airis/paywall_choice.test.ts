import { describe, expect, it } from 'vitest';

import type { LeadMagnetInfo } from '$lib/apis/billing';
import { isFreeAccessModel, resolvePaywallChoice, type PaywallModel } from './paywall_choice';

const PAID: PaywallModel = { id: 'gpt-5', name: 'GPT 5', info: { meta: {} } };
const FREE: PaywallModel = {
	id: 'gpt-6-luna',
	name: 'GPT 6 Luna',
	info: { meta: { lead_magnet: { enabled: true } } }
};

const limit = (remaining: { input: number; output: number }, enabled = true): LeadMagnetInfo => ({
	enabled,
	cycle_start: 1_790_000_000,
	cycle_end: 1_792_592_000,
	usage: { tokens_input: 0, tokens_output: 0, images: 0, tts_seconds: 0, stt_seconds: 0 },
	quotas: { tokens_input: 1000, tokens_output: 1000, images: 0, tts_seconds: 0, stt_seconds: 0 },
	remaining: {
		tokens_input: remaining.input,
		tokens_output: remaining.output,
		images: 0,
		tts_seconds: 0,
		stt_seconds: 0
	},
	config_version: 1
});

describe('resolvePaywallChoice', () => {
	it('offers the free model when the model is paid and a free limit is left', () => {
		expect(
			resolvePaywallChoice({
				blockedModelId: 'gpt-5',
				models: [PAID, FREE],
				freeInfo: limit({ input: 500, output: 500 })
			})
		).toEqual({
			state: 'choice',
			freeModelId: 'gpt-6-luna',
			freeModelName: 'GPT 6 Luna',
			freeResetAt: null
		});
	});

	it.each([
		['input is used up', { input: 0, output: 500 }],
		['output is used up', { input: 500, output: 0 }],
		['both are used up', { input: 0, output: 0 }]
	])('only asks for payment when the paid model is blocked and %s', (_name, remaining) => {
		expect(
			resolvePaywallChoice({
				blockedModelId: 'gpt-5',
				models: [PAID, FREE],
				freeInfo: limit(remaining)
			})
		).toEqual({
			state: 'paid_no_free_limit',
			freeModelId: null,
			freeModelName: null,
			freeResetAt: 1_792_592_000
		});
	});

	it('does not offer a free button when the free limit could not be loaded', () => {
		const result = resolvePaywallChoice({
			blockedModelId: 'gpt-5',
			models: [PAID, FREE],
			freeInfo: null
		});
		expect(result.state).toBe('paid_no_free_limit');
		expect(result.freeModelId).toBeNull();
		expect(result.freeResetAt).toBeNull();
	});

	it('does not offer a free button when the free program is switched off', () => {
		const result = resolvePaywallChoice({
			blockedModelId: 'gpt-5',
			models: [PAID, FREE],
			freeInfo: limit({ input: 500, output: 500 }, false)
		});
		expect(result.state).toBe('paid_no_free_limit');
		expect(result.freeResetAt).toBeNull();
	});

	it('says the free limit is over when the free model itself was blocked', () => {
		expect(
			resolvePaywallChoice({
				blockedModelId: 'gpt-6-luna',
				models: [PAID, FREE],
				freeInfo: limit({ input: 0, output: 0 })
			})
		).toEqual({
			state: 'free_limit_over',
			freeModelId: null,
			freeModelName: null,
			freeResetAt: 1_792_592_000
		});
	});

	it('never offers to switch to the same free model that was blocked', () => {
		const result = resolvePaywallChoice({
			blockedModelId: 'gpt-6-luna',
			models: [FREE],
			freeInfo: limit({ input: 500, output: 500 })
		});
		expect(result.state).toBe('free_limit_over');
		expect(result.freeModelId).toBeNull();
	});

	it('only asks for payment, without claiming the limit is over, when no free model is available', () => {
		expect(
			resolvePaywallChoice({
				blockedModelId: 'gpt-5',
				models: [PAID],
				freeInfo: limit({ input: 500, output: 500 })
			})
		).toEqual({ state: 'paid_only', freeModelId: null, freeModelName: null, freeResetAt: null });
	});

	it('ignores hidden free models', () => {
		const hidden: PaywallModel = {
			id: 'gpt-5.6-luna',
			info: { meta: { lead_magnet: { enabled: true }, hidden: true } }
		};
		expect(
			resolvePaywallChoice({
				blockedModelId: 'gpt-5',
				models: [PAID, hidden],
				freeInfo: limit({ input: 500, output: 500 })
			}).state
		).toBe('paid_only');
	});

	it('falls back to the model id when the free model has no display name', () => {
		const unnamed: PaywallModel = { id: 'free-x', info: { meta: { lead_magnet: true } } };
		expect(
			resolvePaywallChoice({
				blockedModelId: 'gpt-5',
				models: [PAID, unnamed],
				freeInfo: limit({ input: 1, output: 1 })
			}).freeModelName
		).toBe('free-x');
	});

	it('treats an unknown blocked model as paid', () => {
		expect(
			resolvePaywallChoice({
				blockedModelId: null,
				models: [FREE],
				freeInfo: limit({ input: 500, output: 500 })
			}).state
		).toBe('choice');
	});
});

describe('isFreeAccessModel', () => {
	it('recognises only models marked for free access', () => {
		expect(isFreeAccessModel(FREE)).toBe(true);
		expect(isFreeAccessModel(PAID)).toBe(false);
		expect(isFreeAccessModel(null)).toBe(false);
	});
});
