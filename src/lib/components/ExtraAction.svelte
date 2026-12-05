<script lang="ts">
	import type { TaskTemplate } from '$lib/types';

	export let templates: TaskTemplate[];
	export let dayLabel: string;
	export let onLog: (taskId: string, subtask: number, seconds: number) => Promise<boolean>;
	let open = false;
	let selectedId = templates[0]?.id ?? '';
	let subtask = 1;
	let seconds: number | undefined = templates[0]?.defaultDurationSeconds;
	let saving = false;
	let confirmation = '';
	$: selected = templates.find((action) => action.id === selectedId);

	function selectTask(event: Event) {
		selectedId = (event.currentTarget as HTMLSelectElement).value;
		subtask = 1;
		seconds = templates.find((action) => action.id === selectedId)?.defaultDurationSeconds;
	}

	async function save() {
		if (saving || !selected || (seconds != null && (!Number.isInteger(seconds) || seconds < 0))) return;
		saving = true;
		try {
			const name = selected.name;
			if (await onLog(selectedId, subtask, seconds ?? 0)) {
				confirmation = `Added ${name} to ${dayLabel}.`;
				open = false;
			}
		} finally {
			saving = false;
		}
	}
</script>

<details bind:open>
	<summary>Add extra action</summary>
	<form on:submit|preventDefault={save}>
		<div class="field">
			<label for="extra-task">Action</label>
			<select id="extra-task" value={selectedId} on:change={selectTask} required>
				{#each templates as action}<option value={action.id}>{action.name}</option>{/each}
			</select>
		</div>
		{#if (selected?.subtaskLabels?.length ?? 0) > 1 || selected?.subtaskLabels?.[0]}
			<div class="field">
				<label for="extra-subtask">Subtask</label>
				<select id="extra-subtask" bind:value={subtask}>
					{#each selected?.subtaskLabels ?? [] as label, i}<option value={i + 1}>{label || 'Subtask ' + (i + 1)}</option>{/each}
				</select>
			</div>
		{/if}
		<div class="field">
			<label for="extra-seconds">Duration in seconds (optional)</label>
			<input id="extra-seconds" type="number" min="0" step="1" bind:value={seconds} />
		</div>
		<button type="submit" disabled={saving}>Log extra action for {dayLabel}</button>
	</form>
</details>
{#if confirmation && !open}<p role="status">{confirmation}</p>{/if}

<style>
	details { background: light-dark(white, var(--night-surface)); border: 1px solid light-dark(#d5deea, var(--night-line)); border-radius: 12px; margin-bottom: 15px; }
	p { color: light-dark(#295840, var(--night-green)); margin: -4px 0 12px; font-size: 14px; }
	summary { padding: 14px 16px; font-weight: 650; color: light-dark(#234879, var(--night-blue)); cursor: pointer; }
	form { display: grid; gap: 12px; padding: 0 16px 16px; }
	.field { display: grid; gap: 4px; font-size: 13px; font-weight: 600; }
	select, input, button { font: inherit; padding: 8px; border: 1px solid light-dark(#aebaca, var(--night-control-line)); border-radius: 8px; min-height: 44px; min-width: 0; width: 100%; }
	button { color: light-dark(white, var(--night-ink)); border: 0; background: light-dark(#205daa, var(--night-blue)); font-weight: 650; cursor: pointer; }
</style>
