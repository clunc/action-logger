import { text } from '@sveltejs/kit';
import { readHistory } from '$lib/server/historyStore';
import type { RequestHandler } from './$types';

import type { HistoryEntry } from '$lib/types';

function toCsv(rows: HistoryEntry[]) {
	const columns = ['task', 'subtaskNumber', 'durationSeconds', 'timestamp', 'occurrenceDate', 'recordedAt', 'isExtra'] as const;
	const escape = (value: unknown) => {
		const field = String(value ?? '');
		return /[",\r\n]/.test(field) ? '"' + field.replaceAll('"', '""') + '"' : field;
	};
	return [columns.join(','), ...rows.map(row => columns.map(key => escape(row[key])).join(','))].join('\n');
}

export const GET: RequestHandler = async () => {
	const history = await readHistory();
	return text(toCsv(history), {
		headers: {
			'Content-Type': 'text/csv',
			'Content-Disposition': 'attachment; filename="task-history.csv"'
		}
	});
};
