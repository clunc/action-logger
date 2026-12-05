<script lang="ts">
	import { shiftDay } from '$lib/date';

	export let day: string;
	export let today: string;
	export let onSelect: (date: string) => void;

	$: label = new Date(`${day}T12:00:00`).toLocaleDateString(undefined, {
		weekday: 'short', month: 'short', day: 'numeric', year: 'numeric'
	});
</script>

<nav class="day-nav" aria-label="Logging day">
	<button type="button" aria-label="Previous day" on:click={() => onSelect(shiftDay(day, -1))}>‹</button>
	<strong aria-live="polite">{label}</strong>
	<button type="button" aria-label="Next day" disabled={day >= today} on:click={() => onSelect(shiftDay(day, 1))}>›</button>
	<button class="today" type="button" disabled={day === today} on:click={() => onSelect(today)}>Today</button>
</nav>

<style>
	.day-nav { display: flex; align-items: center; gap: 6px; margin: 0 0 12px; }
	strong { text-align: center; font-size: 15px; flex: 1; }
	button {
		min-width: 44px; height: 44px; padding: 0 10px; font: inherit; font-size: 24px;
		border: 1px solid light-dark(#cbd5e1, var(--night-control-line)); border-radius: 10px; background: light-dark(white, var(--night-surface)); color: light-dark(#172133, var(--night-text)); cursor: pointer;
	}
	.today { font-size: 14px; font-weight: 600; }
	button:disabled { color: light-dark(#667085, var(--night-muted)); background: light-dark(#f1f5f9, var(--night-raised)); cursor: default; }
</style>
