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
	export let onDelete: (() => void) | null = null;
	export let onSkipSubtask: (taskIdx: number, subtaskIdx: number) => void;
	export let showSkip: boolean = false;
	export let overdue: boolean = false;
	export let isOneOff: boolean = false;

	$: isPicked = task.subtasks.some((subtask) => subtask.completed);
	$: hasInProgress = task.subtasks.some((subtask) => subtask.status === 'in-progress');
	$: recurrenceIcon = isOneOff ? '📌' : '🔁';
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
				<div class="recurrence-pill" aria-label="Recurring task">
					<span class="pill-icon">{recurrenceIcon}</span>
					{recurrenceLabel}
				</div>
				{#if onDelete}
					<button class="delete-pill" type="button" on:click={onDelete} aria-label="Delete task">
						<span aria-hidden="true">✕</span> Remove
					</button>
				{/if}
			</div>
			{#if pillarLabel}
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
				{#each task.subtasks as subtask, subtaskIdx}
					<div class="subtask-actions">
						<button
							class={`play-btn ${subtask.status === 'in-progress' ? 'active' : ''}`}
							aria-label={subtask.status === 'in-progress' ? 'Action in progress' : 'Start timer'}
							on:click={() => onStartSubtask(taskIdx, subtaskIdx)}
							type="button"
							disabled={subtask.status === 'in-progress' || subtask.status === 'done' || subtask.status === 'skipped'}
						>
							<span class="btn-icon">{subtask.status === 'in-progress' ? '⏱' : '▶'}</span>
						</button>
						<button
							class={`check-btn ${subtask.status === 'done' ? 'done' : ''} ${subtask.status === 'skipped' ? 'skipped' : ''} ${subtask.status === 'in-progress' ? 'progress' : ''}`}
							aria-label={subtask.status === 'done'
								? 'Undo action'
								: subtask.status === 'in-progress'
									? 'Complete action'
									: 'Mark done'}
							on:click={() =>
								subtask.status === 'done'
									? onUndoSubtask(taskIdx, subtaskIdx)
									: onCompleteSubtask(taskIdx, subtaskIdx, 'done')}
							type="button"
						>
							<span class="btn-icon">{subtask.status === 'done' ? '✕' : '✓'}</span>
						</button>
						{#if showSkip || subtask.status === 'skipped'}
							<button
								class={`skip-btn ${subtask.status === 'skipped' ? 'on' : ''}`}
								type="button"
								aria-label={subtask.status === 'skipped' ? 'Undo skip' : 'Skip action'}
								on:click={() =>
									subtask.status === 'skipped'
										? onUndoSubtask(taskIdx, subtaskIdx)
										: onSkipSubtask(taskIdx, subtaskIdx)}
							>
								{subtask.status === 'skipped' ? '↺' : '⇥'}
							</button>
						{/if}
					</div>
				{/each}
			</div>
		</div>
	</header>
</section>

<style>
	.card {
		background: light-dark(white, #1a1e23);
		border-radius: 12px;
		margin-bottom: 15px;
		box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
		overflow: hidden;
		border: 1px solid light-dark(#eef1f6, #191f29);
	}

	.card.picked {
		background: light-dark(#ecfdf3, #0b351d);
		border-color: light-dark(#bbf7d0, #104522);
		box-shadow: 0 4px 14px rgba(16, 185, 129, 0.18);
	}

	.card.in-progress {
		background: light-dark(#fffbeb, #3a3006);
		border-color: light-dark(#fef3c7, #443809);
		box-shadow: 0 4px 14px rgba(234, 179, 8, 0.18);
	}

	.card-header {
		padding: 14px 16px;
		border-bottom: 1px solid light-dark(#f3f4f6, #1b1f25);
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
		color: light-dark(#172133, #adbad3);
	}

	.recurrence-pill,
	.overdue-pill,
	.pillar-pill {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		background: light-dark(#f1f5f9, #16202a);
		color: light-dark(#0f172a, #b5c1de);
		border: 1px solid light-dark(#e2e8f0, #1b222d);
		border-radius: 999px;
		padding: 6px 10px;
		font-size: 12px;
		font-weight: 700;
	}

	.pillar-pill {
		background: light-dark(#eef2ff, #061239);
		border-color: light-dark(#c7d2fe, #091544);
		color: light-dark(#4338ca, #3e3694);
	}

	.overdue-pill {
		background: light-dark(#fef2f2, #350a0a);
		border-color: light-dark(#fecdd3, #420910);
		color: light-dark(#b91c1c, #c13232);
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

	.btn-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
	}

	.play-btn {
		min-width: 42px;
		height: 42px;
		border-radius: 20px;
		border: 1px solid light-dark(#bfdbfe, #092447);
		background: light-dark(#eff6ff, #061d39);
		color: light-dark(#0f172a, #b5c1de);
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
		background: light-dark(#dbeafe, #081f3d);
		border-color: light-dark(#bfdbfe, #092447);
	}

	.play-btn:active:not(:disabled) {
		transform: translateY(1px);
		box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12);
		background: light-dark(#bfdbfe, #092447);
		border-color: light-dark(#93c5fd, #0c315a);
	}

	.play-btn.active {
		background: light-dark(#fff7ed, #3a2306);
		border-color: light-dark(#fdba74, #6b3d0d);
		color: light-dark(#9a3412, #d56944);
		box-shadow: 0 2px 6px rgba(251, 191, 36, 0.22);
	}

	.play-btn:disabled {
		background: light-dark(#e2e8f0, #1b222d);
		border-color: light-dark(#cbd5e1, #222b35);
		color: light-dark(#94a3b8, #3d4754);
		cursor: not-allowed;
		box-shadow: none;
	}

	.check-btn {
		min-width: 42px;
		height: 42px;
		border-radius: 20px;
		border: 1px solid light-dark(#c7eed8, #183b27);
		background: light-dark(#e9f9ef, #12301d);
		color: light-dark(#0f172a, #b5c1de);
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
		background: light-dark(#d9f3e6, #163425);
		border-color: light-dark(#b3e6cc, #1d4430);
	}

	.check-btn:active {
		transform: translateY(1px);
		box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12);
		background: light-dark(#b7e7d0, #1c4230);
		border-color: light-dark(#86d9b1, #275e43);
	}

	.check-btn.done {
		background: light-dark(#fecdd3, #420910);
		border-color: light-dark(#fca5a5, #510c0c);
		color: light-dark(#b91c1c, #c13232);
	}

	.check-btn.done:hover {
		background: light-dark(#fca5a5, #510c0c);
		border-color: light-dark(#ef4444, #891b1b);
		color: light-dark(#7f1d1d, #ca5f5f);
	}

	.check-btn.done:active {
		background: light-dark(#dc2626, #a02b2b);
		border-color: light-dark(#b91c1c, #c13232);
		color: light-dark(white, #1a1e23);
	}

	.check-btn.progress {
		background: light-dark(#d1fae5, #0d3d24);
		border-color: light-dark(#a7f3d0, #134e33);
		color: light-dark(#065f46, #7ae8c9);
		box-shadow: 0 2px 6px rgba(16, 185, 129, 0.18);
	}

	.check-btn.progress:hover {
		background: light-dark(#a7f3d0, #134e33);
		border-color: light-dark(#6ee7b7, #1e6d4e);
		color: light-dark(#064e3b, #8be9d1);
	}

	.check-btn.skipped {
		background: light-dark(#e2e8f0, #1b222d);
		border-color: light-dark(#cbd5e1, #222b35);
		color: light-dark(#0f172a, #b5c1de);
	}

	.skip-btn {
		height: 42px;
		border-radius: 12px;
		border: 1px dashed light-dark(#cbd5e1, #222b35);
		background: light-dark(white, #1a1e23);
		color: light-dark(#475569, #78879d);
		font-size: 13px;
		font-weight: 700;
		padding: 0 12px;
		cursor: pointer;
		transition: all 0.12s ease;
		margin-left: 6px;
	}

	.skip-btn:hover {
		border-color: light-dark(#94a3b8, #3d4754);
		color: light-dark(#0f172a, #b5c1de);
	}

	.skip-btn.on {
		background: light-dark(#f8fafc, #151f29);
		border-color: light-dark(#cbd5e1, #222b35);
		color: light-dark(#0f172a, #b5c1de);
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
		border: 1px solid light-dark(#e2e8f0, #1b222d);
		background: transparent;
		color: light-dark(#475569, #78879d);
		font-size: 12px;
		font-weight: 700;
		cursor: pointer;
		transition: all 0.12s ease;
	}

	.delete-pill:hover {
		background: light-dark(#fff1f2, #39060a);
		border-color: light-dark(#fecdd3, #420910);
		color: light-dark(#b91c1c, #c13232);
	}

	.delete-pill:focus-visible {
		outline: 2px solid light-dark(#fecdd3, #420910);
		outline-offset: 2px;
	}
</style>
