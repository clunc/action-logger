<script lang="ts">
	import type { HistoryEntry } from '$lib/types';
	import { formatTimestamp } from '$lib/tasks';

export let dayLabel = 'Today';
export let onRemoveExtra: (entry: HistoryEntry) => void;
export let entries: HistoryEntry[] = [];
export let subtaskLabelsMap: Record<string, string[] | undefined> = {};

const formatEntryLabel = (entry: HistoryEntry) => {
	const key = entry.taskId ?? entry.task;
	const labels = subtaskLabelsMap[key];
	const label = labels?.[entry.subtaskNumber - 1];
	return label ? `${entry.task} - ${label}` : entry.task;
};
</script>

{#if entries.length > 0}
	<section class="history-section">
		<div class="history-title">{dayLabel} · Actions</div>
		{#each entries as entry}
			<article class="history-card">
				<div class="history-header">
					<span class="history-exercise">{formatEntryLabel(entry)}{entry.isExtra ? ' · Extra' : ''}</span>
					<span class="history-date">{formatTimestamp(entry.timestamp)}</span>
				</div>
				{#if entry.recordedAt}
					<div class="entry-time">Recorded {new Date(entry.recordedAt).toLocaleString()}</div>
				{/if}
				<div class="history-set">
					{#if entry.status === 'skipped'}
						Skipped
					{:else if entry.status === 'in-progress'}
						In progress
					{:else if entry.durationSeconds > 0}
						Completed in {entry.durationSeconds} seconds
					{:else}
						Completed
					{/if}
				</div>
				{#if entry.isExtra}
					<button type="button" on:click={() => onRemoveExtra(entry)}>Undo extra action</button>
				{/if}
			</article>
		{/each}
	</section>
{/if}

<style>
	.entry-time { font-size: .85rem; margin-bottom: .35rem; }
	button { min-height: 44px; padding: 0 .75rem; cursor: pointer; }
	.history-section {
		margin-top: 30px;
	}

	.history-title {
		font-size: 18px;
		font-weight: 600;
		margin-bottom: 15px;
		color: light-dark(#333, var(--night-text));
	}

	.history-card {
		background: light-dark(white, var(--night-surface));
		border-radius: 12px;
		margin-bottom: 10px;
		padding: 15px 16px;
		box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
	}

	.history-header {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 8px;
		margin-bottom: 10px;
	}

	.history-exercise {
		font-weight: 600;
		color: light-dark(#333, var(--night-text));
	}

	.history-date {
		font-size: 13px;
		color: light-dark(#999, var(--night-muted));
	}

	.history-set {
		font-size: 14px;
		color: light-dark(#666, var(--night-muted));
		padding: 4px 0;
	}

	@media (max-width: 540px) {
		.history-header {
			flex-direction: column;
			align-items: flex-start;
		}

		.history-date {
			font-size: 12px;
		}
	}
</style>
