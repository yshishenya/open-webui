import { expect, it } from 'vitest';
import { normalizeNote } from './notes';

const page = { id: 'main', title: 'Draft', content: { md: 'Current' }, revision: 2, generation: 0 };
const readPage = (stored: typeof page & { versions?: unknown }) =>
	normalizeNote({
		id: 'note', user_id: 'user', title: 'Draft', created_at: 1, updated_at: 2,
		data: { pages: [stored] }
	}).data.pages[0];

it('opens a revision-based page without a legacy versions list', () => {
	expect(readPage(page)).toEqual({ ...page, content: { md: 'Current', html: '', json: null } });
});

it('retains legacy page versions and rejects malformed history', () => {
	expect(readPage({ ...page, versions: [{ md: 'Previous' }] }).versions).toEqual([
		{ md: 'Previous', html: '', json: null }
	]);
	expect(() => readPage({ ...page, versions: [{ md: 3 }] })).toThrow('Invalid note pages');
});
