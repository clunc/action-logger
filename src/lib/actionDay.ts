import type { HistoryEntry, TaskTemplate } from './types';
import { entryDay } from './date';
import { isRecurrenceActiveOnDate } from './recurrence';

export function visibleOnDay(task: TaskTemplate, day: string, entries: HistoryEntry[], created: Map<string, string>) {
	const regular = entries.filter(h => !h.isExtra && (h.taskId ? h.taskId === task.id : h.task === task.name));
	const onDay = regular.filter(h => entryDay(h) === day);
	if (onDay.some(h => h.status !== 'scheduled')) return true;
	if (task.isOneOff) {
		return Boolean(task.dueDate && task.dueDate <= day) &&
			!regular.some(h => entryDay(h) < day && (!h.status || h.status === 'done' || h.status === 'skipped'));
	}
	if (onDay.length) return true;
	return (created.get(task.id ?? '') ?? '') <= day &&
		isRecurrenceActiveOnDate(task.recurrence, new Date(day + 'T12:00:00'));
}
