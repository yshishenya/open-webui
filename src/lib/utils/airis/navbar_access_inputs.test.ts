import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { parse } from 'svelte/compiler';
import ts from 'typescript';
import { canUseTemporaryChats } from '$lib/utils/settings-access';
import { expect, it, vi } from 'vitest';

const root = process.env.AIRIS_TEST_ARTIFACT_ROOT ?? '.';
const source = readFileSync(join(root, 'src/lib/components/chat/Navbar.svelte'), 'utf8');
const instance = parse(source).instance;
if (!instance) throw new Error('Missing Navbar script');
const script = ts.createSourceFile(
	'navbar.ts',
	source.slice(instance.content.start, instance.content.end),
	ts.ScriptTarget.Latest,
	true
);
const declaration = script.statements
	.filter(ts.isVariableStatement)
	.flatMap((statement) => [...statement.declarationList.declarations])
	.find((node) => node.name.getText(script) === 'getDismissedBannerIds');
if (!declaration) throw new Error('Missing persisted banner reader');

it('keeps only string banner IDs and tolerates invalid or unavailable persisted state', () => {
	for (const [value, expected] of [
		[null, []],
		['[]', []],
		['["first","second"]', ['first', 'second']],
		['["first",null,2,{},"second"]', ['first', 'second']],
		['null', []],
		['{}', []],
		['2', []],
		['"first"', []],
		['[', []]
	] as const) {
		const read = runInNewContext(
			ts.transpileModule(`const ${declaration.getText(script)}; getDismissedBannerIds;`, {})
				.outputText,
			{ localStorage: { getItem: () => value } }
		) as () => string[];
		expect(read()).toEqual(expected);
		expect(() => [...read()]).not.toThrow();
	}
	const read = runInNewContext(
		ts.transpileModule(`const ${declaration.getText(script)}; getDismissedBannerIds;`, {})
			.outputText,
		{
			localStorage: {
				getItem: (): never => {
					throw new Error('Storage denied');
				}
			}
		}
	) as () => string[];
	expect(read()).toEqual([]);
});

it.each([
	// Explicit choices override the URL, which in turn overrides the default.
	[false, 'true', true, true, false, false],
	[true, 'false', false, true, false, true],
	[undefined, 'false', true, true, false, false],
	[undefined, 'true', false, true, false, true],
	[undefined, '', true, true, false, true],
	[undefined, '', false, true, false, false],
	[true, 'true', true, false, false, false],
	[false, 'false', false, true, true, true]
] as const)(
	'initializes temporary chat with choice %s, URL %s, default %s, allowed %s and enforced %s',
	(temporary, param, defaultEnabled, allowed, enforced, expected) => {
		const chat = readFileSync(join(root, 'src/lib/components/chat/Chat.svelte'), 'utf8');
		const start = chat.indexOf(
			"const param = searchParams.get('temporary-chat')",
			chat.indexOf('const initNewChat')
		);
		const end = chat.indexOf('const availableModels', start);
		const policy = chat.match(/const isTemporaryEnforced = [\s\S]*?;/)?.[0];
		if (!policy || start < 0 || end < start) throw new Error('Missing temporary initialization');
		const set = vi.fn();
		runInNewContext(policy + chat.slice(start, end), {
			temporary,
			searchParams: new URLSearchParams(param ? { 'temporary-chat': param } : {}),
			$user: {
				role: 'user',
				permissions: { chat: { temporary: allowed, temporary_enforced: enforced } }
			},
			$config: {},
			$settings: { temporaryChatByDefault: defaultEnabled },
			canUseTemporaryChats,
			temporaryChat: { set }
		});
		expect(set).toHaveBeenCalledOnce();
		expect(set).toHaveBeenCalledWith(expected);
	}
);

it('closes a dismissible banner for the session when persisting it is denied', () => {
	const start = source.indexOf('on:dismiss={') + 'on:dismiss={'.length;
	const end = source.indexOf('}}', start);
	if (start < 'on:dismiss={'.length || end < start) throw new Error('Missing dismiss handler');
	const dismiss = source.slice(start, end + 1);
	const invoke = runInNewContext(
		ts.transpileModule(
			`let closedBannerIds=[];const dismiss=${dismiss};({dismiss,closed:()=>closedBannerIds});`,
			{}
		).outputText,
		{
			banner: { dismissible: true },
			$banners: [{ id: 'welcome' }],
			getDismissedBannerIds: (): string[] => [],
			console: { warn: (): void => {} },
			localStorage: {
				setItem: (): never => {
					throw new Error('Storage denied');
				}
			}
		}
	) as { dismiss: (event: { detail: string }) => void; closed: () => string[] };
	expect(() => invoke.dismiss({ detail: 'welcome' })).not.toThrow();
	expect(invoke.closed()).toEqual(['welcome']);
});
