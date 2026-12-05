import { describe, expect, it } from 'vitest';
import { entryTimes, loggingDay, shiftDay } from './date';
import { visibleOnDay } from './actionDay';
import { createSession } from './tasks';
import type { HistoryEntry, TaskTemplate } from './types';

const task: TaskTemplate = { id: 'walk', name: 'Walk', defaultDurationSeconds: 30 };
const monday = '2026-03-30';
const sunday = '2026-03-29';
const recorded = new Date(2026, 2, 30, 0, 15, 42);
const entry: HistoryEntry = {
	taskId: task.id, task: task.name, subtaskNumber: 1, durationSeconds: 0,
	status: 'done', ...entryTimes(sunday, recorded)
};

describe('logging day', () => {
	it('supports local calendar boundaries and rejects invalid or future links', () => {
		expect(shiftDay('2027-01-01', -1)).toBe('2026-12-31');
		expect(shiftDay(monday, -1)).toBe(sunday);
		expect(loggingDay('2026-02-31', monday)).toBe(monday);
		expect(loggingDay('2026-03-31', monday)).toBe(monday);
		expect(loggingDay(sunday, monday)).toBe(sunday);
	});

	it('preserves the real instant for after-midnight entries and timers', () => {
		expect(entry.recordedAt).toBe(recorded.toISOString());
		expect(entry.timestamp).toBe(new Date(2026, 2, 29, 0, 15, 42).toISOString());
		expect(entryTimes(monday, recorded)).toEqual({ occurrenceDate: monday, timestamp: recorded.toISOString() });
		const timer = { ...entry, status: 'in-progress' as const };
		expect(createSession([task], [timer], sunday)[0].subtasks[0].startedAt).toBe(recorded.toISOString());
		expect(createSession([task], [timer], monday)[0].subtasks[0].status).toBe('pending');
	});

	it('keeps extras separate from scheduled progress', () => {
		const extra = { ...entry, isExtra: true };
		const placeholder = { ...entry, status: 'scheduled' as const };
		expect(createSession([task], [extra, placeholder], sunday)[0].subtasks[0].status).toBe('scheduled');
		expect(createSession([task], [placeholder, extra, entry], sunday)[0].subtasks[0].status).toBe('done');
	});

	it('shows overdue one-offs until the credited completion day and applies weekly schedules', () => {
		const oneOff = { ...task, dueDate: sunday, isOneOff: true };
		const weekly = { ...task, recurrence: { frequency: 'weekly' as const, days: ['Sun' as const] } };
		const created = new Map<string, string>();
		expect(visibleOnDay(oneOff, monday, [{ ...entry, isExtra: true }], created)).toBe(true);
		expect(visibleOnDay(oneOff, sunday, [entry], created)).toBe(true);
		expect(visibleOnDay(oneOff, monday, [entry], created)).toBe(false);
		expect(visibleOnDay(weekly, sunday, [], created)).toBe(true);
		expect(visibleOnDay(weekly, monday, [], created)).toBe(false);
	});
});
