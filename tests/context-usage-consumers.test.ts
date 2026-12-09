// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { expect, it } from 'vitest';
import { mount, unmount } from 'svelte';
import { readable } from 'svelte/store';
import { createInstance } from 'i18next';
import StatusDetails from '$lib/components/chat/StatusDetails.svelte';
import type { ContextUsage } from '../src/lib/utils/airis/frontend-contracts';

const chat = readFileSync('src/lib/components/chat/Chat.svelte', 'utf8');
const input = readFileSync('src/lib/components/chat/MessageInput.svelte', 'utf8');
function declaration(component: string, name: string): string {
	const script = component.split('<script lang="ts">')[1].split('</script>')[0];
	const source = ts.createSourceFile('consumer.ts', script, ts.ScriptTarget.Latest);
	const node = source.statements
		.filter(ts.isVariableStatement)
		.flatMap((statement) => Array.from(statement.declarationList.declarations))
		.find((item) => item.name.getText(source) === name);
	if (!node) throw new Error(`Missing ${name}`);
	return `const ${node.getText(source)};`;
}
function javascript(source: string): string {
	return ts.transpileModule(source, {
		compilerOptions: { target: ts.ScriptTarget.ES2022 }
	}).outputText;
}

it('preserves unknown limits, local estimates and known server usage without NaN', () => {
	const thresholdAssignment = chat.match(/\$:\s*(contextThreshold\s*=[\s\S]*?;)/)?.[1];
	if (!thresholdAssignment) throw new Error('Missing reactive context threshold');
	const run = new Function(
		'threshold',
		'enabled',
		'serverContextUsage',
		javascript(`
		const history = { currentId: 'message' };
		const contextCompactionEnabled = enabled;
		const getContextThreshold = () => threshold;
		const atSelectedModel = null, selectedModels = [], $models = [], params = {};
		const ${thresholdAssignment}
		const estimateRequestTokens = () => 512;
		const getContextBreakdown = () => null;
		const createMessagesList = () => [{ id: 'message' }];
		${declaration(chat, 'getContextUsage')}
		${declaration(input, 'getLocalContextUsage')}
		return [getContextUsage(history, '', contextThreshold, null), getLocalContextUsage(history, '')];
		`)
	) as (
		threshold: number | null,
		enabled: boolean,
		server: ContextUsage | null
	) => [ContextUsage, ContextUsage];
	for (const threshold of [null, 0, -1, 1000]) {
		const [main, local] = run(threshold, true, null);
		expect(main.tokens).toBe(512);
		expect(main.percent).toBe(threshold === 1000 ? 51 : null);
		expect(local).toMatchObject({
			tokens: 512,
			estimated_tokens: 512,
			threshold: null,
			percent: null,
			source: 'estimated'
		});
	}
	const server: ContextUsage = {
		tokens: 500,
		estimated_tokens: 500,
		threshold: 1000,
		percent: 50,
		source: 'estimated'
	};
	expect(run(null, true, server)[0].percent).toBe(51);
	expect(run(1000, false, server)[0].percent).toBeNull();
});

it.each([
	[null, null, '500 tokens', 100],
	[0, null, '500 tokens', 100],
	[-1, null, '500 tokens', 100],
	[1000, 50, '500/1k', 50],
	[1000, 150, '500/1k', 100],
	[1000, null, '500/1k', 0]
] as const)('renders a limit of %s and usage of %s', async (threshold, percent, label, width) => {
	const i18n = createInstance();
	await i18n.init({ lng: 'en', resources: {}, initImmediate: false });
	const target = document.createElement('div');
	const component = mount(StatusDetails, {
		target,
		context: new Map([['i18n', readable(i18n)]]),
		props: { contextUsage: { tokens: 500, threshold, percent, breakdown: { conversation: 500 } } }
	});
	try {
		expect(target.textContent).toContain(label);
		if (threshold && threshold > 0) expect(target.textContent).toContain(`${percent ?? 0}% used`);
		else expect(target.textContent).not.toContain('% used');
		expect(target.querySelector<HTMLElement>('[style*="width"]')?.style.width).toBe(`${width}%`);
	} finally {
		await unmount(component);
	}
});
