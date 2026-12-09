// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const source = readFileSync(fileURLToPath(new URL('./Chat.svelte', import.meta.url)), 'utf8');
const script = source.slice(source.indexOf('>') + 1, source.indexOf('</script>'));
const runtime = ts.transpileModule(script, {
	compilerOptions: { target: ts.ScriptTarget.ES2022 }
}).outputText;

describe('Chat runtime state', () => {
	it('initializes pending OAuth tools at runtime', () => {
		expect(runtime).toContain('let pendingOAuthTools = [];');
	});

	it('keeps queued requests in the shared per-chat store across navigation and submission', () => {
		expect(script).toContain('chatRequestQueues.update(');
		expect(script).toContain(
			'[$chatId]: [...(q[$chatId] ?? []), { id: uuidv4(), prompt: userPrompt'
		);
		expect(script).not.toContain('messageQueue.length');
		expect(script).not.toContain('...messageQueue');
		expect(script).not.toContain('messageQueue = []');
	});

	it('displays the combined backend and current-chat queue size in the status badge', () => {
		const projection = runtime.match(/^\$:\s*messageQueue = \[[\s\S]*?^\];/m)?.[0];
		if (!projection) throw new Error('Missing reactive message queue');
		const context = {
			backendQueue: [{ id: 'server', content: 'pending' }],
			$chatRequestQueues: { chat: [{ id: 'local' }], other: [{ id: 'elsewhere' }] },
			$chatId: 'chat',
			messageQueue: [] as { id: string }[]
		};
		runInNewContext(projection, context);
		expect(context.messageQueue.map(({ id }) => id)).toEqual(['server', 'local']);
		context.$chatId = 'empty';
		runInNewContext(projection, context);
		expect(context.messageQueue.map(({ id }) => id)).toEqual(['server']);
		expect(source).toMatch(/<ChatStatus\s+[^>]*?queuedCount=\{messageQueue\.length\}/);
	});
});
