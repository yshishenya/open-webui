// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { repairVisualizationHtml } from './frame';

it('preserves a complete document and strips only the surrounding Markdown fence', () => {
	const html =
		'<!DOCTYPE html><html><head><style>p { color: blue }</style></head><body><p>Count</p><script>const count = 2;</script></body></html>';
	expect(repairVisualizationHtml('```html\n' + html + '\n```')).toBe(html);
});

it('repairs inline scripts in document order without touching the host document', () => {
	const html = [
		'<html><head><style>p { color: blue }</style><SCRIPT data-label="a > b">',
		'```js',
		'const count = 2;',
		'```',
		'</SCRIPT></head>',
		'<body><p>Count</p><script>',
		'```javascript',
		'const total = count + 1;',
		'```',
		'</script></body></html>'
	].join('\n');
	const before = document.documentElement.outerHTML;
	const result = new DOMParser().parseFromString(repairVisualizationHtml(html), 'text/html');
	expect(Array.from(result.scripts, (node) => node.textContent)).toEqual([
		'const count = 2;',
		'const total = count + 1;'
	]);
	expect(result.head.querySelector('script')?.dataset.label).toBe('a > b');
	expect(result.head.querySelector('style')?.textContent).toBe('p { color: blue }');
	expect(result.body.querySelector('p')?.textContent).toBe('Count');
	expect(document.documentElement.outerHTML).toBe(before);
});
