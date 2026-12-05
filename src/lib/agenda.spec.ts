import { describe, expect, it } from 'vitest';
import { groupSteps, historicalTasks, missedRoutines, nextOccurrence } from './agenda';
import { createSession } from './tasks';
import type { HistoryEntry, TaskTemplate } from './types';

const routine: TaskTemplate = { id: 'filing', name: 'Filing', defaultDurationSeconds: 0,
	subtaskLabels: ['Read', 'Send'], recurrence: { frequency: 'weekly', days: ['Mon'] } };
const event = (day: string, changes: Partial<HistoryEntry> = {}): HistoryEntry => ({
	taskId: routine.id, task: routine.name, subtaskNumber: 1, durationSeconds: 0,
	timestamp: day + 'T09:00:00Z', occurrenceDate: day, status: 'done', ...changes
});

describe('daily agenda', () => {
	it('splits a multi-step task into individually addressable outcomes', () => {
		const day = '2026-04-06';
		const session = createSession([routine], [event(day), event(day, { subtaskNumber: 2, status: 'skipped' })], day);
		expect(groupSteps(session, 'completed')[0].task.subtasks[0].subtaskNumber).toBe(1);
		expect(groupSteps(session, 'skipped')[0].task.subtasks[0].subtaskNumber).toBe(2);
		expect(groupSteps(session, 'remaining')).toEqual([]);
	});
	it('retains actual steps from removed tasks and excludes extras and placeholders', () => {
		const day = '2026-04-06';
		const entries = [event(day, { subtaskNumber: 2 }), event(day, { isExtra: true }), event(day, { status: 'scheduled' })];
		expect(historicalTasks(entries, [routine])).toEqual([]);
		const archived = historicalTasks(entries, []);
		expect(archived[0].archived).toBe(true);
		expect(archived[0].subtasks.map(s => s.subtaskNumber)).toEqual([2]);
	});
	it('finds older recorded and recently unseeded misses without counting extras or pre-creation dates', () => {
		const entries = [event('2026-03-16', { status: 'scheduled' }), event('2026-04-06'),
			event('2026-04-06', { isExtra: true, subtaskNumber: 2 })];
		expect(missedRoutines([routine], entries, '2026-04-08', new Map())).toEqual([{ name: 'Filing', days: ['2026-04-06', '2026-03-16'] }]);
		expect(missedRoutines([routine], [], '2026-04-08', new Map([['filing','2026-04-07']]))).toEqual([]);
		expect(missedRoutines([routine], [entries[1], event('2026-04-06', { subtaskNumber: 2, status: 'skipped' })], '2026-04-08', new Map())).toEqual([]);
		expect(missedRoutines([routine], [], '2026-04-08', new Map())[0].days[0]).toBe('2026-04-06');
	});
	it('shows future one-offs and the next valid calendar occurrence', () => {
		expect(nextOccurrence(routine, '2026-04-08')).toBe('2026-04-13');
		expect(nextOccurrence({ ...routine, recurrence: { frequency: 'yearly', month: 2, day: 29 } }, '2026-04-08')).toBe('2028-02-29');
		expect(nextOccurrence({ ...routine, isOneOff: true, dueDate: '2026-04-08' }, '2026-04-08')).toBeUndefined();
	});
});
