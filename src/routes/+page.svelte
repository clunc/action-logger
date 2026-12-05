<script lang="ts">
	import { onMount } from 'svelte';
	import TaskCard from '$lib/components/TaskCard.svelte';
	import DayNavigation from '$lib/components/DayNavigation.svelte';
	import ExtraAction from '$lib/components/ExtraAction.svelte';
	import HistoryList from '$lib/components/HistoryList.svelte';
	import { saveActionEntry, deleteHistoryEntry, fetchHistory, moveHistoryEntry } from '$lib/api/history';
	import { createOneOffClient, deleteOneOffClient } from '$lib/api/oneOffs';
	import { createRecurringClient, listRecurringClient } from '$lib/api/recurring';
	import { groupSteps, historicalTasks, missedRoutines, nextOccurrence } from '$lib/agenda';
	import { createSession } from '$lib/tasks';
	import type { HistoryEntry, SessionTask, TaskTemplate, OneOffTask, RecurringTask } from '$lib/types';
	import { isOverdueOneOff, isOverdueRecurring } from '$lib/overdue';
	import { sortTemplatesByOverdue } from '$lib/taskSorting';
	import type { PageData } from './$types';
	import { invalidateAll, replaceState } from '$app/navigation';
	import { visibleOnDay } from '$lib/actionDay';
	import { entryDay, entryTimes, loggingDay, now, shiftDay, toDateString, todayIsoString } from '$lib/date';

	export let data: PageData;

	let history: HistoryEntry[] = [];
	let currentSession: SessionTask[] = [];
	let refreshedAt = now();
	let today = toDateString(refreshedAt);
	let selectedDay = today;
	let fetchGeneration = 0;
	let saving = false;
	let historyLoaded = false;
	$: dayLabel = selectedDay === today ? 'Today' : selectedDay;
	$: asOf = selectedDay === today ? refreshedAt : new Date(selectedDay + 'T23:59:59');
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
		time_block: '',
		priority: '',
		notes: ''
	};
	let showOneOffModal = false;
	let editingOneOff: OneOffTask | undefined;
	let view: 'day' | 'upcoming' = 'day';
	let notice = '';
	let catalogRequest = 0;
	$: catalogError = data.catalogError;
	async function refreshCatalog() {
		const generation = ++catalogRequest;
		try {
			const [one, recurring] = await Promise.all([fetch('/api/one-offs'), listRecurringClient()]);
			if (!one.ok) return;
			const result = await one.json();
			if (generation === catalogRequest && Array.isArray(result.tasks)) {
				oneOffs = result.tasks;
				recurringTasks = recurring;
			}
		} catch { /* Another focus will retry the catalog refresh. */ }
	}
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
	function isOverdueTemplate(task: TaskTemplate, hist: HistoryEntry[], isReady: boolean, date: Date) {
		if (task.isOneOff) return isOverdueOneOff(task.dueDate, date);
		if (!task.recurrence || !isReady) return false;
		return isOverdueRecurring({
			recurrence: task.recurrence, history: hist, taskId: task.id, taskName: task.name, now: date
		});
	}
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
	function updateDayUrl() {
		const url = new URL(window.location.href);
		if (selectedDay === today) url.searchParams.delete('day');
		else url.searchParams.set('day', selectedDay);
		replaceState(url, {});
	}

	function selectDay(day: string) {
		today = todayIsoString();
		if (saving || day > today) return;
		view = 'day';
		if (day === selectedDay) return;
		notice = '';
		selectedDay = day;
		updateDayUrl();
	}

	function swipeDays(node: HTMLElement) {
		let start: Touch | undefined;
		function begin(event: TouchEvent) {
			const target = event.target as Element;
			start = view === 'day' && !showOneOffModal && !showDeleteModal && event.touches.length === 1 && !target.closest('input, select, button, summary, a, textarea, form, [role=dialog], platform-theme-switch')
				? event.touches[0] : undefined;
		}
		function end(event: TouchEvent) {
			const touch = event.changedTouches[0];
			if (!start || !touch) return;
			const dx = touch.clientX - start.clientX;
			const dy = touch.clientY - start.clientY;
			start = undefined;
			if (ready && !event.touches.length && Math.abs(dx) >= 60 && Math.abs(dx) > 2 * Math.abs(dy)) {
				selectDay(shiftDay(selectedDay, dx > 0 ? -1 : 1));
			}
		}
		function cancel() { start = undefined; }
		node.addEventListener('touchstart', begin, { passive: true });
		node.addEventListener('touchend', end, { passive: true });
		node.addEventListener('touchcancel', cancel);
		return { destroy() {
			node.removeEventListener('touchstart', begin);
			node.removeEventListener('touchend', end);
			node.removeEventListener('touchcancel', cancel);
		} };
	}

	onMount(() => {
		today = todayIsoString();
		const requested = new URL(window.location.href).searchParams.get('day');
		selectedDay = loggingDay(requested, today);
		void syncHistory().then(() => {
			if (requested && selectedDay === today) updateDayUrl();
		});
		const poll = setInterval(syncHistory, 15000);
		const watcher = import.meta.env.DEV ? startTemplateWatcher() : null;
		window.addEventListener('focus', syncHistory);
		window.addEventListener('focus', refreshCatalog);
		return () => {
			++fetchGeneration;
			clearInterval(poll);
			if (watcher) clearInterval(watcher);
			window.removeEventListener('focus', syncHistory);
			window.removeEventListener('focus', refreshCatalog);
		};
	});

	async function syncHistory() {
		if (saving) return;
		const generation = ++fetchGeneration;
		try {
			const latest = await fetchHistory();
			if (generation !== fetchGeneration) return;
			refreshedAt = now();
			const nextToday = toDateString(refreshedAt);
			if (nextToday !== today) {
				const follow = selectedDay === today && !latest.some(h =>
					entryDay(h) === selectedDay && h.status === 'in-progress');
				today = nextToday;
				if (follow) selectedDay = nextToday;
				updateDayUrl();
			}
			history = latest;
			historyLoaded = true;
			loadError = '';
		} catch {
			if (generation === fetchGeneration) loadError = 'Could not refresh action history.';
		} finally {
			if (generation === fetchGeneration) ready = true;
		}
	}

	async function changeHistory(change: () => Promise<HistoryEntry[]>) {
		if (saving || !historyLoaded) return false;
		saving = true;
		++fetchGeneration;
		try {
			history = await change();
			loadError = '';
			return true;
		} catch (error) {
			try { history = await fetchHistory(); } catch { /* Keep the last confirmed state. */ }
			loadError = error instanceof Error ? error.message : 'Could not save action.';
			return false;
		} finally {
			saving = false;
		}
	}

	function setStatus(taskIdx: number, subtaskIdx: number, status: 'done' | 'skipped' | 'in-progress') {
		const task = currentSession[taskIdx];
		const subtask = task.subtasks.find(step => step.subtaskNumber === subtaskIdx + 1);
		if (!subtask || task.archived) return;
		const previous = subtask.status === 'scheduled' ? null : subtask.timestamp;
		const instant = now();
		const durationSeconds = status === 'done' && subtask.startedAt
			? Math.max(1, Math.round((instant.getTime() - Date.parse(subtask.startedAt)) / 1000))
			: 0;
		const entry: HistoryEntry = {
			taskId: task.id, task: task.name, subtaskNumber: subtask.subtaskNumber, durationSeconds,
			status, ...entryTimes(selectedDay, instant)
		};
		return changeHistory(() => saveActionEntry(entry, previous));
	}

	function addExtra(id: string, subtaskNumber: number, durationSeconds: number) {
		const task = catalog.find(t => t.id === id);
		if (!task) return Promise.resolve(false);
		const instant = now();
		const entry: HistoryEntry = {
			taskId: id, task: task.name, subtaskNumber, durationSeconds, status: 'done',
			...entryTimes(selectedDay, instant), recordedAt: instant.toISOString(), isExtra: true
		};
		return changeHistory(() => saveActionEntry(entry, null));
	}

	function removeEntry(entry: HistoryEntry) {
		return changeHistory(() => deleteHistoryEntry(entry));
	}

	async function moveEntry(entry: HistoryEntry, day: string) {
		const timestamp = entryTimes(day, new Date(entry.timestamp)).timestamp;
		if (!await changeHistory(() => moveHistoryEntry(entry, day, timestamp))) return false;
		selectDay(day);
		notice = `Completion moved to ${day}.`;
		return true;
	}

	function undoSubtask(taskIdx: number, subtaskIdx: number) {
		const task = currentSession[taskIdx];
		const subtask = task.subtasks.find(step => step.subtaskNumber === subtaskIdx + 1);
		if (!subtask) return;
		const entry = selectedHistory.find(h => !h.isExtra && h.timestamp === subtask.timestamp &&
			h.subtaskNumber === subtask.subtaskNumber && (h.taskId ? h.taskId === task.id : h.task === task.name));
		if (entry) void removeEntry(entry);
	}

	$: selectedHistory = history.filter(h => entryDay(h) === selectedDay && h.status !== 'scheduled')
		.sort((a, b) => Date.parse(b.recordedAt ?? b.timestamp) - Date.parse(a.recordedAt ?? a.timestamp));
	$: totalSubtasks = currentSession.reduce((sum, task) => sum + task.subtasks.length, 0);
	$: completedSubtasks = currentSession.reduce(
		(sum, task) => sum + task.subtasks.filter((subtask) => subtask.completed).length,
		0
	);
	$: completionPercent = totalSubtasks === 0 ? 0 : Math.round((completedSubtasks / totalSubtasks) * 100);
	const sections = [
		{ key: 'remaining', label: 'Remaining', style: 'active' },
		{ key: 'completed', label: 'Completed', style: 'done' },
		{ key: 'skipped', label: 'Skipped', style: 'skipped' }
	] as const;
	$: groups = sections.map(section => {
		const items = groupSteps(currentSession, section.key);
		return { ...section, items, count: items.reduce((sum, item) => sum + item.task.subtasks.length, 0) };
	});

	function streakLength(days: Set<string>, day: string) {
		let cursor = days.has(day) ? day : shiftDay(day, -1);
		let count = 0;
		while (days.has(cursor)) {
			count++;
			cursor = shiftDay(cursor, -1);
		}
		return count;
	}

	$: completedDays = new Set(history.filter(h => !h.status || h.status === 'done').map(entryDay));
	$: streakHasToday = completedDays.has(selectedDay);
	$: streakDays = streakLength(completedDays, selectedDay);
	$: activeDays = [...completedDays].filter(day =>
		day.startsWith(selectedDay.slice(0, 7)) && day <= selectedDay).length;
	$: monthlyAccordance = Math.round(100 * activeDays / Number(selectedDay.slice(-2)));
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
			priority: task.priority, pipeline: task.pipeline, time_block: task.time_block, context: task.context, notes: task.notes,
			recurrence: { frequency: 'daily' as const },
			isOneOff: true,
			oneOffId: task.id,
			dueDate: task.scheduled_for
		})
	);
	$: catalog = [...baseTemplates, ...recurringTasks.map(recurringToTemplate), ...oneOffTemplates];
	$: recurringCreated = new Map(recurringTasks.map(t => [`recurring-${t.id}`, toDateString(new Date(t.created_at))]));
	$: allTemplates = sortTemplatesByOverdue(
		catalog.filter(task => visibleOnDay(task, selectedDay, history, recurringCreated)), history, ready,
		(task, hist, isReady) => isOverdueTemplate(task, hist, isReady, asOf)
	);
	$: oneOffRecurrenceLabels = Object.fromEntries(
		oneOffs.map((task) => {
			const key = `oneoff-${task.id}`;
			if (!task.scheduled_for) return [key, 'One-off'];
			const isToday = task.scheduled_for === today;
			return [key, isToday ? 'One-off (today)' : `One-off (due ${task.scheduled_for})`];
		})
	);
	$: subtaskLabelsMap = catalog.reduce((acc, task) => {
		const labels = task.subtaskLabels ?? [];
		const key = templateKey(task);
		acc[key] = labels;
		if (!task.id) {
			acc[task.name] = labels;
		}
		return acc;
	}, {} as Record<string, string[] | undefined>);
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
	$: currentSession = [...createSession(allTemplates, history, selectedDay), ...historicalTasks(selectedHistory, catalog)];
	$: missed = missedRoutines(catalog, history, selectedDay, recurringCreated);
	$: oneOffDays = new Map(history.filter(h => h.taskId?.startsWith('oneoff-') && !h.isExtra && h.status !== 'scheduled')
		.map(h => [h.taskId, entryDay(h)]));
	$: upcoming = catalog.flatMap(task => {
		if (task.isOneOff && oneOffDays.has(task.id)) return [];
		const day = nextOccurrence(task, today);
		return day ? [{ task, day }] : [];
	}).sort((a, b) => a.day.localeCompare(b.day) || a.task.name.localeCompare(b.task.name));

	function validateOneOff() {
		const trimmedTitle = newOneOff.title.trim();
		const pipelineValue = pipelineSelect === '__custom' ? pipelineCustom.trim() : pipelineSelect.trim();
		const pillarValue = pillarSelect === '__custom' ? pillarCustom.trim() : pillarSelect.trim();
		if (!trimmedTitle) return 'Title is required';
		if (!pipelineValue && pipelineSelect === '__custom') return 'Enter a pipeline name';
		if (!pillarValue && pillarSelect === '__custom') return 'Enter a pillar name';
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
				if (!Number.isInteger(day) || day < 1 || day > new Date(2000, month, 0).getDate()) return 'Choose a valid day for this month';
			}
		}
		return '';
	}

	async function submitOneOff(event: Event) {
		event.preventDefault();
		if (creating) return;
		createError = '';
		const errorMsg = validateOneOff();
		if (errorMsg) {
			createError = errorMsg;
			return;
		}
		creating = true;
		try {
			const priorityNum = newOneOff.priority === '' ? undefined : Number(newOneOff.priority);
			const pipelineValue = pipelineSelect === '__custom' ? pipelineCustom.trim() : pipelineSelect.trim();
			const pillarValue = pillarSelect === '__custom' ? pillarCustom.trim() : pillarSelect.trim();
			const payload: any = {
				title: newOneOff.title.trim(),
				type: newOneOff.type,
				pipeline: pipelineValue || 'inbox',
				pillar: pillarValue || 'unassigned',
				context: editingOneOff?.context,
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
				notice = `${createdRecurring.title} saved · ${formatRecurrence(createdRecurring.recurrence)}.`;
			} else {
				const created = await createOneOffClient(payload, editingOneOff);
				oneOffs = [created, ...oneOffs.filter(t => t.id !== created.id)];
				if (created.scheduled_for > today) view = 'upcoming';
				notice = `${created.title} saved for ${created.scheduled_for}.`;
			}

			catalogRequest++;
			showOneOffModal = false;
		} catch (error: unknown) {
			await refreshCatalog();
			const message = error instanceof Error ? error.message : 'Could not save task.';
			createError = message;
		} finally {
			creating = false;
		}
	}

	function openOneOffModal(id?: number) {
		const task = oneOffs.find(item => item.id === id);
		editingOneOff = task;
		newOneOff = { title: task?.title ?? '', type: task?.type ?? 'operational',
			time_block: task?.time_block ?? '', priority: task?.priority?.toString() ?? '', notes: task?.notes ?? '' };
		newOneOffKind = 'one-off';
		pipelineSelect = task?.pipeline ?? '';
		pillarSelect = task?.pillar ?? '';
		pipelineCustom = pillarCustom = '';
		recurrenceFrequency = 'daily';
		recurrenceWeeklyDays = [];
		recurrenceMonthlyDay = recurrenceYearMonth = recurrenceYearDay = '';
		createError = '';
		oneOffDueDate = task?.scheduled_for ?? (view === 'upcoming' ? shiftDay(today, 1) : selectedDay);
		showOneOffModal = true;
	}

	function closeOneOffModal() {
		if (creating) return;
		showOneOffModal = false;
	}

	function focusDialog(node: HTMLElement) {
		const previous = document.activeElement as HTMLElement | null;
		(node.querySelector<HTMLElement>('input[type=text]') ?? node.querySelector<HTMLElement>('button'))?.focus();
		const onKey = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				event.preventDefault();
				showDeleteModal ? closeDeleteModal() : closeOneOffModal();
			}
			if (event.key !== 'Tab') return;
			const items = [...node.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea, summary')]
				.filter(el => el.getClientRects().length);
			const first = items[0], last = items[items.length - 1];
			if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
			else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
		};
		node.addEventListener('keydown', onKey);
		return { destroy() { node.removeEventListener('keydown', onKey); previous?.focus(); } };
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
		await deleteOneOff(deleteTargetId);
		closeDeleteModal();
	}

	function handleBackdropKey(event: KeyboardEvent, onClose: () => void) {
		if (event.key === 'Escape' || event.key === 'Enter' || event.key === ' ') {
			event.preventDefault();
			onClose();
		}
	}

	async function deleteOneOff(oneOffId: number) {
		try {
			await deleteOneOffClient(oneOffId);
			catalogRequest++;
			oneOffs = oneOffs.filter(o => o.id !== oneOffId);
		} catch {
			loadError = 'Could not delete task.';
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

	function startTemplateWatcher() {
		return setInterval(async () => {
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

	}
</script>

<svelte:head>
	<title>Action Logger</title>
</svelte:head>

<div class="page" use:swipeDays>
	<nav class="navbar">
		<h1>📋 Action Logger</h1>
			<div class="badges">
				<div class={`summary-pill streak ${streakHasToday ? 'on' : 'off'}`} aria-live="polite">
					<span class="pill-icon">{streakHasToday ? '🔥' : '🕯️'}</span>
					<span>{streakDays} day{streakDays === 1 ? '' : 's'} streak</span>
				</div>
				<div class="summary-pill" aria-live="polite">
					<span class="pill-icon">🎯</span>
					<span>{monthlyAccordance}% days active</span>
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
				<div class="alert" role="alert">{loadError}</div>
			{/if}
			{#if catalogError}<p class="alert" role="alert">{catalogError}</p>{/if}
			<nav class="view-nav" aria-label="Action views">
				<button type="button" aria-pressed={view === 'day'} on:click={() => view = 'day'}>Day</button>
				<button type="button" aria-pressed={view === 'upcoming'} on:click={() => view = 'upcoming'}>Upcoming</button>
			</nav>
			{#if notice}<p class="notice" role="status">{notice}</p>{/if}
			{#if view === 'day'}
				<DayNavigation day={selectedDay} {today} onSelect={selectDay} />
				<section class="summary">
					<div class="summary-card">
						<div class="summary-label">Planned completion</div>
						<div class="summary-value">{completionPercent}%</div>
						<div class="summary-sub">{completedSubtasks} / {totalSubtasks} steps</div>
					</div>
					<div class="summary-card">
						<div class="summary-label">Streak</div><div class="summary-value">{streakDays}</div>
						<div class="summary-sub">{streakHasToday ? 'Active this day' : 'No completion this day'}</div>
					</div>
					<div class="summary-card">
						<div class="summary-label">Days active this month</div><div class="summary-value">{activeDays}</div>
						<div class="summary-sub">of {Number(selectedDay.slice(-2))} days elapsed</div>
					</div>
				</section>
			{/if}
			<button class="oneoff-add-button" type="button" disabled={Boolean(catalogError)} on:click={() => openOneOffModal()}>
				<span aria-hidden="true" class="add-icon">＋</span><span class="add-title">Add task</span>
			</button>
			{#if view === 'upcoming'}
				<section class="action-section">
					<h2 class="section-title">Upcoming</h2>
					<p class="section-empty">Future one-offs and the next date for each routine.</p>
					{#each upcoming as item (templateKey(item.task))}
						<article class="agenda-row">
							<div><strong>{item.task.name}</strong><p><time>{item.day}</time> · {item.task.isOneOff ? 'One-off' : formatRecurrence(item.task.recurrence)}</p>
								{#if item.task.time_block}<p>{item.task.time_block}</p>{/if}
								{#if item.task.notes}<p class="task-notes">{item.task.notes}</p>{/if}
							</div>
							{#if item.task.oneOffId}<button type="button" class="ghost-btn" on:click={() => openOneOffModal(item.task.oneOffId)}>Edit task</button>{/if}
						</article>
					{:else}<p>No upcoming tasks.</p>{/each}
				</section>
			{:else}
				{#key selectedDay}
					{#if catalog.length}<ExtraAction templates={catalog} {dayLabel} onLog={addExtra} />{/if}
				{/key}
				{#if missed.length}
					<details class="missed"><summary>Missed routines ({missed.length})</summary>
						{#each missed as item}
							<div class="agenda-row"><div><strong>{item.name}</strong><p>{item.days.length} missed {item.days.length === 1 ? 'date' : 'dates'}</p></div>
								{#if item.days.length === 1}
									<button type="button" class="ghost-btn" on:click={() => selectDay(item.days[0])}>Review {item.days[0]}</button>
								{:else}
									<select class="ghost-btn" aria-label={'Review missed dates for ' + item.name} on:change={e => selectDay(e.currentTarget.value)}>
										<option value="">Review a date…</option>
										{#each item.days as date}<option value={date}>{date}</option>{/each}
									</select>
								{/if}
							</div>
						{/each}
					</details>
				{/if}
				{#if selectedHistory.length}<a class="history-link" href="#action-history">Day history ↓</a>{/if}
				{#each groups as group (group.key)}
					<section class={'action-section ' + group.style}>
						<div class="section-header"><h2 class="section-title">{group.label}</h2><span class="section-count">{group.count}</span></div>
						{#each group.items as entry (templateKey(entry.task))}
							<TaskCard task={entry.task} taskIdx={entry.taskIdx}
								recurrenceLabel={entry.task.archived ? 'Removed task' : recurrenceLabels[templateKey(entry.task)] ?? 'Recurring'}
								isOneOff={Boolean(entry.task.isOneOff)} overdue={group.key === 'remaining' && isOverdueTemplate(entry.task, history, ready, asOf)}
								pillarLabel={entry.task.pillar} pillarEmoji={entry.task.pillarEmoji} disabled={saving || !historyLoaded || Boolean(catalogError)}
								onStartSubtask={(i, j) => setStatus(i, j, 'in-progress')} onCompleteSubtask={(i, j) => setStatus(i, j, 'done')}
								onUndoSubtask={undoSubtask} onSkipSubtask={(i, j) => setStatus(i, j, 'skipped')} showSkip={group.key === 'remaining'}
								blockedDay={entry.task.isOneOff && group.key === 'remaining' && oneOffDays.get(entry.task.id) !== selectedDay ? oneOffDays.get(entry.task.id) : undefined}
								onViewDay={selectDay} onEdit={entry.task.oneOffId ? () => openOneOffModal(entry.task.oneOffId) : null}
								onDelete={entry.task.oneOffId ? () => openDeleteModal(entry.task.oneOffId as number, entry.task.name) : null} />
						{:else}<p class="section-empty">No {group.label.toLowerCase()} steps.</p>{/each}
					</section>
				{/each}
				<HistoryList entries={selectedHistory} {dayLabel} {today} {subtaskLabelsMap} onRemoveExtra={removeEntry} onMove={moveEntry} />
			{/if}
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
				class="modal-card" aria-labelledby="task-dialog-title"
				role="dialog" use:focusDialog
				aria-modal="true"
				tabindex="-1"
				on:click|stopPropagation
				on:keydown|stopPropagation
			>
				<header class="modal-header">
					<h3 id="task-dialog-title">{editingOneOff ? 'Edit task' : 'Add task'}</h3>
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
					{#if newOneOffKind === 'one-off'}
						<label>
							<span>Due date *</span>
							<input type="date" bind:value={oneOffDueDate} />
						</label>
					{/if}
					</div>
					<details class="task-options"><summary>Schedule and details</summary>
					<div class="form-grid">
						<label>
							<span>Pipeline</span>
							<select bind:value={pipelineSelect}>
								<option value="">Inbox</option>
								{#each pipelineOptions as option}
									<option value={option}>{option}</option>
								{/each}
								<option value="__custom">Custom…</option>
							</select>
						</label>
						<label>
							<span>Pillar</span>
							<select bind:value={pillarSelect}>
								<option value="">Unassigned</option>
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
						<select bind:value={newOneOffKind} disabled={Boolean(editingOneOff)}>
							<option value="one-off">One-off</option>
							<option value="recurring">Recurring</option>
						</select>
					</label>
					{#if newOneOffKind === 'recurring'}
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
					</details>
					<div class="form-actions">
						{#if createError}
							<div class="form-error" role="alert">{createError}</div>
						{/if}
						<button class="primary-btn" type="submit" disabled={creating}>
							{creating ? 'Saving…' : editingOneOff ? 'Save changes' : 'Add action'}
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
				class="modal-card small" aria-labelledby="delete-dialog-title"
				role="dialog" use:focusDialog
				aria-modal="true"
				tabindex="-1"
				on:click|stopPropagation
				on:keydown|stopPropagation
			>
				<header class="modal-header">
					<h3 id="delete-dialog-title">Delete one-off?</h3>
					<button class="icon-btn" type="button" on:click={closeDeleteModal} aria-label="Close dialog">
						✕
					</button>
				</header>
				<p class="confirm-text">Delete “{deleteTargetName}”? Logged history will stay on its credited day.</p>
				<div class="form-actions space-between">
					<button class="ghost-btn" type="button" on:click={closeDeleteModal}>Cancel</button>
					<button class="danger-btn" type="button" on:click={confirmDeleteModal}>Delete</button>
				</div>
			</div>
		</div>
	{/if}

</div>

<style>
	.view-nav { display: flex; gap: .3rem; margin-bottom: 1rem; }
	.view-nav button { border: 1px solid light-dark(#cbd5e1,var(--night-line)); background: light-dark(white,var(--night-surface)); color: inherit; border-radius: 8px; padding: .65rem 1rem; min-height: 44px; cursor: pointer; }
	.view-nav button[aria-pressed=true] { background: light-dark(#e4efff,var(--night-blue-tint)); color: light-dark(#1e487e,var(--night-blue)); font-weight: 700; }
	.notice, .history-link { display: block; margin: .5rem 0 1rem; }
	.history-link { color: light-dark(#245782,var(--night-blue)); }
	.missed { margin-bottom: .75rem; background: light-dark(white,var(--night-surface)); border: 1px solid light-dark(#d5deea,var(--night-line)); border-radius: 12px; }
	.missed summary, .task-options summary { padding: .85rem; cursor: pointer; font-weight: 650; }
	.task-options[open] > :global(*) { margin-bottom: .65rem; }
	.agenda-row { padding: .75rem; display: flex; gap: .6rem; align-items: center; justify-content: space-between; border-top: 1px solid light-dark(#d5deea,var(--night-line)); overflow-wrap: anywhere; }
	.agenda-row p { font-size: .9rem; margin-top: .2rem; }
	.agenda-row button { flex-shrink: 0; min-height: 44px; }
	.task-notes { white-space: pre-line; }
	.modal-card { max-height: 90dvh; overflow-y: auto; }

	:global(*) {
		margin: 0;
		padding: 0;
		box-sizing: border-box;
	}

	:global(body) {
		font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
		background: linear-gradient(180deg, light-dark(#f8fbff, var(--night-page-top)) 0%, light-dark(#f4f7fb, var(--night-page-middle)) 40%, light-dark(#eef2f7, var(--night-page)) 100%);
		padding-bottom: 120px;
		color: light-dark(#0f172a, var(--night-text));
	}

	.page {
		min-height: 100vh;
	}

	.navbar {
		background: light-dark(#ffffff, var(--night-surface));
		color: light-dark(#0f172a, var(--night-text));
		padding: 14px 20px;
		display: flex;
		justify-content: space-between;
		align-items: center;
		position: sticky;
		top: 0;
		z-index: 100;
		box-shadow: 0 2px 12px rgba(15, 23, 42, 0.08);
		border-bottom: 1px solid light-dark(#e2e8f0, var(--night-line));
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
		background: light-dark(#fff7ed, var(--night-amber-tint));
		color: light-dark(#9a3412, var(--night-amber));
		border: 1px solid light-dark(#fed7aa, var(--night-amber-line));
		padding: 8px 12px;
		border-radius: 999px;
		font-weight: 700;
		font-size: 13px;
	}

	.summary-pill.streak.off {
		background: light-dark(#f8fafc, var(--night-inset));
		color: light-dark(#475569, var(--night-muted));
		border-color: light-dark(#e2e8f0, var(--night-line));
	}

	.summary-pill.streak.on {
		background: light-dark(#fff7ed, var(--night-amber-tint));
		color: light-dark(#9a3412, var(--night-amber));
		border-color: light-dark(#fed7aa, var(--night-amber-line));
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
		color: light-dark(#666, var(--night-muted));
		text-align: center;
	}

	.alert {
		background: light-dark(#fff4e5, var(--night-amber-tint));
		color: light-dark(#9c4a00, var(--night-amber));
		border: 1px solid light-dark(#ffd7a8, var(--night-amber-line));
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
		background: light-dark(white, var(--night-surface));
		border-radius: 12px;
		padding: 14px 16px;
		box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
		border: 1px solid light-dark(#eef1f6, var(--night-line));
	}

	.summary-label {
		font-size: 12px;
		font-weight: 700;
		color: light-dark(#6b7280, var(--night-muted));
		text-transform: uppercase;
		letter-spacing: 0.05em;
		margin-bottom: 6px;
	}

	.summary-value {
		font-size: 28px;
		font-weight: 800;
		color: light-dark(#0f172a, var(--night-text));
	}

	.summary-sub {
		margin-top: 4px;
		color: light-dark(#6b7280, var(--night-muted));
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
		background: light-dark(#f1f5f9, var(--night-raised));
		color: light-dark(#0f172a, var(--night-text));
		border: 1px solid light-dark(#e2e8f0, var(--night-line));
	}

	.pill.type {
		background: light-dark(#eff6ff, var(--night-blue-tint));
		border-color: light-dark(#dbeafe, var(--night-blue-line));
		color: light-dark(#1d4ed8, var(--night-blue));
	}

	.pill.priority {
		background: light-dark(#fef3c7, var(--night-amber-tint));
		border-color: light-dark(#fde68a, var(--night-amber-line));
		color: light-dark(#92400e, var(--night-amber));
	}

	.pill.time {
		background: light-dark(#ecfeff, var(--night-teal-tint));
		border-color: light-dark(#cffafe, var(--night-teal-line));
		color: light-dark(#0e7490, var(--night-teal));
		text-transform: none;
		font-weight: 600;
	}

	.pill.muted {
		color: light-dark(#475569, var(--night-muted));
		font-weight: 600;
	}

	.oneoff-form-card {
		margin: 8px 0 16px;
		background: light-dark(white, var(--night-surface));
		border: 1px solid light-dark(#eef1f6, var(--night-line));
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
		color: light-dark(#334155, var(--night-secondary));
		font-weight: 700;
	}

	input,
	select,
	textarea {
		border: 1px solid light-dark(#e2e8f0, var(--night-line));
		border-radius: 8px;
		padding: 10px 12px;
		font-size: 14px;
		font-family: inherit;
		background: light-dark(#f8fafc, var(--night-inset));
		color: light-dark(#0f172a, var(--night-text));
	}

	input:focus,
	select:focus,
	textarea:focus {
		outline: 2px solid light-dark(#93c5fd, var(--night-blue));
		background: light-dark(white, var(--night-surface));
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
		color: light-dark(#b91c1c, var(--night-rose));
		background: light-dark(#fef2f2, var(--night-rose-tint));
		border: 1px solid light-dark(#fecdd3, var(--night-rose-line));
		border-radius: 8px;
		padding: 8px 10px;
		font-size: 13px;
	}

	.primary-btn {
		border: none;
		background: light-dark(#2563eb, var(--night-action));
		color: white;
		padding: 10px 14px;
		border-radius: 10px;
		font-weight: 700;
		cursor: pointer;
		box-shadow: 0 2px 6px light-dark(rgba(37, 99, 235, 0.25), rgb(4 10 18 / 25%));
		transition: transform 0.08s ease, box-shadow 0.12s ease, background 0.12s ease;
	}

	.primary-btn:hover {
		background: light-dark(#1d4ed8, var(--night-blue-pressed));
	}

	.primary-btn:active {
		transform: translateY(1px);
		box-shadow: 0 1px 3px light-dark(rgba(37, 99, 235, 0.25), rgb(4 10 18 / 25%));
	}

	.primary-btn:disabled {
		background: light-dark(#cbd5e1, var(--night-raised));
		color: light-dark(#475569, var(--night-muted));
		cursor: not-allowed;
		box-shadow: none;
	}

	.oneoff-add-button {
		width: 100%;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 10px;
		background: linear-gradient(90deg, light-dark(#2563eb, var(--night-action)), light-dark(#1d4ed8, var(--night-blue-pressed)));
		border: 1px solid light-dark(#1d4ed8, var(--night-blue-line));
		color: white;
		border-radius: 999px;
		padding: 12px 16px;
		box-shadow: 0 6px 16px light-dark(rgba(37, 99, 235, 0.35), rgb(4 10 18 / 32%));
		cursor: pointer;
		transition: transform 0.08s ease, box-shadow 0.12s ease, border-color 0.12s ease;
		margin: 8px 0 12px;
	}

	.oneoff-add-button:hover {
		transform: translateY(-1px);
		box-shadow: 0 8px 18px light-dark(rgba(37, 99, 235, 0.4), rgb(4 10 18 / 45%));
	}

	.oneoff-add-button:active {
		transform: translateY(1px);
		box-shadow: 0 3px 8px light-dark(rgba(37, 99, 235, 0.35), rgb(4 10 18 / 32%));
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
		color: light-dark(#1f2937, var(--night-text));
		text-transform: uppercase;
		letter-spacing: 0.06em;
	}

	.section-count {
		background: light-dark(#eef2f7, var(--night-page));
		color: light-dark(#475569, var(--night-muted));
		border: 1px solid light-dark(#dce3ee, var(--night-line));
		padding: 4px 10px;
		border-radius: 999px;
		font-size: 12px;
		font-weight: 800;
	}

	.section-empty {
		padding: 10px 12px;
		border-radius: 10px;
		border: 1px dashed light-dark(#d4dbe7, var(--night-line));
		background: light-dark(#f8fafc, var(--night-inset));
		color: light-dark(#475569, var(--night-muted));
		font-size: 13px;
		margin-bottom: 8px;
	}

	.section-empty.muted {
		color: light-dark(#94a3b8, var(--night-muted));
		background: light-dark(#f9fafb, var(--night-inset));
	}

	:global(.action-section.done .card) {
		opacity: 0.72;
		box-shadow: 0 1px 6px rgba(0, 0, 0, 0.06);
	}

	:global(html[data-platform-theme="dark"] .action-section.done .card) {
		opacity: 1;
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
		background: light-dark(white, var(--night-surface));
		border-radius: 12px;
		border: 1px solid light-dark(#e2e8f0, var(--night-line));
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
		color: light-dark(#0f172a, var(--night-text));
	}

	.icon-btn {
		border: none;
		background: transparent;
		font-size: 18px;
		cursor: pointer;
		color: light-dark(#475569, var(--night-muted));
	}

	.icon-btn:hover {
		color: light-dark(#0f172a, var(--night-text));
	}

	.ghost-btn {
		border: 1px solid light-dark(#e2e8f0, var(--night-line));
		background: light-dark(#f8fafc, var(--night-inset));
		color: light-dark(#0f172a, var(--night-text));
		padding: 9px 12px;
		border-radius: 10px;
		font-weight: 700;
		cursor: pointer;
	}

	.danger-btn {
		border: 1px solid light-dark(#ef4444, var(--night-rose-line));
		background: light-dark(#fee2e2, var(--night-rose-tint));
		color: light-dark(#b91c1c, var(--night-rose));
		padding: 9px 12px;
		border-radius: 10px;
		font-weight: 700;
		cursor: pointer;
	}

	.confirm-text {
		font-size: 14px;
		color: light-dark(#0f172a, var(--night-text));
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
		border: 1px solid light-dark(#e2e8f0, var(--night-line));
		background: light-dark(#f8fafc, var(--night-inset));
		color: light-dark(#0f172a, var(--night-text));
		border-radius: 999px;
		padding: 6px 10px;
		font-size: 12px;
		font-weight: 700;
		cursor: pointer;
		transition: all 0.12s ease;
	}

	.chip.on {
		background: light-dark(#2563eb, var(--night-action));
		color: white;
		border-color: light-dark(#1d4ed8, var(--night-blue-line));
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
