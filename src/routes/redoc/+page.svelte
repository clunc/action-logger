<script lang="ts">
	import { onMount } from 'svelte';

	let errorMessage = '';

	const loadRedoc = () =>
		new Promise<void>((resolve, reject) => {
			if (document.getElementById('redoc-bundle')) {
				resolve();
				return;
			}
			const script = document.createElement('script');
			script.id = 'redoc-bundle';
			script.src = '/redoc/redoc.standalone.js';
			script.onload = () => resolve();
			script.onerror = () => reject(new Error('Failed to load Redoc'));
			document.body.appendChild(script);
		});

	onMount(async () => {
		try {
			await loadRedoc();
			const redoc = (window as unknown as { Redoc?: { init: (...args: any[]) => void } }).Redoc;
			if (!redoc?.init) {
				errorMessage = 'Redoc failed to initialize.';
				return;
			}
			redoc.init('/api/openapi', { theme: {
				colors: {
					responses: {
						success: { color: 'light-dark(#1d8127, #9ae0b9)', backgroundColor: 'light-dark(rgba(29,129,39,.07), #20382f)' },
						error: { color: 'light-dark(#d41f1c, #ffb2b9)', backgroundColor: 'light-dark(rgba(212,31,28,.07), #402b33)' }
					}
				},
				schema: {
					requireLabelColor: 'light-dark(#d41f1c, #ffb2b9)',
					nestedBackground: 'light-dark(#fafafa, #1c2735)'
				},
				typography: {
					links: { color: 'light-dark(#32329f, #a4ccff)', visited: 'light-dark(#32329f, #cfc4ff)', hover: 'light-dark(#25257f, #c9e2ff)' },
					code: { color: 'light-dark(#e53935, #ffc0c5)', backgroundColor: 'light-dark(rgba(38,50,56,.05), #283545)' }
				}
			} }, document.getElementById('redoc-root'));
		} catch (error) {
			console.error(error);
			errorMessage = 'Unable to load API docs.';
		}
	});
</script>

<platform-theme-switch></platform-theme-switch>
<div class="redoc-wrap">
	{#if errorMessage}
		<p>{errorMessage}</p>
	{:else}
		<div id="redoc-root"></div>
	{/if}
</div>

<style>
	:global(html[data-platform-theme="dark"]) .redoc-wrap { background: var(--night-page); }
	.redoc-wrap {
		min-height: 100vh;
		background: #f7f7f2;
	}

	:global([data-platform-theme="dark"] #redoc-root .redoc-wrap),
	:global([data-platform-theme="dark"] #redoc-root .api-content) { color: var(--night-text); }
	:global([data-platform-theme="dark"] #redoc-root :is(h1,h2,h3,h4)) { color: var(--night-text); }
	:global([data-platform-theme="dark"] #redoc-root :is(h5,h6,caption)) { color: var(--night-muted); }
	:global([data-platform-theme="dark"] #redoc-root .menu-content) { background: var(--night-surface); color: var(--night-text); }
	:global([data-platform-theme="dark"] #redoc-root .menu-content label) { color: var(--night-secondary); background: transparent; }
	:global([data-platform-theme="dark"] #redoc-root .menu-content label:is(.active,:hover)) { background: var(--night-raised); color: var(--night-blue); }
	:global([data-platform-theme="dark"] #redoc-root .menu-content a) { color: var(--night-blue); }
	:global([data-platform-theme="dark"] #redoc-root .react-tabs__tab--selected) { background: var(--night-surface); color: var(--night-text); }
	:global([data-platform-theme="dark"] #redoc-root .search-input) { color: var(--night-text); background: var(--night-inset); }
	:global([data-platform-theme="dark"] #redoc-root .api-info a),
	:global([data-platform-theme="dark"] #redoc-root .api-content a[download]) { color: var(--night-blue); border-color: currentColor; }
	:global([data-platform-theme="dark"] #redoc-root h5 span),
	:global([data-platform-theme="dark"] #redoc-root td:not([kind]) span) { color: var(--night-secondary); }
	:global([data-platform-theme="dark"] #redoc-root td[kind] .property-name) { color: var(--night-text); }
	/* ReDoc places the schema alternative label immediately before its button list. */
	:global([data-platform-theme="dark"] #redoc-root .api-content span:has(+ div > button)) { color: var(--night-blue); }
</style>
