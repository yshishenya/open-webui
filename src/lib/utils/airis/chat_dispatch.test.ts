// @vitest-environment node
import { expect, it } from 'vitest';
import { validDispatchReceipt } from './chat_dispatch';

it.each([
	[{ queued: true }, true],
	[{ task_ids: ['r'] }, true],
	[{ run_ids: ['r'] }, true],
	[{ task_ids: ['r'], run_ids: ['r'] }, true],
	[{ task_ids: ['old'], run_ids: ['other'] }, false],
	[{ queued: true, run_ids: ['r'] }, false],
	[{ queued: false }, false],
	[{ run_ids: [] }, false],
	[{ task_ids: [' '] }, false]
] as const)('validates dispatch receipt %j', (fields, accepted) => {
	expect(validDispatchReceipt({ status: true, chat_id: 'chat', ...fields })).toBe(accepted);
});
