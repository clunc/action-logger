// @vitest-environment node
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { HistoryEntry } from '../types';

let scratch: string;
let store: typeof import('./historyStore');

beforeAll(async () => {
	scratch = await mkdtemp(path.join(tmpdir(), 'action-history-test-'));
	vi.stubEnv('DATA_DIR', scratch);
	vi.doMock('$lib/env', () => ({ DEFAULT_DATA_DIR: scratch, FALLBACK_DATA_DIR: scratch }));
	store = await import('./historyStore');
});
afterAll(async () => {
	vi.unstubAllEnvs();
	vi.doUnmock('$lib/env');
	await rm(scratch, { recursive: true, force: true });
});

const entry: HistoryEntry = {
	taskId: 'oneoff-11', task: 'Return parcel', subtaskNumber: 1, durationSeconds: 150,
	timestamp: '2026-04-08T22:04:00.000Z', occurrenceDate: '2026-04-09', status: 'done'
};
const day = '2026-04-08';
const timestamp = '2026-04-07T22:04:00.000Z';

it('moves a one-off across midnight exactly once and preserves its timer and recording time', async () => {
	await store.replaceHistory([entry]);
	await expect(store.saveAction({ ...entry, occurrenceDate: day, timestamp }, null)).rejects.toThrow(/already has an entry/);
	const history = await store.moveCompletion(entry, day, timestamp);
	expect(history).toHaveLength(1);
	expect(history[0]).toMatchObject({ occurrenceDate: day, timestamp, durationSeconds: 150, recordedAt: entry.timestamp });
	expect(await store.moveCompletion(entry, day, timestamp)).toEqual(history);
});

it('leaves both dates intact when the destination already has regular work', async () => {
	const source = { ...entry, taskId: 'routine' };
	const target = { ...source, occurrenceDate: day, timestamp, status: 'skipped' as const };
	await store.replaceHistory([source, target]);
	const before = await store.readHistory();
	await expect(store.moveCompletion(source, day, timestamp)).rejects.toThrow(/already an entry/);
	expect(await store.readHistory()).toEqual(before);
});
