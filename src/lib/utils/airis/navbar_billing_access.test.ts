import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const navbar = readFileSync(
	resolve(process.cwd(), 'src/lib/components/chat/Navbar.svelte'),
	'utf8'
);

describe('chat navbar wallet access', () => {
	it('renders the wallet control in both header layouts', () => {
		expect(navbar.match(/<HeaderBillingAccess\b/g)?.length).toBe(2);
	});

	// Phones are ~40% of visitors; hiding the control below `sm` left them with no
	// visible way to reach the wallet from a chat.
	it('does not hide the wallet control on phones', () => {
		const usages = navbar.match(/<HeaderBillingAccess\b[^>]*>/g) ?? [];
		for (const usage of usages) {
			expect(usage).not.toMatch(/\bhidden\b/);
		}
	});
});
