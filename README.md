# action-logger

Action Logger is a daily execution tracker: load a curated list of recurring and one-off tasks, mark subtasks as you work, and keep an audit trail of what you actually did today.

## What it does
- Browse daily plans with the arrows, swipe, or a dated link. Remaining, completed, and skipped counts use individual steps.
- Start a timer, complete or skip a step, and undo it. Log extra actions on the credited day. Completed extras count toward active days and streaks.
- Use Day history to move a completion. Its duration and original recording time follow it. Removing a task retains recorded work.
- Capture a one-off with a title and due date. Schedule and details holds optional fields and recurring rules. Upcoming shows future one-offs and the next date for each routine.
- Review missed non-daily routines on their original dates. Recorded misses stay available, and the most recent seven days are checked for dates the scheduler missed.

## Quick start (dev)
```bash
npm install
npm run dev
```
Open the app, work through subtasks, and you’ll see each action appear in Today’s Actions. In dev mode, seed data loads if the stores are empty so you can try the flow immediately.

## Data
- History entries persist via `/api/history`, using SQLite when available or a JSON fallback.
- Each entry stores task id/name, subtask number, status (`done`, `skipped`, `in-progress`), timestamp, duration, and occurrence date.

## Tech
- SvelteKit frontend with Svelte components for task cards and the history list.
- Server endpoints under `/api` manage history, task templates, recurring tasks, and one-offs.
