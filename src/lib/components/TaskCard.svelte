<script lang="ts">
	import type { SessionTask } from '$lib/types';

	export let task: SessionTask;
	export let taskIdx: number;
	export let onStartSubtask: (taskIdx: number, subtaskIdx: number) => void;
	export let onCompleteSubtask: (taskIdx: number, subtaskIdx: number, status?: 'done' | 'skipped') => void;
	export let onUndoSubtask: (taskIdx: number, subtaskIdx: number) => void;
	export let recurrenceLabel: string = 'Daily';
	export let pillarLabel: string | undefined = undefined;
	export let pillarEmoji: string | undefined = undefined;
	export let disabled = false;
	export let onEdit: (() => void) | null = null;
	export let blockedDay: string | undefined = undefined;
	export let onViewDay: (day: string) => void = () => {};
	export let onDelete: (() => void) | null = null;
	export let onSkipSubtask: (taskIdx: number, subtaskIdx: number) => void;
	export let showSkip: boolean = false;
	export let overdue: boolean = false;
	export let isOneOff: boolean = false;

	$: isPicked = task.subtasks.some((subtask) => subtask.completed);
	$: hasInProgress = task.subtasks.some((subtask) => subtask.status === 'in-progress');
	$: recurrenceIcon = task.archived ? '·' : isOneOff ? '📌' : '🔁';
</script>

<section class={`card ${isPicked ? 'picked' : ''} ${hasInProgress ? 'in-progress' : ''}`}>
	<header class="card-header">
		<div class="card-row top">
			<div class="pill-row">
				{#if overdue}
					<div class="overdue-pill" aria-label="Overdue task">
						<span class="pill-icon">🚨</span>
						Overdue
					</div>
				{/if}
				<div class="recurrence-pill" aria-label={task.archived ? 'Removed task' : isOneOff ? 'One-off task' : 'Recurring task'}>
					<span class="pill-icon">{recurrenceIcon}</span>
					{recurrenceLabel}
				</div>
				{#if onEdit}<button class="delete-pill" type="button" on:click={onEdit}>Edit task</button>{/if}
				{#if onDelete}
					<button class="delete-pill" type="button" on:click={onDelete} aria-label="Delete task">
						<span aria-hidden="true">✕</span> Remove
					</button>
				{/if}
			</div>
			{#if pillarLabel && pillarLabel.toLowerCase() !== 'unassigned'}
				<div class="pillar-pill" aria-label="Pillar">
					{#if pillarEmoji}
						<span class="pill-icon">{pillarEmoji}</span>
					{/if}
					{pillarLabel}
				</div>
			{/if}
		</div>
		<div class="card-row bottom">
			<div class="title-text">{task.name}</div>
			<div class="card-actions">
				{#if blockedDay}
					<button class="delete-pill" type="button" on:click={() => blockedDay && onViewDay(blockedDay)}>View entry · {blockedDay}</button>
				{:else}
					{#each task.subtasks as subtask}
						{@const idx = subtask.subtaskNumber - 1}
						{@const multi = (task.subtaskLabels?.length ?? 0) > 1 || idx > 0}
						{@const label = task.subtaskLabels?.[idx] || (multi ? 'Step ' + subtask.subtaskNumber : '')}
						<div class="step" role="group" aria-label={label || task.name}>
							{#if label}<span class="step-name">{label}</span>{/if}
							<div class="subtask-actions">
								{#if subtask.status === 'done'}
									<button {disabled} type="button" class="check-btn done" aria-label="Undo action" on:click={() => onUndoSubtask(taskIdx, idx)}>✕</button>
								{:else if subtask.status === 'skipped'}
									<button {disabled} type="button" class="skip-btn on" aria-label="Undo skip" on:click={() => onUndoSubtask(taskIdx, idx)}>↺</button>
								{:else if task.archived}
									<button {disabled} type="button" class="delete-pill" on:click={() => onUndoSubtask(taskIdx, idx)}>Undo timer</button>
								{:else}
									{@const running = subtask.status === 'in-progress'}
									<button class="play-btn" class:active={running} aria-label={running ? 'Action in progress' : 'Start timer'}
										type="button" disabled={disabled || running} on:click={() => onStartSubtask(taskIdx, idx)}>{running ? '⏱' : '▶'}</button>
									<button {disabled} class="check-btn" class:progress={running} aria-label={running ? 'Complete action' : 'Mark done'}
										type="button" on:click={() => onCompleteSubtask(taskIdx, idx, 'done')}>✓</button>
									{#if showSkip}
										<button {disabled} class="skip-btn" type="button" aria-label="Skip action" on:click={() => onSkipSubtask(taskIdx, idx)}>⇥</button>
									{/if}
								{/if}
							</div>
						</div>
					{/each}
				{/if}
			</div>
		</div>
		{#if task.notes || task.time_block || task.context || task.priority != null || (task.pipeline && task.pipeline !== 'inbox')}
			<details><summary>Task details</summary>
				{#if task.time_block}<p>Time block · {task.time_block}</p>{/if}
				{#if task.priority != null}<p>Priority · {task.priority}</p>{/if}
				{#if task.pipeline && task.pipeline !== 'inbox'}<p>Pipeline · {task.pipeline}</p>{/if}
				{#if task.context}<p>{task.context}</p>{/if}
				{#if task.notes}<p>{task.notes}</p>{/if}
			</details>
		{/if}
	</header>
</section>

<style>
	.card-row, .pill-row { flex-wrap: wrap; gap: .45rem; }
	.card-actions { flex-direction: column; max-width: 100%; }
	.step { display: flex; align-items: center; gap: .65rem; flex-wrap: wrap; justify-content: flex-end; }
	.step-name { font-size: .9rem; }
	.title-text, .step-name, details p { overflow-wrap: anywhere; }
	details summary { cursor: pointer; font-size: .88rem; }
	details p { margin: .4rem 0 0; white-space: pre-line; }
	@media (max-width: 520px) { .card-row.bottom { align-items: flex-start; flex-direction: column; } .step { justify-content: flex-start; } }

	.card {
		background: light-dark(white, var(--night-surface));
		border-radius: 12px;
		margin-bottom: 15px;
		box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
		overflow: hidden;
		border: 1px solid light-dark(#eef1f6, var(--night-line));
	}

	.card.picked {
		background: light-dark(#ecfdf3, var(--night-green-tint));
		border-color: light-dark(#bbf7d0, var(--night-green-line));
		box-shadow: 0 4px 14px rgba(16, 185, 129, 0.18);
	}

	.card.in-progress {
		background: light-dark(#fffbeb, var(--night-amber-tint));
		border-color: light-dark(#fef3c7, var(--night-amber-line));
		box-shadow: 0 4px 14px rgba(234, 179, 8, 0.18);
	}

	.card-header {
		padding: 14px 16px;
		border-bottom: 1px solid light-dark(#f3f4f6, var(--night-line));
		display: grid;
		grid-template-columns: 1fr;
		row-gap: 10px;
	}

	.card-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.title-text {
		display: inline-flex;
		align-items: center;
		font-size: 18px;
		font-weight: 600;
		color: light-dark(#172133, var(--night-text));
	}

	.recurrence-pill,
	.overdue-pill,
	.pillar-pill {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		background: light-dark(#f1f5f9, var(--night-raised));
		color: light-dark(#0f172a, var(--night-text));
		border: 1px solid light-dark(#e2e8f0, var(--night-line));
		border-radius: 999px;
		padding: 6px 10px;
		font-size: 12px;
		font-weight: 700;
	}

	.pillar-pill {
		background: light-dark(#eef2ff, var(--night-violet-tint));
		border-color: light-dark(#c7d2fe, var(--night-violet-line));
		color: light-dark(#4338ca, var(--night-violet));
	}

	.overdue-pill {
		background: light-dark(#fef2f2, var(--night-rose-tint));
		border-color: light-dark(#fecdd3, var(--night-rose-line));
		color: light-dark(#b91c1c, var(--night-rose));
	}

	.pill-icon {
		font-size: 14px;
	}

	.pill-row {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.card-actions {
		display: flex;
		gap: 10px;
	}

	.play-btn {
		min-width: 42px;
		height: 42px;
		border-radius: 20px;
		border: 1px solid light-dark(#bfdbfe, var(--night-blue-line));
		background: light-dark(#eff6ff, var(--night-blue-tint));
		color: light-dark(#0f172a, var(--night-text));
		font-size: 18px;
		font-weight: 800;
		cursor: pointer;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		transition: background 0.12s ease, color 0.12s ease, transform 0.08s ease, box-shadow 0.12s ease, border-color 0.12s ease;
		box-shadow: 0 2px 4px rgba(0, 0, 0, 0.08);
		padding: 0 10px;
		gap: 2px;
	}

	.play-btn:hover:not(:disabled) {
		background: light-dark(#dbeafe, var(--night-blue-hover));
		border-color: light-dark(#bfdbfe, var(--night-blue-line));
	}

	.play-btn:active:not(:disabled) {
		transform: translateY(1px);
		box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12);
		background: light-dark(#bfdbfe, var(--night-blue-hover));
		border-color: light-dark(#93c5fd, var(--night-blue-line));
	}

	.play-btn.active {
		background: light-dark(#fff7ed, var(--night-amber-tint));
		border-color: light-dark(#fdba74, var(--night-amber-line));
		color: light-dark(#9a3412, var(--night-amber));
		box-shadow: 0 2px 6px rgba(251, 191, 36, 0.22);
	}

	.play-btn:disabled {
		background: light-dark(#e2e8f0, var(--night-raised));
		border-color: light-dark(#cbd5e1, var(--night-control-line));
		color: light-dark(#94a3b8, var(--night-muted));
		cursor: not-allowed;
		box-shadow: none;
	}

	:global(html[data-platform-theme="dark"]) .play-btn.active:disabled {
		background: var(--night-amber-tint);
		border-color: var(--night-amber-line);
		color: var(--night-amber);
	}

	.check-btn {
		min-width: 42px;
		height: 42px;
		border-radius: 20px;
		border: 1px solid light-dark(#c7eed8, var(--night-green-line));
		background: light-dark(#e9f9ef, var(--night-green-tint));
		color: light-dark(#0f172a, var(--night-text));
		font-size: 18px;
		font-weight: 800;
		cursor: pointer;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		transition: background 0.12s ease, color 0.12s ease, transform 0.08s ease, box-shadow 0.12s ease, border-color 0.12s ease;
		box-shadow: 0 2px 4px rgba(0, 0, 0, 0.08);
		padding: 0 10px;
		gap: 2px;
	}

	.check-btn:hover {
		background: light-dark(#d9f3e6, var(--night-green-hover));
		border-color: light-dark(#b3e6cc, var(--night-green-line));
	}

	.check-btn:active {
		transform: translateY(1px);
		box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12);
		background: light-dark(#b7e7d0, var(--night-green-hover));
		border-color: light-dark(#86d9b1, var(--night-green-line));
	}

	.check-btn.done {
		background: light-dark(#fecdd3, var(--night-rose-tint));
		border-color: light-dark(#fca5a5, var(--night-rose-line));
		color: light-dark(#b91c1c, var(--night-rose));
	}

	.check-btn.done:hover {
		background: light-dark(#fca5a5, var(--night-rose-hover));
		border-color: light-dark(#ef4444, var(--night-rose-line));
		color: light-dark(#7f1d1d, var(--night-rose));
	}

	.check-btn.done:active {
		background: light-dark(#dc2626, var(--night-rose-tint));
		border-color: light-dark(#b91c1c, var(--night-rose-line));
		color: light-dark(white, var(--night-rose));
	}

	.check-btn.progress {
		background: light-dark(#d1fae5, var(--night-green-tint));
		border-color: light-dark(#a7f3d0, var(--night-green-line));
		color: light-dark(#065f46, var(--night-green));
		box-shadow: 0 2px 6px rgba(16, 185, 129, 0.18);
	}

	.check-btn.progress:hover {
		background: light-dark(#a7f3d0, var(--night-green-hover));
		border-color: light-dark(#6ee7b7, var(--night-green-line));
		color: light-dark(#064e3b, var(--night-green));
	}

	.skip-btn {
		height: 42px;
		border-radius: 12px;
		border: 1px dashed light-dark(#cbd5e1, var(--night-control-line));
		background: light-dark(white, var(--night-surface));
		color: light-dark(#475569, var(--night-muted));
		font-size: 13px;
		font-weight: 700;
		padding: 0 12px;
		cursor: pointer;
		transition: all 0.12s ease;
		margin-left: 6px;
	}

	.skip-btn:hover {
		border-color: light-dark(#94a3b8, var(--night-control-line));
		color: light-dark(#0f172a, var(--night-text));
	}

	.skip-btn.on {
		background: light-dark(#f8fafc, var(--night-inset));
		border-color: light-dark(#cbd5e1, var(--night-control-line));
		color: light-dark(#0f172a, var(--night-text));
	}

	.subtask-actions {
		display: flex;
		align-items: center;
		gap: 12px;
	}

	.delete-pill {
		padding: 4px 10px;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		border-radius: 999px;
		border: 1px solid light-dark(#e2e8f0, var(--night-line));
		background: transparent;
		color: light-dark(#475569, var(--night-muted));
		font-size: 12px;
		font-weight: 700;
		cursor: pointer;
		transition: all 0.12s ease;
	}

	.delete-pill:hover {
		background: light-dark(#fff1f2, var(--night-rose-tint));
		border-color: light-dark(#fecdd3, var(--night-rose-line));
		color: light-dark(#b91c1c, var(--night-rose));
	}

	.delete-pill:focus-visible {
		outline: 2px solid light-dark(#fecdd3, var(--night-rose));
		outline-offset: 2px;
	}
</style>
