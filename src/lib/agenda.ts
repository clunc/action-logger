import { entryDay, shiftDay, toDateString } from './date';
import { isRecurrenceActiveOnDate } from './recurrence';
import type { HistoryEntry, SessionTask, TaskTemplate } from './types';

export type AgendaGroup = 'remaining' | 'completed' | 'skipped';

export function groupSteps(session: SessionTask[], group: AgendaGroup) {
	return session.flatMap((task, taskIdx) => {
		const subtasks = task.subtasks.filter(step => {
			if (group === 'completed') return step.status === 'done';
			if (group === 'skipped') return step.status === 'skipped';
			return step.status !== 'done' && step.status !== 'skipped';
		});
		return subtasks.length ? [{ task: { ...task, subtasks }, taskIdx }] : [];
	});
}

// Keep actual work in the day totals when its task is removed from the catalog.
export function historicalTasks(entries: HistoryEntry[], templates: TaskTemplate[]): SessionTask[] {
	const byId = new Set(templates.map(t => t.id));
	const byName = new Set(templates.map(t => t.name));
	const result = new Map<string, SessionTask>();
	for (const entry of entries) {
		if (entry.isExtra || entry.status === 'scheduled' || (entry.taskId ? byId.has(entry.taskId) : byName.has(entry.task))) continue;
		const key = entry.taskId ?? entry.task;
		const task = result.get(key) ?? { id: entry.taskId ?? undefined, name: entry.task, defaultDurationSeconds: 0, subtasks: [], archived: true };
		if (!task.subtasks.some(s => s.subtaskNumber === entry.subtaskNumber)) {
			task.subtasks.push({ subtaskNumber: entry.subtaskNumber, durationSeconds: entry.durationSeconds,
				completed: !entry.status || entry.status === 'done', status: entry.status ?? 'done', timestamp: entry.timestamp });
		}
		result.set(key, task);
	}
	return [...result.values()];
}

export function missedRoutines(templates: TaskTemplate[], entries: HistoryEntry[], day: string, created: Map<string, string>) {
	const result: { name: string; days: string[] }[] = [];
	for (const task of templates) {
		if (task.isOneOff || !task.recurrence || task.recurrence.frequency === 'daily') continue;
		const slots = new Map<string, Set<number>>();
		for (const h of entries) {
			if (h.isExtra || (h.taskId ? h.taskId !== task.id : h.task !== task.name)) continue;
			const due = entryDay(h);
			if (due >= day) continue;
			const finished = slots.get(due) ?? new Set<number>();
			if (!h.status || h.status === 'done' || h.status === 'skipped') finished.add(h.subtaskNumber);
			slots.set(due, finished);
		}
		// Recover recent due dates even when the daily scheduler was asleep.
		for (let i = 1; i <= 7; i++) {
			const due = shiftDay(day, -i);
			if (due < (created.get(task.id ?? '') ?? '')) break;
			if (isRecurrenceActiveOnDate(task.recurrence, new Date(due + 'T12:00:00')) && !slots.has(due)) slots.set(due, new Set());
		}
		const stepCount = Math.max(1, task.subtaskLabels?.length ?? 0);
		const missed = [...slots].filter(([, finished]) => finished.size < stepCount).map(([due]) => due).sort();
		if (missed.length) result.push({ name: task.name, days: missed.reverse() });
	}
	return result.sort((a, b) => b.days[0].localeCompare(a.days[0]) || a.name.localeCompare(b.name));
}

export function nextOccurrence(task: TaskTemplate, today: string): string | undefined {
	if (task.isOneOff) return task.dueDate && task.dueDate > today ? task.dueDate : undefined;
	const date = new Date(today + 'T12:00:00');
	// Includes the next leap day for a yearly February 29 rule.
	for (let i = 0; i < 8 * 366; i++) {
		date.setDate(date.getDate() + 1);
		if (isRecurrenceActiveOnDate(task.recurrence, date)) {
			return toDateString(date);
		}
	}
}
