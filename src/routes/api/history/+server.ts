import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { readHistory, replaceHistory, appendHistory, updateHistory, saveAction, HistoryConflict } from '$lib/server/historyStore';
import type { HistoryEntry } from '$lib/types';

const toHistoryArray = (payload: unknown): HistoryEntry[] => {
	if (!payload) return [];
	if (Array.isArray(payload)) return payload as HistoryEntry[];
	if (typeof payload === 'object') return [payload as HistoryEntry];
	return [];
};

const toCriteriaArray = (payload: unknown): Partial<HistoryEntry>[] => {
	if (!payload) return [];
	if (Array.isArray(payload)) return payload as Partial<HistoryEntry>[];
	if (typeof payload === 'object') return [payload as Partial<HistoryEntry>];
	return [];
};

const hasCriteria = (crit: Partial<HistoryEntry>) =>
	crit.taskId !== undefined ||
	crit.task !== undefined ||
	crit.subtaskNumber !== undefined ||
	crit.timestamp !== undefined ||
	crit.occurrenceDate !== undefined ||
	crit.status !== undefined;

const matches = (entry: HistoryEntry, crit: Partial<HistoryEntry>) =>
	(crit.taskId === undefined || entry.taskId === crit.taskId) &&
	(crit.task === undefined || entry.task === crit.task) &&
	(crit.subtaskNumber === undefined || entry.subtaskNumber === crit.subtaskNumber) &&
	(crit.timestamp === undefined || entry.timestamp === crit.timestamp) &&
	(crit.occurrenceDate === undefined || entry.occurrenceDate === crit.occurrenceDate) &&
	(crit.status === undefined || entry.status === crit.status) &&
	(crit.isExtra === undefined || Boolean(entry.isExtra) === crit.isExtra) &&
	(crit.recordedAt === undefined || (entry.recordedAt ?? null) === crit.recordedAt);

export const GET: RequestHandler = async () => {
	const history = await readHistory();
	return json({ history });
};

export const PUT: RequestHandler = async ({ request }) => {
	const body = (await request.json().catch(() => [])) as unknown;
	const entries =
		(body as any)?.entries && Array.isArray((body as any).entries)
			? ((body as any).entries as HistoryEntry[])
			: toHistoryArray(body);
	await replaceHistory(entries);
	return json({ ok: true, count: entries.length });
};

export const POST: RequestHandler = async ({ request }) => {
	const body = (await request.json().catch(() => [])) as unknown;
	const entries =
		(body as any)?.entries && Array.isArray((body as any).entries)
			? ((body as any).entries as HistoryEntry[])
			: toHistoryArray(body);
	if (!entries.length) return json({ ok: false, message: 'No entries provided' }, { status: 400 });
	try { await appendHistory(entries); } catch (error) {
		if (error instanceof HistoryConflict) return json({ error: error.message }, { status: 409 });
		throw error;
	}
	return json({ ok: true, count: entries.length });
};

// Compare and replace only the selected day's regular status. Extras are independent events.
export const PATCH: RequestHandler = async ({ request }) => {
	const payload = await request.json().catch(() => null);
	const entry = payload?.entry;
	const previous = payload?.previousTimestamp;
	if (!entry || typeof entry.task !== 'string' || typeof entry.taskId !== 'string' ||
		!Number.isInteger(entry.subtaskNumber) || entry.subtaskNumber < 1 ||
		!Number.isInteger(entry.durationSeconds) || entry.durationSeconds < 0 ||
		!['done','skipped','in-progress'].includes(entry.status) ||
		typeof entry.timestamp !== 'string' || !Number.isFinite(Date.parse(entry.timestamp)) ||
		typeof entry.occurrenceDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(entry.occurrenceDate) ||
		!Number.isFinite(Date.parse(entry.occurrenceDate)) ||
		new Date(entry.occurrenceDate).toISOString().slice(0, 10) !== entry.occurrenceDate ||
		(entry.recordedAt != null && (typeof entry.recordedAt !== 'string' || !Number.isFinite(Date.parse(entry.recordedAt)))) ||
		(entry.isExtra !== undefined && typeof entry.isExtra !== 'boolean') ||
		(entry.isExtra && (entry.status !== 'done' || !entry.recordedAt)) ||
		(previous !== null && typeof previous !== 'string')) {
		return json({ error: 'Invalid action entry' }, { status: 400 });
	}
	try {
		const history = await saveAction(entry, previous);
		return json({ history });
	} catch (error) {
		if (error instanceof HistoryConflict) return json({ error: error.message || 'Action changed in another session. Review it and try again.' }, { status: 409 });
		throw error;
	}
};

export const DELETE: RequestHandler = async ({ request }) => {
	const body = (await request.json().catch(() => [])) as unknown;
	const entry = (body as any)?.entry;
	const entries = (body as any)?.entries;
	const criteriaPayload = entry ?? entries ?? body;
	const criteriaList = toCriteriaArray(criteriaPayload).filter(hasCriteria);
	if (!criteriaList.length) {
		return json({ ok: false, message: 'No delete criteria provided' }, { status: 400 });
	}

	let removed = 0;
	const history = await updateHistory(all => {
		const retained = all.filter(entry => !criteriaList.some(crit => matches(entry, crit)));
		removed = all.length - retained.length;
		return retained;
	});
	return json({ ok: true, removed, history });
};
