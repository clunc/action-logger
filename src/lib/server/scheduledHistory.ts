import { entryDay, now, toDateString } from '$lib/date';
import { isRecurrenceActiveOnDate } from '$lib/recurrence';
import type { HistoryEntry, TaskTemplate } from '$lib/types';
import { updateHistory } from '$lib/server/historyStore';
import { listOneOffs } from '$lib/server/oneOffStore';
import { listRecurringTasks } from '$lib/server/recurringStore';
import { loadTaskTemplate } from '$lib/server/taskConfig';

const slugify = (value: string) =>
	value
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		|| 'task';

export const pickIds = (tasks: TaskTemplate[]) => {
	const idSet = new Set<string>();
	const pickId = (item: TaskTemplate) => {
		const slug = slugify(item.name);
		const base = item.id ?? (/^(oneoff|recurring)-\d+$/.test(slug) ? `task-${slug}` : slug);
		let candidate = base;
		let counter = 2;
		while (idSet.has(candidate)) {
			candidate = `${base}-${counter++}`;
		}
		idSet.add(candidate);
		return candidate;
	};

	return tasks.map(item => ({ ...item, id: pickId(item) }));
};

export const getDueTasksForDate = async (targetDate: Date) => {
	const todayIso = toDateString(targetDate);
	const [template, recurring, oneOffs] = await Promise.all([
		loadTaskTemplate().then((r) => r.template),
		listRecurringTasks(),
		listOneOffs()
	]);

	const includeToday = (item: TaskTemplate) => {
		if (item.isOneOff) {
			if (!item.dueDate) return false;
			return item.dueDate <= todayIso;
		}
		return isRecurrenceActiveOnDate(item.recurrence, targetDate);
	};

	const recurringTemplates: TaskTemplate[] = recurring.map((item) => ({
		id: `recurring-${item.id}`,
		name: item.title,
		defaultDurationSeconds: 0,
		subtaskLabels: [''],
		pipeline: item.pipeline,
		pillar: item.pillar,
		priority: item.priority,
		recurrence: item.recurrence,
		type: item.type,
		time_block: item.time_block,
		context: item.context,
		notes: item.notes
	}));

	const oneOffTemplates: TaskTemplate[] = oneOffs.map((task) => ({
		id: `oneoff-${task.id}`,
		name: task.title,
		defaultDurationSeconds: 0,
		subtaskLabels: [''],
		pillar: task.pillar,
		priority: task.priority,
		recurrence: { frequency: 'daily' as const },
		isOneOff: true,
		oneOffId: task.id,
		dueDate: task.scheduled_for
	}));

	const todayOnly = pickIds([...template, ...recurringTemplates, ...oneOffTemplates]).filter(includeToday);
	return todayOnly;
};

export async function seedScheduledHistory(options?: {
	targetDate?: Date;
	tasks?: TaskTemplate[];
}): Promise<HistoryEntry[]> {
	const target = options?.targetDate ?? now();
	const targetIso = toDateString(target);
	const tasks = options?.tasks ?? (await getDueTasksForDate(target));

	return updateHistory((history) => {
		const seen = new Set<string>();
		const actual = new Set<string>();
		const closedOneOffs = new Set<string>();
		const key = (id: string | null | undefined, name: string, step: number) => JSON.stringify([id ?? null, id ? '' : name, step]);
		for (const entry of history) {
			if (entry.isExtra) continue;
			const day = entryDay(entry);
			if (day < targetIso && entry.taskId?.startsWith('oneoff-') && (!entry.status || entry.status === 'done' || entry.status === 'skipped')) {
				closedOneOffs.add(entry.taskId);
			}
			if (day !== targetIso) continue;
			const slot = key(entry.taskId, entry.task, entry.subtaskNumber);
			seen.add(slot);
			if (entry.status !== 'scheduled') actual.add(slot);
		}
		const added: HistoryEntry[] = [];
		for (const task of tasks) {
			if (task.isOneOff && task.id && closedOneOffs.has(task.id)) continue;
			const steps = Math.max(1, task.subtaskLabels?.length ?? 0);
			for (let i = 1; i <= steps; i++) {
				const slot = key(task.id, task.name, i);
				if (seen.has(slot)) continue;
				seen.add(slot);
				added.push({ taskId: task.id, task: task.name, subtaskNumber: i, durationSeconds: 0,
					timestamp: `${targetIso}T00:00:00.000Z`, status: 'scheduled', occurrenceDate: targetIso });
			}
		}

		const retained = history.filter(entry => entry.status !== 'scheduled' || entryDay(entry) !== targetIso ||
			!actual.has(key(entry.taskId, entry.task, entry.subtaskNumber)));
		return [...added.reverse(), ...retained];
	});
}

let seedingStarted = false;

export function startScheduledSeeding() {
	if (seedingStarted) return;
	seedingStarted = true;

	const scheduleNext = (run: () => void) => {
		const next = new Date();
		next.setHours(0, 5, 0, 0); // 00:05 local time
		if (next <= new Date()) {
			next.setDate(next.getDate() + 1);
		}
		const delay = next.getTime() - Date.now();
		setTimeout(() => {
			run();
			scheduleNext(run);
		}, delay);
	};

	const run = () => {
		seedScheduledHistory().catch((error) => console.error('scheduled seeding failed', error));
	};

	// Run once on boot, then schedule daily.
	run();
	scheduleNext(run);
}
