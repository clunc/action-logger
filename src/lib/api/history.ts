import type { HistoryEntry } from '$lib/types';

const HISTORY_ENDPOINT = '/api/history';

export async function fetchHistory(): Promise<HistoryEntry[]> {
	const res = await fetch(HISTORY_ENDPOINT);

	if (!res.ok) {
		throw new Error(`Failed to load history (${res.status})`);
	}

	const data = (await res.json()) as { history: HistoryEntry[] };
	return Array.isArray(data.history) ? data.history : [];
}

export async function saveActionEntry(entry: HistoryEntry, previousTimestamp: string | null): Promise<HistoryEntry[]> {
	const res = await fetch(HISTORY_ENDPOINT, {
		method: 'PATCH',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ entry, previousTimestamp })
	});
	if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || 'Could not save action.');
	return (await res.json()).history;
}

export async function appendHistory(entries: HistoryEntry[]): Promise<void> {
	const res = await fetch(HISTORY_ENDPOINT, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ entries })
	});

	if (!res.ok) {
		throw new Error(`Failed to append history (${res.status})`);
	}
}

export async function deleteHistoryEntry(entry: {
	taskId?: string | null;
	task: string;
	subtaskNumber: number;
	timestamp: string;
}): Promise<HistoryEntry[]> {
	const res = await fetch(HISTORY_ENDPOINT, {
		method: 'DELETE',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ entry })
	});

	if (!res.ok) {
		throw new Error(`Failed to delete history entry (${res.status})`);
	}
	return (await res.json()).history;
}

export async function moveHistoryEntry(source: HistoryEntry, day: string, timestamp: string): Promise<HistoryEntry[]> {
	const response = await fetch(HISTORY_ENDPOINT + '/move', {
		method: 'PATCH', headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ source, day, timestamp, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })
	});
	const result = await response.json();
	if (!response.ok) throw new Error(result.error || 'Could not move completion.');
	return result.history;
}
