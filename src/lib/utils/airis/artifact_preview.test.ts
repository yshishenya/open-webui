// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { join } from 'node:path';
import { parse } from 'svelte/compiler';
import { tick } from 'svelte';
import { createClassComponent } from 'svelte/legacy';
import Artifacts from '$lib/components/chat/Artifacts.svelte';
import { readable, writable } from 'svelte/store';
import ts from 'typescript';
import { afterEach, expect, it, vi } from 'vitest';

const script = (path: string): ts.SourceFile => {
	const source = readFileSync(join(process.env.AIRIS_TEST_ARTIFACT_ROOT ?? '.', path), 'utf8');
	const instance = parse(source).instance;
	if (!instance) throw new Error('Missing component script');
	return ts.createSourceFile(
		'preview.ts',
		source.slice(instance.content.start, instance.content.end),
		ts.ScriptTarget.Latest,
		true
	);
};

const rig = () => {
	const parsed = script('src/lib/components/chat/Artifacts.svelte');
	const handlers = parsed.statements
		.filter(ts.isVariableStatement)
		.filter((statement) =>
			statement.declarationList.declarations.some((decl) =>
				['iframeElement', 'iframeLoadHandler', 'showFullScreen'].includes(decl.name.getText(parsed))
			)
		);
	const toast = { error: vi.fn() };
	const api = runInNewContext(
		ts.transpileModule(
			handlers.map((statement) => statement.getText(parsed)).join('\n') +
				'\n({iframeLoadHandler, showFullScreen, setFrame: value => iframeElement = value})',
			{ compilerOptions: { target: ts.ScriptTarget.ES2022 } }
		).outputText,
		{ window, URL, toast, $i18n: { t: (value: string) => value } }
	) as {
		iframeLoadHandler: () => void;
		showFullScreen: () => Promise<void>;
		setFrame: (frame: HTMLIFrameElement) => void;
	};
	return { api, toast };
};

const instances: ReturnType<typeof createClassComponent>[] = [];
afterEach(async () => {
	instances.splice(0).forEach((instance) => instance.$destroy());
	await tick();
	document.body.replaceChildren();
	vi.restoreAllMocks();
});

const mountPreview = (code?: string) => {
	const stop = vi.fn();
	const contents = writable(
		['first', 'second', 'third'].map((content) => ({ type: 'iframe', content })),
		() => stop
	);
	const instance = createClassComponent({
		component: Artifacts,
		props: { artifacts: contents, selection: code ? { code } : null },
		target: document.body,
		context: new Map([['i18n', readable({ t: (key: string) => key })]])
	});
	instances.push(instance);
	const shown = () => document.querySelector('iframe')?.getAttribute('srcdoc');
	const button = (label: string) => {
		const node = document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
		if (!node) throw new Error(`Missing ${label}`);
		return node;
	};
	return { contents, instance, shown, button, stop };
};

it('ignores detached and origin-isolated frames without trying to read their events', () => {
	const r = rig();
	const frame = document.createElement('iframe');
	r.api.setFrame(frame);
	expect(() => r.api.iframeLoadHandler()).not.toThrow();
	const denied = vi.fn(() => {
		throw new DOMException('Blocked frame access', 'SecurityError');
	});
	Object.defineProperty(frame, 'contentWindow', { value: { addEventListener: denied } });
	Object.defineProperty(frame, 'contentDocument', { value: null });
	expect(() => r.api.iframeLoadHandler()).not.toThrow();
	expect(denied).not.toHaveBeenCalled();
});

it('ignores non-element targets and preserves internal-link interception and external blocking', () => {
	const r = rig();
	const frame = document.createElement('iframe');
	document.body.append(frame);
	try {
		r.api.setFrame(frame);
		const doc = frame.contentDocument;
		const view = frame.contentWindow;
		if (!doc || !view) throw new Error('Missing fixture frame');
		const listen = vi.spyOn(view, 'addEventListener');
		r.api.iframeLoadHandler();
		const click = listen.mock.calls.find(([name]) => name === 'click')?.[1];
		if (typeof click !== 'function') throw new Error('Missing click handler');
		expect(() => click.call(view, new Event('click'))).not.toThrow();
		const push = vi.spyOn(view.history, 'pushState').mockImplementation(() => {});
		for (const [href, internal] of [
			[`${window.location.origin}/preview#section`, true],
			['https://other.test/private', false]
		] as const) {
			const link = doc.createElement('a');
			link.href = href;
			doc.body.append(link);
			const event = doc.createEvent('MouseEvents');
			event.initMouseEvent(
				'click',
				true,
				true,
				view,
				0,
				0,
				0,
				0,
				0,
				false,
				false,
				false,
				false,
				0,
				null
			);
			link.dispatchEvent(event);
			expect(event.defaultPrevented).toBe(true);
			expect(push).toHaveBeenCalledTimes(1);
			if (internal) expect(push).toHaveBeenCalledWith(null, '', '/preview#section');
		}
	} finally {
		frame.remove();
	}
});

it('registers one drag blocker rather than adding one on every hover', () => {
	const r = rig();
	const frame = document.createElement('iframe');
	document.body.append(frame);
	try {
		const view = frame.contentWindow;
		if (!view) throw new Error('Missing fixture frame');
		r.api.setFrame(frame);
		const listen = vi.spyOn(view, 'addEventListener');
		r.api.iframeLoadHandler();
		view.dispatchEvent(new Event('mouseenter'));
		view.dispatchEvent(new Event('mouseenter'));
		expect(listen.mock.calls.filter(([name]) => name === 'dragstart')).toHaveLength(1);
		const drag = new Event('dragstart', { cancelable: true });
		view.dispatchEvent(drag);
		expect(drag.defaultPrevented).toBe(true);
	} finally {
		frame.remove();
	}
});

it('opens the requested version and keeps navigation within available versions', async () => {
	const r = mountPreview('first');
	await tick();
	expect(r.shown()).toBe('first');
	expect(r.button('Previous version').disabled).toBe(true);
	r.button('Next version').click();
	await tick();
	expect(r.shown()).toBe('second');
	r.button('Previous version').click();
	await tick();
	expect(r.shown()).toBe('first');
	r.instance.$set({ selection: { code: 'third' } });
	await tick();
	expect(r.shown()).toBe('third');
	expect(r.button('Next version').disabled).toBe(true);
	r.instance.$destroy();
	instances.splice(instances.indexOf(r.instance), 1);
	expect(r.stop).toHaveBeenCalledOnce();
});

it('clamps selection when history shrinks and shows the empty tab when no artifacts remain', async () => {
	const r = mountPreview();
	await tick();
	expect(r.shown()).toBe('third');
	r.contents.set([{ type: 'iframe', content: 'remaining' }]);
	await tick();
	expect(r.shown()).toBe('remaining');
	expect(r.button('Previous version').disabled).toBe(true);
	r.contents.set([]);
	await tick();
	expect(document.querySelector('iframe, button')).toBeNull();
	expect(document.body.textContent).toContain('No HTML, CSS, or JavaScript content found.');
});

it.each(['requestFullscreen', 'webkitRequestFullscreen', 'msRequestFullscreen'])(
	'preserves the %s receiver and contains fullscreen refusal',
	async (method) => {
		const r = rig();
		const frame = document.createElement('iframe');
		const invoke = vi.fn(function (this: HTMLIFrameElement): void {
			expect(this).toBe(frame);
		});
		Object.defineProperty(frame, method, { value: invoke, configurable: true });
		r.api.setFrame(frame);
		await r.api.showFullScreen();
		expect(invoke).toHaveBeenCalledTimes(1);
		invoke.mockImplementation(() => {
			throw new Error('Fullscreen refused');
		});
		await expect(Promise.resolve().then(() => r.api.showFullScreen())).resolves.toBeUndefined();
		expect(r.toast.error).toHaveBeenCalledTimes(1);
		invoke.mockImplementation(() => Promise.reject(new Error('Async fullscreen refusal')));
		await expect(Promise.resolve().then(() => r.api.showFullScreen())).resolves.toBeUndefined();
		expect(r.toast.error).toHaveBeenCalledTimes(2);
	}
);

it('does not put artifact code into preview or subscription logs', async () => {
	const log = vi.spyOn(console, 'log');
	const r = mountPreview();
	const code = 'Private artifact words';
	r.contents.set([{ type: 'iframe', content: code }]);
	await tick();
	expect(r.shown()).toBe(code);
	const parsed = script('src/lib/components/chat/Messages/ContentRenderer.svelte');
	const preview = parsed.statements
		.filter(ts.isVariableStatement)
		.flatMap((statement) => [...statement.declarationList.declarations])
		.find((declaration) => declaration.name.getText(parsed) === 'previewHandler');
	if (!preview) throw new Error('Missing preview handler');
	const onOpenArtifacts = vi.fn();
	const invoke = runInNewContext(
		ts.transpileModule(`const ${preview.getText(parsed)}; previewHandler;`, {
			compilerOptions: { target: ts.ScriptTarget.ES2022 }
		}).outputText,
		{ onOpenArtifacts, console, showEmbeds: { set: vi.fn() } }
	) as (value: string) => Promise<void>;
	await invoke(code);
	expect(onOpenArtifacts).toHaveBeenCalledWith(code);
	expect(JSON.stringify(log.mock.calls)).not.toContain(code);
});

it('keeps fragment navigation inside srcdoc and contains refused path history', () => {
	const r = rig();
	const frame = document.createElement('iframe');
	document.body.append(frame);
	try {
		r.api.setFrame(frame);
		const doc = frame.contentDocument;
		const view = frame.contentWindow;
		if (!doc || !view) throw new Error('Missing fixture frame');
		const push = vi.spyOn(view.history, 'pushState').mockImplementation(() => {});
		r.api.iframeLoadHandler();
		const link = doc.createElement('a');
		link.href = '#section';
		doc.body.append(link);
		const click = (): void => {
			const event = doc.createEvent('MouseEvents');
			event.initMouseEvent(
				'click',
				true,
				true,
				view,
				0,
				0,
				0,
				0,
				0,
				false,
				false,
				false,
				false,
				0,
				null
			);
			link.dispatchEvent(event);
			expect(event.defaultPrevented).toBe(true);
		};
		click();
		expect(view.location.hash).toBe('#section');
		expect(push).not.toHaveBeenCalled();
		push.mockImplementation(() => {
			throw new DOMException('Srcdoc cannot rewrite its URL', 'SecurityError');
		});
		link.href = '/refused';
		click();
		expect(r.toast.error).toHaveBeenCalledTimes(1);
		link.href = 'http://[';
		click();
		expect(r.toast.error).toHaveBeenCalledTimes(2);
	} finally {
		frame.remove();
	}
});
