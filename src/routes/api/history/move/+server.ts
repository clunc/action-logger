import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { HistoryConflict, moveCompletion } from '$lib/server/historyStore';
import { now } from '$lib/date';

export const PATCH: RequestHandler = async ({ request }) => {
	const { source, day, timestamp, timeZone } = await request.json().catch(() => null) ?? {};
	if (!source || typeof source.task !== 'string' || typeof source.timestamp !== 'string' ||
		!Number.isInteger(source.subtaskNumber) || source.subtaskNumber < 1 || typeof day !== 'string' ||
		!/^\d{4}-\d{2}-\d{2}$/.test(day) || typeof timestamp !== 'string' || !Number.isFinite(Date.parse(timestamp)) ||
		typeof timeZone !== 'string') return json({ error: 'Invalid completion or date.' }, { status: 400 });
	try {
		const calendar = new Intl.DateTimeFormat('sv-SE', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
		if (day > calendar.format(now()) || calendar.format(new Date(timestamp)) !== day) {
			return json({ error: 'Choose today or an earlier date.' }, { status: 400 });
		}
	} catch { return json({ error: 'Invalid time zone.' }, { status: 400 }); }
	try {
		return json({ history: await moveCompletion(source, day, timestamp) });
	} catch (error) {
		if (error instanceof HistoryConflict) return json({ error: error.message }, { status: 409 });
		throw error;
	}
};
