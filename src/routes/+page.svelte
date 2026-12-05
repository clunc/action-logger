<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import TaskCard from '$lib/components/TaskCard.svelte';
	import HistoryList from '$lib/components/HistoryList.svelte';
	import { appendHistory, deleteHistoryEntry, fetchHistory } from '$lib/api/history';
	import { createOneOffClient, deleteOneOffClient } from '$lib/api/oneOffs';
	import { createRecurringClient } from '$lib/api/recurring';
	import { createSession, todayString } from '$lib/tasks';
	import type { HistoryEntry, SessionTask, TaskTemplate, OneOffTask, RecurringTask } from '$lib/types';
	import { isOverdueOneOff, isOverdueRecurring } from '$lib/overdue';
	import { sortTemplatesByOverdue } from '$lib/taskSorting';
	import type { PageData } from './$types';
	import { invalidateAll } from '$app/navigation';
	import { now, todayIsoString } from '$lib/date';

	export let data: PageData;

	let history: HistoryEntry[] = [];
	let currentSession: SessionTask[] = [];
	let pollInterval: ReturnType<typeof setInterval> | null = null;
	let ready = false;
	let loadError = '';
	let templateVersion = data.templateVersion;
	let oneOffs: OneOffTask[] = data.oneOffs ?? [];
	let recurringTasks: RecurringTask[] = data.recurringTasks ?? [];
	let baseTemplates: TaskTemplate[] = [...data.taskTemplate];
	const serverPillarEmojiMap = Object.fromEntries(
		Object.entries((data as any).pillarEmojiMap ?? {}).map(([k, v]) => [k.toLowerCase(), v as string])
	);
	let pillarEmojiMap: Record<string, string> = { ...serverPillarEmojiMap };
	$: baseTemplates = data.taskTemplate.map((t) => withPillarMeta(t));
	let createError = '';
	let creating = false;
	let newOneOff = {
		title: '',
		type: 'operational' as OneOffTask['type'],
		pipeline: '',
		pillar: '',
		time_block: '',
		priority: '',
		notes: ''
	};
	let showOneOffModal = false;
	let pipelineSelect = '';
	let pillarSelect = '';
	let pipelineCustom = '';
	let pillarCustom = '';
	let newOneOffKind: 'one-off' | 'recurring' = 'one-off';
	let recurrenceFrequency: 'daily' | 'weekly' | 'monthly' | 'yearly' = 'daily';
	let recurrenceWeeklyDays: string[] = [];
	let recurrenceMonthlyDay = '';
	let recurrenceYearMonth = '';
	let recurrenceYearDay = '';
	let oneOffDueDate = '';
	let showDeleteModal = false;
	let deleteTargetId: number | null = null;
	let deleteTargetName = '';
	let allTemplates: TaskTemplate[] = [];
	const normalizePillarKey = (value: string | undefined | null) =>
		(value ?? '').toLowerCase().replace(/\s+/g, '_');
	const formatPillarLabel = (value: string | undefined | null) => {
		if (!value) return value ?? '';
		return value
			.split(/[\s_]+/)
			.filter(Boolean)
			.map((part) => part.charAt(0).toUpperCase() + part.slice(1))
			.join(' ');
	};
	const withPillarMeta = <T extends { pillar?: string | null; pillarEmoji?: string }>(task: T): T => {
		const label = task.pillar ? formatPillarLabel(task.pillar) : task.pillar;
		const key = task.pillar ? normalizePillarKey(task.pillar) : '';
		const emoji = task.pillar ? pillarEmojiMap[key] ?? task.pillarEmoji : task.pillarEmoji;
		return { ...task, pillar: label, pillarEmoji: emoji };
	};
	const isOverdueWrapper = (task: TaskTemplate, hist: HistoryEntry[], isReady: boolean) =>
		isOverdueTemplate(task, hist, isReady);
	const isOverdueTemplate = (
		task: TaskTemplate | SessionTask,
		hist: HistoryEntry[] = history,
		isReady = ready
	) => {
		if (task.isOneOff) {
			return isOverdueOneOff(task.dueDate);
		}
		if (!task.recurrence) return false;
		if (!isReady) return false;
		return isOverdueRecurring({
			recurrence: task.recurrence,
			history: hist,
			taskId: task.id,
			taskName: task.name
		});
	};
	const recurringToTemplate = (task: RecurringTask): TaskTemplate => ({
		id: `recurring-${task.id}`,
		name: task.title,
		defaultDurationSeconds: 0,
		subtaskLabels: [''],
		pipeline: task.pipeline,
		pillar: task.pillar ? formatPillarLabel(task.pillar) : task.pillar,
		pillarEmoji: task.pillar ? pillarEmojiMap[normalizePillarKey(task.pillar)] : undefined,
		priority: task.priority,
		recurrence: task.recurrence,
		type: task.type,
		time_block: task.time_block,
		context: task.context,
		notes: task.notes
	});
	const templateKey = (task: { id?: string; name: string }) => task.id ?? task.name;
	$: {
		if (pipelineSelect && pipelineSelect !== '__custom') {
			newOneOff.pipeline = pipelineSelect;
		} else if (pipelineSelect !== '__custom') {
			newOneOff.pipeline = '';
		}

		if (pillarSelect && pillarSelect !== '__custom') {
			newOneOff.pillar = pillarSelect;
		} else if (pillarSelect !== '__custom') {
			newOneOff.pillar = '';
		}
	}

	$: {
		if (pipelineSelect && pipelineSelect !== '__custom') {
			newOneOff.pipeline = pipelineSelect;
		} else if (pipelineSelect !== '__custom') {
			newOneOff.pipeline = '';
		}

		if (pillarSelect && pillarSelect !== '__custom') {
			newOneOff.pillar = pillarSelect;
		} else if (pillarSelect !== '__custom') {
			newOneOff.pillar = '';
		}
	}

	onMount(async () => {
		try {
			history = await fetchHistory();
		} catch (error) {
			console.error(error);
			loadError = 'Could not load history. Changes will not be saved.';
		} finally {
			currentSession = createSession(allTemplates, history);
			ready = true;
			pollInterval = setInterval(syncHistory, 15000);
			if (import.meta.env.DEV) {
				startTemplateWatcher();
			}
		}
	});

	onDestroy(() => {
		if (pollInterval) clearInterval(pollInterval);
	});

	async function syncHistory() {
		try {
			const latest = await fetchHistory();
			history = latest;
			currentSession = mergeInProgressSession(createSession(allTemplates, history));
		} catch (error) {
			console.error('Failed to refresh history', error);
			loadError = 'Could not refresh history from server.';
		}
	}

	async function startSubtaskTimer(taskIdx: number, subtaskIdx: number) {
		const task = currentSession[taskIdx];
		const subtask = task.subtasks[subtaskIdx];
		if (subtask.status === 'in-progress' || subtask.status === 'done' || subtask.status === 'skipped') return;

		const allowNameFallback = currentSession.filter((t) => t.name === task.name).length === 1;
		const todayIso = todayIsoString();
		const startedAt = now().toISOString();
		const prevHistory = [...history];
		const prevTaskState = JSON.stringify(currentSession);

		const matchesSubtask = (h: HistoryEntry) =>
			h.subtaskNumber === subtask.subtaskNumber &&
			((task.id && h.taskId === task.id) || (!task.id && h.taskId == null && h.task === task.name) || (allowNameFallback && h.task === task.name));

		// Remove any scheduled placeholder for today.
		history = history.filter(
			(h) =>
				!(
					h.status === 'scheduled' &&
					(h.occurrenceDate ?? h.timestamp.slice(0, 10)) === todayIso &&
					matchesSubtask(h)
				)
		);

		subtask.status = 'in-progress';
		subtask.startedAt = startedAt;
		subtask.completed = false;
		subtask.timestamp = startedAt;

		const entry: HistoryEntry = {
			taskId: task.id,
			task: task.name,
			subtaskNumber: subtask.subtaskNumber,
			durationSeconds: 0,
			timestamp: startedAt,
			status: 'in-progress',
			occurrenceDate: task.dueDate ?? startedAt.slice(0, 10)
		};

		history = [entry, ...history];
		currentSession = [...currentSession];

		if (!loadError) {
			try {
				await appendHistory([entry]);
			} catch (error) {
				console.error(error);
				loadError = 'Could not start action; reverted.';
				history = prevHistory;
				currentSession = JSON.parse(prevTaskState);
			}
		}
	}

	async function completeSubtask(taskIdx: number, subtaskIdx: number, status: 'done' | 'skipped' = 'done') {
		const task = currentSession[taskIdx];
		const subtask = task.subtasks[subtaskIdx];
		if (status === 'done' && subtask.status === 'done') return;

		const allowNameFallback = currentSession.filter((t) => t.name === task.name).length === 1;
		const completionTime = now();
		const timestamp = completionTime.toISOString();
		const startedAtIso = subtask.startedAt ?? subtask.timestamp ?? timestamp;
		const startedAtMs = new Date(startedAtIso).getTime();
		const todayIso = todayIsoString();

		const prevHistory = [...history];
		const prevTaskState = JSON.stringify(currentSession);

		const matchesSubtask = (h: HistoryEntry) =>
			h.subtaskNumber === subtask.subtaskNumber &&
			((task.id && h.taskId === task.id) || (!task.id && h.taskId == null && h.task === task.name) || (allowNameFallback && h.task === task.name));

		const inProgressEntry = history.find((h) => h.status === 'in-progress' && matchesSubtask(h));
		history = history.filter(
			(h) =>
				!(h.status === 'in-progress' && matchesSubtask(h)) &&
				!(
					h.status === 'scheduled' &&
					(h.occurrenceDate ?? h.timestamp.slice(0, 10)) === todayIso &&
					matchesSubtask(h)
				)
		);

		const durationSeconds =
			status === 'skipped'
				? 0
				: subtask.status === 'in-progress'
					? Math.max(1, Math.round((completionTime.getTime() - startedAtMs) / 1000)) || 0
					: subtask.durationSeconds || 0;

		subtask.completed = status === 'done';
		subtask.timestamp = timestamp;
		subtask.durationSeconds = durationSeconds;
		subtask.status = status;
		subtask.startedAt = null;

		const entry: HistoryEntry = {
			taskId: task.id,
			task: task.name,
			subtaskNumber: subtask.subtaskNumber,
			durationSeconds,
			timestamp,
			status,
			occurrenceDate: task.dueDate ?? timestamp.slice(0, 10)
		};

		history = [entry, ...history];
		currentSession = [...currentSession];

		if (!loadError) {
			try {
				if (inProgressEntry) {
					await deleteHistoryEntry({
						taskId: inProgressEntry.taskId ?? undefined,
						task: inProgressEntry.task,
						subtaskNumber: inProgressEntry.subtaskNumber,
						timestamp: inProgressEntry.timestamp
					});
				}
				await appendHistory([entry]);
				await syncHistory();
			} catch (error) {
				console.error(error);
				loadError = status === 'done' ? 'Could not save action; reverted.' : 'Could not save skip; reverted.';
				history = prevHistory;
				currentSession = JSON.parse(prevTaskState);
			}
		}
	}

	async function undoSubtask(taskIdx: number, subtaskIdx: number) {
		const task = currentSession[taskIdx];
		const subtask = task.subtasks[subtaskIdx];
		if (!subtask.timestamp) return;

		const todayIso = todayIsoString();
		const prevHistory = [...history];
		const prevTaskState = JSON.stringify(currentSession);

		const allowNameFallback = currentSession.filter((t) => t.name === task.name).length === 1;
		const matchingHistory = history.find(
			(h) =>
				h.subtaskNumber === subtask.subtaskNumber &&
				h.timestamp === subtask.timestamp &&
				((task.id && h.taskId === task.id) ||
					(!task.id && h.task === task.name) ||
					(allowNameFallback && h.task === task.name))
		);
		const entryTaskId = matchingHistory?.taskId ?? task.id;

		const entry = {
			taskId: entryTaskId ?? undefined,
			task: task.name,
			subtaskNumber: subtask.subtaskNumber,
			timestamp: subtask.timestamp
		};

		try {
			await deleteHistoryEntry(entry);
			loadError = '';
		} catch (error) {
			console.error(error);
			loadError = 'Could not undo action; reverted.';
			history = prevHistory;
			currentSession = JSON.parse(prevTaskState);
			return;
		}

		const index = history.findIndex(
				(h) =>
					h.subtaskNumber === entry.subtaskNumber &&
					h.timestamp === entry.timestamp &&
					((entry.taskId && h.taskId === entry.taskId) ||
						(!entry.taskId && h.taskId == null && h.task === entry.task) ||
						(allowNameFallback && h.task === entry.task))
		);

		if (index !== -1) {
			history.splice(index, 1);
			history = [...history];
		}

		subtask.completed = false;
		subtask.timestamp = null;
		subtask.startedAt = null;
		subtask.durationSeconds = 0;
		subtask.status = 'pending';
		const occurrenceDate = matchingHistory?.occurrenceDate ?? matchingHistory?.timestamp?.slice(0, 10);
		const shouldRestoreScheduled = occurrenceDate === todayIso;
		if (shouldRestoreScheduled) {
			const hasScheduled = history.some(
				(h) =>
					h.status === 'scheduled' &&
					h.subtaskNumber === subtask.subtaskNumber &&
					((task.id && h.taskId === task.id) || (!task.id && h.taskId == null && h.task === task.name) || (allowNameFallback && h.task === task.name)) &&
					(h.occurrenceDate ?? h.timestamp.slice(0, 10)) === todayIso
			);
			if (!hasScheduled) {
				const scheduledEntry: HistoryEntry = {
					taskId: task.id,
					task: task.name,
					subtaskNumber: subtask.subtaskNumber,
					durationSeconds: 0,
					timestamp: `${todayIso}T00:00:00.000Z`,
					status: 'scheduled',
					occurrenceDate: todayIso
				};
				history = [scheduledEntry, ...history];
			}
		}
		currentSession = [...currentSession];

		await syncHistory();
	}

	function mergeInProgressSession(newSession: SessionTask[]): SessionTask[] {
		const nameCounts = newSession.reduce((acc, task) => {
			acc[task.name] = (acc[task.name] ?? 0) + 1;
			return acc;
		}, {} as Record<string, number>);

		return newSession.map((task) => {
			const allowNameFallback = (nameCounts[task.name] ?? 1) === 1;
			const current = currentSession.find(
				(s) => (task.id && s.id === task.id) || (allowNameFallback && s.name === task.name)
			);
			if (!current) return task;

			const subtasks = task.subtasks.map((subtask) => {
				const currentSubtask = current.subtasks.find((h) => h.subtaskNumber === subtask.subtaskNumber);
				if (!currentSubtask) return subtask;

				if (!subtask.completed && !currentSubtask.completed) {
					const durationSeconds = Number.isFinite(currentSubtask.durationSeconds)
						? currentSubtask.durationSeconds
						: subtask.durationSeconds;
					const mergedStatus =
						subtask.status && subtask.status !== 'pending' ? subtask.status : currentSubtask.status;
					return {
						...subtask,
						durationSeconds: durationSeconds || 0,
						status: mergedStatus ?? subtask.status,
						timestamp: subtask.timestamp ?? currentSubtask.timestamp ?? null,
						startedAt: currentSubtask.startedAt ?? subtask.startedAt ?? null
					};
				}

				return subtask;
			});

			return { ...task, subtasks };
		});
	}

	$: todaysHistory = history.filter((entry) => {
		const entryDate = entry.occurrenceDate ?? entry.timestamp.slice(0, 10);
		return (
			new Date(entryDate).toDateString() === todayString() &&
			entry.status !== 'scheduled'
		);
	});

	$: totalSubtasks = currentSession.reduce((sum, task) => sum + task.subtasks.length, 0);
	$: completedSubtasks = currentSession.reduce(
		(sum, task) => sum + task.subtasks.filter((subtask) => subtask.completed).length,
		0
	);
	$: completionPercent = totalSubtasks === 0 ? 0 : Math.round((completedSubtasks / totalSubtasks) * 100);
	const isTaskDone = (task: SessionTask) =>
		task.subtasks.every((subtask) => subtask.status === 'done' || subtask.status === 'skipped');
	$: sessionIndexed = currentSession.map((task, taskIdx) => ({ task, taskIdx }));
	$: activeSession = sessionIndexed.filter(({ task }) => !isTaskDone(task));
	$: doneSession = sessionIndexed.filter(({ task }) => isTaskDone(task));

	const calculateStreak = (entries: HistoryEntry[]) => {
		const timestamps = entries
			.map((entry) => new Date(entry.timestamp).getTime())
			.filter((ts) => !Number.isNaN(ts));
		if (timestamps.length === 0) return { count: 0, hasToday: false };

		const datesWithEntries = new Set(
			timestamps.map((ts) => new Date(ts).toDateString())
		);

		const latestTs = Math.max(...timestamps);
		const cursor = new Date(latestTs);
		let streak = 0;

		while (datesWithEntries.has(cursor.toDateString())) {
			streak += 1;
			cursor.setDate(cursor.getDate() - 1);
		}

		return { count: streak, hasToday: datesWithEntries.has(todayString()) };
	};

	$: streakInfo = calculateStreak(history);
	$: streakDays = streakInfo.count;
	$: streakHasToday = streakInfo.hasToday;
	$: pillarEmojiMap = {
		...serverPillarEmojiMap,
		...Object.fromEntries(
			baseTemplates
				.filter((task) => task.pillar && task.pillarEmoji)
				.map((task) => [normalizePillarKey(task.pillar), task.pillarEmoji as string])
		)
	};
	$: oneOffTemplates = oneOffs.map<TaskTemplate>((task) =>
		withPillarMeta({
			id: `oneoff-${task.id}`,
			name: task.title,
			defaultDurationSeconds: 0,
			subtaskLabels: [''],
			pillar: task.pillar,
			pillarEmoji: task.pillar ? pillarEmojiMap[normalizePillarKey(task.pillar)] : undefined,
			priority: task.priority,
			recurrence: { frequency: 'daily' as const },
			isOneOff: true,
			oneOffId: task.id,
			dueDate: task.scheduled_for
		})
	);
	$: allTemplates = sortTemplatesByOverdue(
		[...baseTemplates, ...oneOffTemplates],
		history,
		ready,
		isOverdueWrapper
	);
	$: oneOffRecurrenceLabels = Object.fromEntries(
		oneOffs.map((task) => {
			const key = `oneoff-${task.id}`;
			if (!task.scheduled_for) return [key, 'One-off'];
			const todayIso = todayIsoString();
			const isToday = task.scheduled_for === todayIso;
			return [key, isToday ? 'One-off (today)' : `One-off (due ${task.scheduled_for})`];
		})
	);
	$: subtaskLabelsMap = allTemplates.reduce((acc, task) => {
		const labels = task.subtaskLabels ?? [];
		const key = templateKey(task);
		acc[key] = labels;
		if (!task.id) {
			acc[task.name] = labels;
		}
		return acc;
	}, {} as Record<string, string[] | undefined>);
	const shouldShowSkip = (task: TaskTemplate | SessionTask) => isOverdueTemplate(task, history, ready);
	$: recurrenceLabels = allTemplates.reduce((acc, task) => {
		const key = templateKey(task);
		acc[key] = oneOffRecurrenceLabels[key] ?? formatRecurrence(task.recurrence);
		if (!task.id) {
			acc[task.name] = acc[key];
		}
		return acc;
	}, {} as Record<string, string>);
	$: pipelineOptions = Array.from(
		new Set(
			[
				...baseTemplates.map((t) => t.pipeline).filter(Boolean),
				...oneOffs.map((o) => o.pipeline).filter(Boolean)
			] as string[]
		)
	);
	$: pillarOptions = Array.from(
		new Set(
			[
				...baseTemplates.map((t) => t.pillar).filter(Boolean),
				...oneOffs.map((o) => o.pillar).filter(Boolean)
			] as string[]
		)
	);
	$: if (ready) {
		currentSession = mergeInProgressSession(createSession(allTemplates, history));
	}

	const calculateMonthlyAccordance = (entries: HistoryEntry[]) => {
		const today = now();
		const year = today.getFullYear();
		const month = today.getMonth();
		const daysSoFar = today.getDate();

		if (daysSoFar === 0) return 0;

		const datesWithEntries = new Set(
			entries
				.map((entry) => new Date(entry.timestamp))
				.filter((d) => d.getFullYear() === year && d.getMonth() === month)
				.map((d) => d.toDateString())
		);

		return Math.round((datesWithEntries.size / daysSoFar) * 100);
	};

	$: monthlyAccordance = calculateMonthlyAccordance(history);

	function validateOneOff() {
		const trimmedTitle = newOneOff.title.trim();
		const pipelineValue = pipelineSelect === '__custom' ? pipelineCustom.trim() : newOneOff.pipeline.trim();
		const pillarValue = pillarSelect === '__custom' ? pillarCustom.trim() : newOneOff.pillar.trim();
		if (!trimmedTitle) return 'Title is required';
		if (!pipelineValue) return 'Pipeline is required';
		if (!pillarValue) return 'Pillar is required';
		if (newOneOffKind === 'one-off') {
			if (!oneOffDueDate) return 'Due date is required for one-off';
		}
		if (newOneOffKind === 'recurring') {
			if (recurrenceFrequency === 'weekly' && !recurrenceWeeklyDays.length) return 'Select at least one weekday';
			if (recurrenceFrequency === 'monthly') {
				const day = Number(recurrenceMonthlyDay);
				if (!Number.isInteger(day) || day < 1 || day > 31) return 'Monthly day must be 1-31';
			}
			if (recurrenceFrequency === 'yearly') {
				const month = Number(recurrenceYearMonth);
				const day = Number(recurrenceYearDay);
				if (!Number.isInteger(month) || month < 1 || month > 12) return 'Yearly month must be 1-12';
				if (!Number.isInteger(day) || day < 1 || day > 31) return 'Yearly day must be 1-31';
			}
		}
		return '';
	}

	async function submitOneOff(event: Event) {
		event.preventDefault();
		createError = '';
		const errorMsg = validateOneOff();
		if (errorMsg) {
			createError = errorMsg;
			return;
		}
		creating = true;
		try {
			const priorityNum = newOneOff.priority === '' ? undefined : Number(newOneOff.priority);
			const pipelineValue = pipelineSelect === '__custom' ? pipelineCustom.trim() : newOneOff.pipeline.trim();
			const pillarValue = pillarSelect === '__custom' ? pillarCustom.trim() : newOneOff.pillar.trim();
			const payload: any = {
				title: newOneOff.title.trim(),
				type: newOneOff.type,
				pipeline: pipelineValue,
				pillar: pillarValue,
				time_block: newOneOff.time_block.trim() || undefined,
				priority: Number.isFinite(priorityNum) ? Math.round(priorityNum as number) : undefined,
				notes: newOneOff.notes.trim() || undefined
			};

			if (newOneOffKind === 'recurring') {
				if (recurrenceFrequency === 'weekly') {
					payload.recurrence = { frequency: 'weekly', days: recurrenceWeeklyDays };
				} else if (recurrenceFrequency === 'monthly') {
					const day = Number(recurrenceMonthlyDay);
					payload.recurrence = { frequency: 'monthly', day_of_month: day };
				} else if (recurrenceFrequency === 'yearly') {
					const month = Number(recurrenceYearMonth);
					const day = Number(recurrenceYearDay);
					payload.recurrence = { frequency: 'yearly', month, day };
				} else {
					payload.recurrence = { frequency: 'daily' };
				}
			} else {
				payload.scheduled_for = oneOffDueDate;
			}

			if (newOneOffKind === 'recurring') {
				const createdRecurring = await createRecurringClient(payload);
				recurringTasks = [createdRecurring, ...recurringTasks];
				baseTemplates = [recurringToTemplate(createdRecurring), ...baseTemplates];
			} else {
				const created = await createOneOffClient(payload);
				oneOffs = [created, ...oneOffs];
			}

			currentSession = mergeInProgressSession(createSession(allTemplates, history));
			newOneOff = {
				title: '',
				type: 'operational',
				pipeline: '',
				pillar: '',
				time_block: '',
				priority: '',
				notes: ''
			};
			pipelineSelect = '';
			pillarSelect = '';
			pipelineCustom = '';
			pillarCustom = '';
			recurrenceFrequency = 'daily';
			recurrenceWeeklyDays = [];
			recurrenceMonthlyDay = '';
			recurrenceYearMonth = '';
			recurrenceYearDay = '';
			oneOffDueDate = '';
			showOneOffModal = false;
		} catch (error: unknown) {
			const message = error instanceof Error ? error.message : 'Failed to create action';
			createError = message;
		} finally {
			creating = false;
		}
	}

	function openOneOffModal() {
		createError = '';
		showOneOffModal = true;
	}

	function closeOneOffModal() {
		if (creating) return;
		showOneOffModal = false;
	}

	function openDeleteModal(oneOffId: number, name: string) {
		deleteTargetId = oneOffId;
		deleteTargetName = name;
		showDeleteModal = true;
	}

	function closeDeleteModal() {
		showDeleteModal = false;
		deleteTargetId = null;
		deleteTargetName = '';
	}

	async function confirmDeleteModal() {
		if (!deleteTargetId) return;
		await deleteOneOff(deleteTargetId, deleteTargetName);
		closeDeleteModal();
	}

	function handleBackdropKey(event: KeyboardEvent, onClose: () => void) {
		if (event.key === 'Escape' || event.key === 'Enter' || event.key === ' ') {
			event.preventDefault();
			onClose();
		}
	}

	async function deleteOneOff(oneOffId: number | undefined, taskName: string) {
		if (!oneOffId) return;
		const target = oneOffs.find((o) => o.id === oneOffId);
		if (!target) return;
		const prevOneOffs = [...oneOffs];
		const prevSession = JSON.stringify(currentSession);
		const updatedOneOffs = oneOffs.filter((o) => o.id !== oneOffId);
		const updatedTemplates = [
			...baseTemplates,
			...updatedOneOffs.map<TaskTemplate>((task) => ({
				id: `oneoff-${task.id}`,
				name: task.title,
				defaultDurationSeconds: 0,
				subtaskLabels: [''],
				pillar: task.pillar,
				pillarEmoji: task.pillar ? pillarEmojiMap[task.pillar.toLowerCase()] : undefined,
				priority: task.priority,
				recurrence: { frequency: 'daily' as const },
				isOneOff: true,
				oneOffId: task.id,
				dueDate: task.scheduled_for
			}))
		];

		oneOffs = updatedOneOffs;
		currentSession = createSession(updatedTemplates, history);
		try {
			await deleteOneOffClient(oneOffId);
		} catch (error) {
			console.error(error);
			loadError = 'Could not delete task; restored.';
			oneOffs = prevOneOffs;
			currentSession = JSON.parse(prevSession);
		}
	}

	function formatRecurrence(recurrence: TaskTemplate['recurrence']): string {
		if (!recurrence || recurrence.frequency === 'daily') return 'Daily';

		if (recurrence.frequency === 'weekly') {
			if (recurrence.days && recurrence.days.length) {
				return `Weekly (${recurrence.days.join(', ')})`;
			}
			return 'Weekly';
		}

		if (recurrence.frequency === 'monthly') {
			if (recurrence.day_of_month) {
				return `Monthly (${recurrence.day_of_month}.)`;
			}
			return 'Monthly';
		}

		if (recurrence.frequency === 'yearly') {
			const hasMonth = Number.isInteger(recurrence.month);
			const hasDay = Number.isInteger(recurrence.day);
			if (hasMonth && hasDay) {
				const day = String(recurrence.day).padStart(2, '0');
				const month = String(recurrence.month).padStart(2, '0');
				return `Yearly (${day}.${month}.)`;
			}
			return 'Yearly';
		}

		return 'Recurring';
	}

	async function startTemplateWatcher() {
		const watcher = setInterval(async () => {
			try {
				const res = await fetch('/api/task-template-version', { cache: 'no-store' });
				if (!res.ok) return;
				const { version } = (await res.json()) as { version?: number };
				if (typeof version === 'number' && version !== templateVersion) {
					templateVersion = version;
					await invalidateAll();
				}
			} catch (error) {
				console.error('Template watch failed', error);
			}
		}, 2000);

		onDestroy(() => clearInterval(watcher));
	}
</script>

<svelte:head>
	<title>Action Logger</title>
</svelte:head>

<div class="page">
	<nav class="navbar">
		<h1>📋 Action Logger</h1>
			<div class="badges">
				<div class={`summary-pill streak ${streakHasToday ? 'on' : 'off'}`} aria-live="polite">
					<span class="pill-icon">{streakHasToday ? '🔥' : '🕯️'}</span>
					<span>{streakDays} day{streakDays === 1 ? '' : 's'} streak</span>
				</div>
				<div class="summary-pill" aria-live="polite">
					<span class="pill-icon">🎯</span>
					<span>{monthlyAccordance}% month</span>
				</div>
			</div>
		<platform-theme-switch></platform-theme-switch>
	</nav>

	{#if !ready}
		<div class="content">
			<p class="loading">Loading your actions...</p>
		</div>
	{:else}
		<div class="content">
			{#if loadError}
				<div class="alert">{loadError}</div>
			{/if}
			<section class="summary">
				<div class="summary-card">
					<div class="summary-label">Today</div>
					<div class="summary-value">{completionPercent}%</div>
					<div class="summary-sub">
						{completedSubtasks} / {totalSubtasks} actions
					</div>
				</div>
				<div class="summary-card">
			<div class="summary-label">Streak</div>
			<div class="summary-value">{streakDays}</div>
			<div class="summary-sub">
				{streakHasToday ? 'On fire' : 'Finish today to keep it lit'}
			</div>
		</div>
				<div class="summary-card">
					<div class="summary-label">Monthly Accordance</div>
					<div class="summary-value">{monthlyAccordance}%</div>
					<div class="summary-sub">This month so far</div>
				</div>
			</section>
			<button class="oneoff-add-button" type="button" on:click={openOneOffModal}>
				<span class="add-icon">＋</span>
				<span class="add-title">Add task</span>
			</button>
			<section class="action-section active">
				<div class="section-header">
					<h2 class="section-title">Active actions</h2>
					<span class="section-count">{activeSession.length}</span>
				</div>
				{#if activeSession.length === 0}
					<p class="section-empty">All done. Nothing left for today.</p>
				{:else}
					{#each activeSession as entry (templateKey(entry.task) + '-' + entry.taskIdx)}
						<TaskCard
							task={entry.task}
							taskIdx={entry.taskIdx}
							recurrenceLabel={recurrenceLabels[templateKey(entry.task)] ?? 'Recurring'}
							isOneOff={Boolean(entry.task.isOneOff)}
							overdue={shouldShowSkip(entry.task)}
							pillarLabel={entry.task.pillar}
							pillarEmoji={entry.task.pillarEmoji}
							onStartSubtask={startSubtaskTimer}
							onCompleteSubtask={completeSubtask}
							onUndoSubtask={undoSubtask}
							onSkipSubtask={(idx, subIdx) => completeSubtask(idx, subIdx, 'skipped')}
							showSkip={shouldShowSkip(entry.task)}
							onDelete={
								entry.task.oneOffId
									? () => openDeleteModal(entry.task.oneOffId as number, entry.task.name)
									: null
							}
						/>
					{/each}
				{/if}
			</section>

			<section class="action-section done">
				<div class="section-header">
					<h2 class="section-title">Done actions</h2>
					<span class="section-count">{doneSession.length}</span>
				</div>
				{#if doneSession.length === 0}
					<p class="section-empty muted">No completed actions yet.</p>
				{:else}
					{#each doneSession as entry (templateKey(entry.task) + '-' + entry.taskIdx)}
						<TaskCard
							task={entry.task}
							taskIdx={entry.taskIdx}
							recurrenceLabel={recurrenceLabels[templateKey(entry.task)] ?? 'Recurring'}
							isOneOff={Boolean(entry.task.isOneOff)}
							overdue={shouldShowSkip(entry.task)}
							pillarLabel={entry.task.pillar}
							pillarEmoji={entry.task.pillarEmoji}
							onStartSubtask={startSubtaskTimer}
							onCompleteSubtask={completeSubtask}
							onUndoSubtask={undoSubtask}
							onSkipSubtask={(idx, subIdx) => completeSubtask(idx, subIdx, 'skipped')}
							showSkip={shouldShowSkip(entry.task)}
							onDelete={
								entry.task.oneOffId
									? () => openDeleteModal(entry.task.oneOffId as number, entry.task.name)
									: null
							}
						/>
					{/each}
				{/if}
			</section>

			<HistoryList entries={todaysHistory} subtaskLabelsMap={subtaskLabelsMap} />
		</div>
	{/if}

	{#if showOneOffModal}
		<div
			class="modal-backdrop"
			role="button"
			tabindex="0"
			aria-label="Close add task dialog"
			on:click={closeOneOffModal}
			on:keydown={(event) => handleBackdropKey(event, closeOneOffModal)}
		>
			<div
				class="modal-card"
				role="dialog"
				aria-modal="true"
				tabindex="-1"
				on:click|stopPropagation
				on:keydown|stopPropagation
			>
				<header class="modal-header">
					<h3>Add today’s one-off action</h3>
					<button class="icon-btn" type="button" on:click={closeOneOffModal} aria-label="Close dialog">
						✕
					</button>
				</header>
				<form on:submit|preventDefault={submitOneOff} class="oneoff-form">
					<div class="form-grid">
						<label>
							<span>Title *</span>
							<input type="text" bind:value={newOneOff.title} placeholder="Action title" required />
						</label>
						<label>
							<span>Pipeline *</span>
							<select bind:value={pipelineSelect}>
								<option value="">Select pipeline</option>
								{#each pipelineOptions as option}
									<option value={option}>{option}</option>
								{/each}
								<option value="__custom">Custom…</option>
							</select>
						</label>
						<label>
							<span>Pillar *</span>
							<select bind:value={pillarSelect}>
								<option value="">Select pillar</option>
								{#each pillarOptions as option}
									<option value={option}>{option}</option>
								{/each}
								<option value="__custom">Custom…</option>
							</select>
						</label>
						<label>
							<span>Type</span>
							<select bind:value={newOneOff.type}>
								<option value="operational">Operational</option>
								<option value="retrospective">Retrospective</option>
								<option value="strategic">Strategic</option>
							</select>
						</label>
						<label>
							<span>Priority</span>
							<input
								type="number"
								min="0"
								inputmode="numeric"
								bind:value={newOneOff.priority}
								placeholder="Optional"
							/>
						</label>
						<label>
							<span>Time block</span>
							<input type="text" bind:value={newOneOff.time_block} placeholder="e.g., 14:00–14:30" />
						</label>
					</div>
					<label>
						<span>Kind</span>
						<select bind:value={newOneOffKind}>
							<option value="one-off">One-off (today)</option>
							<option value="recurring">Recurring</option>
						</select>
					</label>
					{#if newOneOffKind === 'one-off'}
						<label>
							<span>Due date *</span>
							<input type="date" bind:value={oneOffDueDate} />
						</label>
					{:else}
						<label>
							<span>Recurrence</span>
							<select bind:value={recurrenceFrequency}>
								<option value="daily">Daily</option>
								<option value="weekly">Weekly</option>
								<option value="monthly">Monthly</option>
								<option value="yearly">Yearly</option>
							</select>
						</label>
						{#if recurrenceFrequency === 'weekly'}
							<div class="chip-row">
								{#each ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as day}
									<button
										type="button"
										class={`chip ${recurrenceWeeklyDays.includes(day) ? 'on' : ''}`}
										on:click={() => {
											recurrenceWeeklyDays = recurrenceWeeklyDays.includes(day)
												? recurrenceWeeklyDays.filter((d) => d !== day)
												: [...recurrenceWeeklyDays, day];
										}}
									>
										{day}
									</button>
								{/each}
							</div>
						{:else if recurrenceFrequency === 'monthly'}
							<label>
								<span>Day of month</span>
								<input
									type="number"
									min="1"
									max="31"
									bind:value={recurrenceMonthlyDay}
									placeholder="1-31"
								/>
							</label>
						{:else if recurrenceFrequency === 'yearly'}
							<div class="form-grid">
								<label>
									<span>Month</span>
									<input
										type="number"
										min="1"
										max="12"
										bind:value={recurrenceYearMonth}
										placeholder="1-12"
									/>
								</label>
								<label>
									<span>Day</span>
									<input
										type="number"
										min="1"
										max="31"
										bind:value={recurrenceYearDay}
										placeholder="1-31"
									/>
								</label>
							</div>
						{/if}
					{/if}
					{#if pipelineSelect === '__custom' || pillarSelect === '__custom'}
						<div class="form-grid">
							{#if pipelineSelect === '__custom'}
								<label>
									<span>Custom pipeline *</span>
									<input
										type="text"
										bind:value={pipelineCustom}
										placeholder="e.g., ops, personal, health"
										required
									/>
								</label>
							{/if}
							{#if pillarSelect === '__custom'}
								<label>
									<span>Custom pillar *</span>
									<input
										type="text"
										bind:value={pillarCustom}
										placeholder="e.g., career, health"
										required
									/>
								</label>
							{/if}
						</div>
					{/if}
					<label class="full-row">
						<span>Notes</span>
						<textarea rows="2" bind:value={newOneOff.notes} placeholder="Context or checklist"></textarea>
					</label>
					<div class="form-actions">
						{#if createError}
							<div class="form-error" role="alert">{createError}</div>
						{/if}
						<button class="primary-btn" type="submit" disabled={creating}>
							{creating ? 'Adding…' : 'Add action'}
						</button>
					</div>
				</form>
			</div>
		</div>
	{/if}

	{#if showDeleteModal}
		<div
			class="modal-backdrop"
			role="button"
			tabindex="0"
			aria-label="Close delete dialog"
			on:click={closeDeleteModal}
			on:keydown={(event) => handleBackdropKey(event, closeDeleteModal)}
		>
			<div
				class="modal-card small"
				role="dialog"
				aria-modal="true"
				tabindex="-1"
				on:click|stopPropagation
				on:keydown|stopPropagation
			>
				<header class="modal-header">
					<h3>Delete one-off?</h3>
					<button class="icon-btn" type="button" on:click={closeDeleteModal} aria-label="Close dialog">
						✕
					</button>
				</header>
				<p class="confirm-text">Delete “{deleteTargetName}”? This cannot be undone.</p>
				<div class="form-actions space-between">
					<button class="ghost-btn" type="button" on:click={closeDeleteModal}>Cancel</button>
					<button class="danger-btn" type="button" on:click={confirmDeleteModal}>Delete</button>
				</div>
			</div>
		</div>
	{/if}

</div>

<style>
	:global(*) {
		margin: 0;
		padding: 0;
		box-sizing: border-box;
	}

	:global(body) {
		font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
		background: linear-gradient(180deg, light-dark(#f8fbff, #061b38) 0%, light-dark(#f4f7fb, #141e2b) 40%, light-dark(#eef2f7, #17202a) 100%);
		padding-bottom: 120px;
		color: light-dark(#0f172a, #b5c1de);
	}

	.page {
		min-height: 100vh;
	}

	.navbar {
		background: light-dark(#ffffff, #1a1e23);
		color: light-dark(#0f172a, #b5c1de);
		padding: 14px 20px;
		display: flex;
		justify-content: space-between;
		align-items: center;
		position: sticky;
		top: 0;
		z-index: 100;
		box-shadow: 0 2px 12px rgba(15, 23, 42, 0.08);
		border-bottom: 1px solid light-dark(#e2e8f0, #1b222d);
	}

	.navbar h1 {
		font-size: 19px;
		font-weight: 700;
	}

	.badges {
		display: flex;
		gap: 10px;
		align-items: center;
	}

	.summary-pill {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		background: light-dark(#fff7ed, #3a2306);
		color: light-dark(#9a3412, #d56944);
		border: 1px solid light-dark(#fed7aa, #502f0a);
		padding: 8px 12px;
		border-radius: 999px;
		font-weight: 700;
		font-size: 13px;
	}

	.summary-pill.streak.off {
		background: light-dark(#f8fafc, #151f29);
		color: light-dark(#475569, #78879d);
		border-color: light-dark(#e2e8f0, #1b222d);
	}

	.summary-pill.streak.on {
		background: light-dark(#fff7ed, #3a2306);
		color: light-dark(#9a3412, #d56944);
		border-color: light-dark(#fed7aa, #502f0a);
	}

	.pill-icon {
		font-size: 16px;
	}

	.content {
		padding: 16px 12px;
		max-width: 720px;
		margin: 0 auto;
	}

	.loading {
		color: light-dark(#666, #697991);
		text-align: center;
	}

	.alert {
		background: light-dark(#fff4e5, #3b2507);
		color: light-dark(#9c4a00, #ea903f);
		border: 1px solid light-dark(#ffd7a8, #513009);
		border-radius: 8px;
		padding: 10px 12px;
		margin-bottom: 12px;
		font-size: 14px;
	}

	.summary {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
		gap: 12px;
		margin: 10px 0 14px;
	}

	.summary-card {
		background: light-dark(white, #1a1e23);
		border-radius: 12px;
		padding: 14px 16px;
		box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
		border: 1px solid light-dark(#eef1f6, #191f29);
	}

	.summary-label {
		font-size: 12px;
		font-weight: 700;
		color: light-dark(#6b7280, #5e6981);
		text-transform: uppercase;
		letter-spacing: 0.05em;
		margin-bottom: 6px;
	}

	.summary-value {
		font-size: 28px;
		font-weight: 800;
		color: light-dark(#0f172a, #b5c1de);
	}

	.summary-sub {
		margin-top: 4px;
		color: light-dark(#6b7280, #5e6981);
		font-size: 13px;
	}

	.pill {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		border-radius: 999px;
		padding: 5px 9px;
		font-size: 11px;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.02em;
		background: light-dark(#f1f5f9, #16202a);
		color: light-dark(#0f172a, #b5c1de);
		border: 1px solid light-dark(#e2e8f0, #1b222d);
	}

	.pill.type {
		background: light-dark(#eff6ff, #061d39);
		border-color: light-dark(#dbeafe, #081f3d);
		color: light-dark(#1d4ed8, #2a4cac);
	}

	.pill.priority {
		background: light-dark(#fef3c7, #443809);
		border-color: light-dark(#fde68a, #5f4e0c);
		color: light-dark(#92400e, #da814b);
	}

	.pill.time {
		background: light-dark(#ecfeff, #06373a);
		border-color: light-dark(#cffafe, #093c41);
		color: light-dark(#0e7490, #4dbcda);
		text-transform: none;
		font-weight: 600;
	}

	.pill.muted {
		color: light-dark(#475569, #78879d);
		font-weight: 600;
	}

	.oneoff-form-card {
		margin: 8px 0 16px;
		background: light-dark(white, #1a1e23);
		border: 1px solid light-dark(#eef1f6, #191f29);
		border-radius: 12px;
		padding: 14px 16px;
		box-shadow: 0 2px 8px rgba(0, 0, 0, 0.06);
	}

	.oneoff-form {
		display: grid;
		gap: 10px;
	}

	.form-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
		gap: 10px;
	}

	label {
		display: grid;
		gap: 6px;
		font-size: 13px;
		color: light-dark(#334155, #8b9bb2);
		font-weight: 700;
	}

	input,
	select,
	textarea {
		border: 1px solid light-dark(#e2e8f0, #1b222d);
		border-radius: 8px;
		padding: 10px 12px;
		font-size: 14px;
		font-family: inherit;
		background: light-dark(#f8fafc, #151f29);
		color: light-dark(#0f172a, #b5c1de);
	}

	input:focus,
	select:focus,
	textarea:focus {
		outline: 2px solid light-dark(#93c5fd, #0c315a);
		background: light-dark(white, #1a1e23);
	}

	textarea {
		resize: vertical;
	}

	.full-row {
		width: 100%;
	}

	.form-actions {
		display: flex;
		align-items: center;
		gap: 10px;
		justify-content: flex-end;
	}

	.form-error {
		color: light-dark(#b91c1c, #c13232);
		background: light-dark(#fef2f2, #350a0a);
		border: 1px solid light-dark(#fecdd3, #420910);
		border-radius: 8px;
		padding: 8px 10px;
		font-size: 13px;
	}

	.primary-btn {
		border: none;
		background: light-dark(#2563eb, #20489f);
		color: light-dark(white, #1a1e23);
		padding: 10px 14px;
		border-radius: 10px;
		font-weight: 700;
		cursor: pointer;
		box-shadow: 0 2px 6px rgba(37, 99, 235, 0.25);
		transition: transform 0.08s ease, box-shadow 0.12s ease, background 0.12s ease;
	}

	.primary-btn:hover {
		background: light-dark(#1d4ed8, #2a4cac);
	}

	.primary-btn:active {
		transform: translateY(1px);
		box-shadow: 0 1px 3px rgba(37, 99, 235, 0.25);
	}

	.primary-btn:disabled {
		background: light-dark(#cbd5e1, #222b35);
		color: light-dark(#475569, #78879d);
		cursor: not-allowed;
		box-shadow: none;
	}

	.oneoff-add-button {
		width: 100%;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 10px;
		background: linear-gradient(90deg, light-dark(#2563eb, #20489f), light-dark(#1d4ed8, #2a4cac));
		border: 1px solid light-dark(#1d4ed8, #2a4cac);
		color: light-dark(white, #1a1e23);
		border-radius: 999px;
		padding: 12px 16px;
		box-shadow: 0 6px 16px rgba(37, 99, 235, 0.35);
		cursor: pointer;
		transition: transform 0.08s ease, box-shadow 0.12s ease, border-color 0.12s ease;
		margin: 8px 0 12px;
	}

	.oneoff-add-button:hover {
		transform: translateY(-1px);
		box-shadow: 0 8px 18px rgba(37, 99, 235, 0.4);
	}

	.oneoff-add-button:active {
		transform: translateY(1px);
		box-shadow: 0 3px 8px rgba(37, 99, 235, 0.35);
	}

	.action-section {
		margin-top: 14px;
	}

	.section-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin: 10px 4px 8px;
	}

	.section-title {
		font-size: 14px;
		font-weight: 800;
		color: light-dark(#1f2937, #aab7c9);
		text-transform: uppercase;
		letter-spacing: 0.06em;
	}

	.section-count {
		background: light-dark(#eef2f7, #17202a);
		color: light-dark(#475569, #78879d);
		border: 1px solid light-dark(#dce3ee, #1b2330);
		padding: 4px 10px;
		border-radius: 999px;
		font-size: 12px;
		font-weight: 800;
	}

	.section-empty {
		padding: 10px 12px;
		border-radius: 10px;
		border: 1px dashed light-dark(#d4dbe7, #1f2631);
		background: light-dark(#f8fafc, #151f29);
		color: light-dark(#475569, #78879d);
		font-size: 13px;
		margin-bottom: 8px;
	}

	.section-empty.muted {
		color: light-dark(#94a3b8, #3d4754);
		background: light-dark(#f9fafb, #1a1f24);
	}

	:global(.action-section.done .card) {
		opacity: 0.72;
		box-shadow: 0 1px 6px rgba(0, 0, 0, 0.06);
	}

	.oneoff-add-text {
		display: grid;
		gap: 4px;
		text-align: left;
	}

	.add-title {
		font-size: 15px;
		font-weight: 800;
	}

	.add-icon {
		font-size: 18px;
		font-weight: 800;
	}

	.modal-backdrop {
		position: fixed;
		inset: 0;
		background: rgba(15, 23, 42, 0.35);
		display: flex;
		align-items: center;
		justify-content: center;
		z-index: 200;
		padding: 14px;
	}

	.modal-card {
		background: light-dark(white, #1a1e23);
		border-radius: 12px;
		border: 1px solid light-dark(#e2e8f0, #1b222d);
		padding: 14px 16px;
		max-width: 640px;
		width: 100%;
		box-shadow: 0 10px 30px rgba(0, 0, 0, 0.12);
	}

	.modal-card.small {
		max-width: 360px;
	}

	.modal-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: 10px;
	}

	.modal-header h3 {
		font-size: 16px;
		font-weight: 800;
		color: light-dark(#0f172a, #b5c1de);
	}

	.icon-btn {
		border: none;
		background: transparent;
		font-size: 18px;
		cursor: pointer;
		color: light-dark(#475569, #78879d);
	}

	.icon-btn:hover {
		color: light-dark(#0f172a, #b5c1de);
	}

	.ghost-btn {
		border: 1px solid light-dark(#e2e8f0, #1b222d);
		background: light-dark(#f8fafc, #151f29);
		color: light-dark(#0f172a, #b5c1de);
		padding: 9px 12px;
		border-radius: 10px;
		font-weight: 700;
		cursor: pointer;
	}

	.danger-btn {
		border: 1px solid light-dark(#ef4444, #891b1b);
		background: light-dark(#fee2e2, #3b0808);
		color: light-dark(#b91c1c, #c13232);
		padding: 9px 12px;
		border-radius: 10px;
		font-weight: 700;
		cursor: pointer;
	}

	.confirm-text {
		font-size: 14px;
		color: light-dark(#0f172a, #b5c1de);
		margin: 8px 0 14px;
	}

	.form-actions.space-between {
		justify-content: space-between;
	}

	.chip-row {
		display: flex;
		gap: 6px;
		flex-wrap: wrap;
	}

	.chip {
		border: 1px solid light-dark(#e2e8f0, #1b222d);
		background: light-dark(#f8fafc, #151f29);
		color: light-dark(#0f172a, #b5c1de);
		border-radius: 999px;
		padding: 6px 10px;
		font-size: 12px;
		font-weight: 700;
		cursor: pointer;
		transition: all 0.12s ease;
	}

	.chip.on {
		background: light-dark(#2563eb, #20489f);
		color: light-dark(white, #1a1e23);
		border-color: light-dark(#1d4ed8, #2a4cac);
	}

	@media (max-width: 540px) {
		.oneoff-add-button {
			flex-direction: row;
			align-items: center;
		}
	}

	@media (max-width: 540px) {
		.navbar { flex-wrap: wrap; gap: 4px 8px; }
		.navbar h1 {
			font-size: 17px;
		}

		.content {
			padding: 14px 10px;
		}

		.badges {
			gap: 8px;
		}

		.summary-pill {
			padding: 7px 10px;
			font-size: 12px;
		}

		.summary {
			grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
		}
	}
</style>
