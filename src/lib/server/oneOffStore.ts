import { todayIsoString } from '$lib/date';
import { promises as fs } from 'fs';
import path from 'path';
import type { OneOffTask, OneOffTaskTemplate, TaskCategory } from '$lib/types';
import { DEFAULT_DATA_DIR, FALLBACK_DATA_DIR } from '$lib/env';
const JSON_FILE = path.join(FALLBACK_DATA_DIR, 'one_offs.json');

let sqliteAvailable = false;
let sqliteLoadError: unknown = null;
const driver = import('better-sqlite3').then(({default: Database}) => {
	const probe = new Database(':memory:');
	probe.close();
	sqliteAvailable = true;
	return Database;
}).catch(error => { sqliteLoadError = error; return null; });

async function openDb() {
	const Database = await driver;
	if (!Database) return null;
	let dir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : DEFAULT_DATA_DIR;
	try { await fs.mkdir(dir, {recursive: true}); }
	catch { dir = FALLBACK_DATA_DIR; await fs.mkdir(dir, {recursive: true}); }
	const legacy = path.join(dir, 'stretch.db');
	const file = await fs.access(legacy).then(() => legacy, () => path.join(dir, 'actions.db'));
	const db = new Database(file);
	db.pragma('journal_mode = WAL');
	db.exec(`
		CREATE TABLE IF NOT EXISTS one_offs (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			title TEXT NOT NULL,
			type TEXT NOT NULL,
			pipeline TEXT NOT NULL,
			pillar TEXT NOT NULL,
			scheduled_for TEXT NOT NULL,
			time_block TEXT,
			priority INTEGER,
			context TEXT,
			notes TEXT,
			created_at TEXT NOT NULL DEFAULT (datetime('now'))
		);
	`);
	return db;
}

async function readJson(): Promise<OneOffTask[]> {
	try { return JSON.parse(await fs.readFile(JSON_FILE, 'utf8')); }
	catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
		throw error;
	}
}

let pending: Promise<void> = Promise.resolve();
function editJson<T>(edit: (tasks: OneOffTask[]) => T | Promise<T>): Promise<T> {
	const result = pending.then(async () => {
		const tasks = await readJson();
		await fs.mkdir(FALLBACK_DATA_DIR, {recursive: true});
		const value = await edit(tasks);
		await fs.writeFile(JSON_FILE + '.tmp', JSON.stringify(tasks));
		await fs.rename(JSON_FILE + '.tmp', JSON_FILE);
		return value;
	});
	pending = result.then(() => {}, () => {});
	return result;
}

function assertTaskCategory(value: unknown, label: string): TaskCategory {
	if (value === 'operational' || value === 'retrospective' || value === 'strategic') return value;
	throw new Error(`${label} must be one of operational, retrospective, strategic`);
}

function assertDate(value: unknown, label: string): string {
	if (typeof value !== 'string') {
		throw new Error(`${label} must be a YYYY-MM-DD string`);
	}
	const trimmed = value.trim();
	if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed) || !Number.isFinite(Date.parse(trimmed)) || new Date(trimmed).toISOString().slice(0, 10) !== trimmed) {
		throw new Error(`${label} must be in YYYY-MM-DD format`);
	}
	return trimmed;
}

function normalizeOneOff(input: Partial<OneOffTaskTemplate>, label: string): OneOffTaskTemplate {
	const { title, type = 'operational', pipeline = 'inbox', pillar = 'unassigned', scheduled_for = todayIsoString(), time_block, priority, context, notes } = input;

	if (typeof title !== 'string' || !title.trim()) {
		throw new Error(`${label}: title is required`);
	}
	if (typeof pipeline !== 'string' || !pipeline.trim()) {
		throw new Error(`${label}: pipeline is required`);
	}
	if (typeof pillar !== 'string' || !pillar.trim()) {
		throw new Error(`${label}: pillar is required`);
	}

	const taskType = assertTaskCategory(type, `${label}: type`);
	const scheduledFor = assertDate(scheduled_for, `${label}: scheduled_for`);

	let priorityNum: number | undefined;
	if (priority != null) {
		const parsed = Number(priority);
		if (!Number.isInteger(parsed) || parsed < 0) {
			throw new Error(`${label}: priority must be a non-negative integer`);
		}
		priorityNum = parsed;
	}

	return {
		title: title.trim(),
		type: taskType,
		pipeline: pipeline.trim(),
		pillar: pillar.trim(),
		scheduled_for: scheduledFor,
		time_block: typeof time_block === 'string' ? time_block.trim() : undefined,
		priority: priorityNum,
		context: typeof context === 'string' ? context.trim() : undefined,
		notes: typeof notes === 'string' ? notes.trim() : undefined
	};
}

export async function listOneOffs(date?: string): Promise<OneOffTask[]> {
	const db = await openDb();
	if (!db) {
		await pending;
		const tasks = await readJson();
		return date ? tasks.filter(t => t.scheduled_for === date) : tasks;
	}
	try {
		return db.prepare(`SELECT * FROM one_offs ${date ? 'WHERE scheduled_for = @date' : ''}
			ORDER BY scheduled_for, priority DESC, created_at`).all(date ? {date} : {}) as OneOffTask[];
	} finally { db.close(); }
}

export async function createOneOff(input: Partial<OneOffTaskTemplate>): Promise<OneOffTask> {
	const task = normalizeOneOff(input, 'One-off');
	const db = await openDb();
	if (!db) return editJson(async tasks => {
		// Reserve IDs across deletions so a new task never inherits old history.
		const sequence = JSON_FILE + '.sequence';
		const raw = await fs.readFile(sequence, 'utf8').catch((error: NodeJS.ErrnoException) => {
			if (error.code !== 'ENOENT') throw error;
			return '0';
		});
		const id = Math.max(Number(raw), 0, ...tasks.map(t => t.id)) + 1;
		await fs.writeFile(sequence + '.tmp', String(id));
		await fs.rename(sequence + '.tmp', sequence);
		const row = {...task, id, created_at: new Date().toISOString()};
		tasks.push(row);
		return row;
	});
	try {
		const result = db.prepare(`INSERT INTO one_offs (title,type,pipeline,pillar,scheduled_for,time_block,priority,context,notes)
			VALUES (@title,@type,@pipeline,@pillar,@scheduled_for,@time_block,@priority,@context,@notes)`).run(task);
		return db.prepare('SELECT * FROM one_offs WHERE id = ?').get(result.lastInsertRowid) as OneOffTask;
	} finally { db.close(); }
}

export class TaskEditConflict extends Error {}
export async function editOneOff(previous: OneOffTask, input: Partial<OneOffTaskTemplate>) {
	const task = normalizeOneOff(input, 'One-off');
	const id = previous.id;
	const check = (current?: OneOffTask) => {
		if (!current) throw new TaskEditConflict('This task was removed.');
		const fields = Object.keys(task) as (keyof OneOffTaskTemplate)[];
		if (!fields.every(key => (current[key] ?? null) === (previous[key] ?? null))) {
			if (fields.every(key => (current[key] ?? null) === (task[key] ?? null))) return;
			throw new TaskEditConflict('This task changed. Reopen its details to edit the latest version.');
		}
	};
	const db = await openDb();
	if (!db) return editJson(tasks => {
		const i = tasks.findIndex(t => t.id === id);
		check(tasks[i]);
		return tasks[i] = { ...tasks[i], ...task };
	});
	try {
		return db.transaction(() => {
			const get = db.prepare('SELECT * FROM one_offs WHERE id = ?');
			check(get.get(id) as OneOffTask | undefined);
			db.prepare(`UPDATE one_offs SET title=@title,type=@type,pipeline=@pipeline,pillar=@pillar,
				scheduled_for=@scheduled_for,time_block=@time_block,priority=@priority,context=@context,notes=@notes WHERE id=@id`).run({...task,id});
			return get.get(id) as OneOffTask;
		}).immediate();
	} finally { db.close(); }
}

export function getOneOffBackendStatus() { return {sqliteAvailable, sqliteLoadError}; }

export async function deleteOneOffById(id: number) {
	if (!Number.isInteger(id) || id <= 0) throw new Error('Invalid id');
	const db = await openDb();
	if (!db) return editJson(tasks => {
		const i = tasks.findIndex(t => t.id === id);
		return i < 0 ? 0 : tasks.splice(i, 1).length;
	});
	try { return db.prepare('DELETE FROM one_offs WHERE id = ?').run(id).changes; }
	finally { db.close(); }
}

export async function deleteAllOneOffs() {
	const db = await openDb();
	if (!db) return editJson(tasks => tasks.splice(0).length);
	try { return db.prepare('DELETE FROM one_offs').run().changes; }
	finally { db.close(); }
}
