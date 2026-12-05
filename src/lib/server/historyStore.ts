import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { HistoryEntry } from '$lib/types';
import { DEFAULT_DATA_DIR, FALLBACK_DATA_DIR } from '$lib/env';
import { entryDay } from '$lib/date';

const JSON_FILE = path.join(FALLBACK_DATA_DIR, 'history.json');
let sqliteLoadError: unknown = null;
let sqliteAvailable = false;
const driver = import('better-sqlite3').then(({ default: Database }) => {
	const probe = new Database(':memory:');
	probe.close();
	sqliteAvailable = true;
	return Database;
}).catch((error) => {
	sqliteLoadError = error;
	console.error('historyStore: using JSON storage', error);
	return null;
});

type Db = InstanceType<NonNullable<Awaited<typeof driver>>>;
type StoredEntry = Omit<HistoryEntry, 'isExtra'> & { isExtra?: boolean | number };
const fields = 'taskId, task, subtaskNumber, durationSeconds, timestamp, occurrenceDate, status, recordedAt, isExtra';
const createTable = `CREATE TABLE history (
	taskId TEXT, task TEXT NOT NULL, subtaskNumber INTEGER NOT NULL, durationSeconds INTEGER NOT NULL,
	timestamp TEXT NOT NULL, occurrenceDate TEXT, status TEXT NOT NULL DEFAULT 'done',
	recordedAt TEXT, isExtra INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY (taskId, task, subtaskNumber, timestamp)
)`;

async function databaseFile() {
	let dir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : DEFAULT_DATA_DIR;
	try {
		await fs.mkdir(dir, { recursive: true });
	} catch {
		dir = FALLBACK_DATA_DIR;
		await fs.mkdir(dir, { recursive: true });
	}
	const legacy = path.join(dir, 'stretch.db');
	return fs.access(legacy).then(() => legacy, () => path.join(dir, 'actions.db'));
}

function ensureHistoryTable(db: Db) {
	const columns = new Set((db.prepare('PRAGMA table_info(history)').all() as { name: string }[]).map(c => c.name));
	if (!columns.size) {
		db.exec(createTable);
		return;
	}
	if (!columns.has('task') || !columns.has('subtaskNumber') || !columns.has('taskId')) {
		const old = (field: string, fallback: string) => columns.has(field) ? field : fallback;
		db.exec('ALTER TABLE history RENAME TO history_legacy');
		db.exec(createTable);
		db.exec(`INSERT INTO history (${fields})
			SELECT ${old('taskId', 'NULL')}, ${old('task','stretch')}, ${old('subtaskNumber','holdNumber')},
				durationSeconds, timestamp, ${old('occurrenceDate','NULL')},
				${old('status',"'done'")}, ${old('recordedAt','NULL')}, ${old('isExtra','0')} FROM history_legacy`);
		db.exec('DROP TABLE history_legacy');
		return;
	}
	if (!columns.has('status')) db.exec("ALTER TABLE history ADD COLUMN status TEXT NOT NULL DEFAULT 'done'");
	if (!columns.has('occurrenceDate')) db.exec('ALTER TABLE history ADD COLUMN occurrenceDate TEXT');
	if (!columns.has('recordedAt')) db.exec('ALTER TABLE history ADD COLUMN recordedAt TEXT');
	if (!columns.has('isExtra')) db.exec('ALTER TABLE history ADD COLUMN isExtra INTEGER NOT NULL DEFAULT 0');
}

async function openDb() {
	const Database = await driver;
	if (!Database) return null;
	const db = new Database(await databaseFile());
	try {
		db.pragma('journal_mode = WAL');
		db.transaction(() => ensureHistoryTable(db)).immediate();
		return db;
	} catch (error) {
		db.close();
		throw error;
	}
}

function normalize(row: StoredEntry & { stretch?: string; holdNumber?: number }): HistoryEntry {
	return {
		taskId: row.taskId ?? null, task: row.task ?? row.stretch ?? '',
		subtaskNumber: Number(row.subtaskNumber ?? row.holdNumber), durationSeconds: Number(row.durationSeconds) || 0,
		timestamp: row.timestamp, occurrenceDate: entryDay(row),
		status: row.status ?? 'done', recordedAt: row.recordedAt ?? null, isExtra: Boolean(row.isExtra)
	};
}

async function readJson(): Promise<HistoryEntry[]> {
	try {
		const rows: StoredEntry[] = JSON.parse(await fs.readFile(JSON_FILE, 'utf8'));
		return rows.map(normalize);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
		throw error;
	}
}

function readRows(db: Db, ids?: Map<HistoryEntry, number>) {
	return (db.prepare(`SELECT rowid, ${fields} FROM history ORDER BY julianday(timestamp) DESC, rowid DESC`).all() as (StoredEntry & { rowid: number })[]).map(row => {
		const entry = normalize(row);
		ids?.set(entry, row.rowid);
		return entry;
	});
}

export async function readHistory(): Promise<HistoryEntry[]> {
	const db = await openDb();
	if (!db) return readJson();
	try { return readRows(db); }
	finally { db.close(); }
}

let pendingJsonWrite: Promise<void> = Promise.resolve();
type Edit = (entries: HistoryEntry[]) => HistoryEntry[];

// Each edit sees committed history. Only inserted or removed objects touch SQLite.
export async function updateHistory(edit: Edit): Promise<HistoryEntry[]> {
	const db = await openDb();
	if (!db) {
		const result = pendingJsonWrite.then(async () => {
			const before = await readJson();
			const after = edit(before);
			if (after.length !== before.length || after.some((entry, i) => entry !== before[i])) {
				await fs.mkdir(FALLBACK_DATA_DIR, { recursive: true });
				await fs.writeFile(JSON_FILE + '.tmp', JSON.stringify(after), 'utf8');
				await fs.rename(JSON_FILE + '.tmp', JSON_FILE);
			}
			return after;
		});
		pendingJsonWrite = result.then(() => {}, () => {});
		return result;
	}
	try {
		return db.transaction(() => {
			const rowids = new Map<HistoryEntry, number>();
			const before = readRows(db, rowids);
			const after = edit(before);
			const previous = new Set(before);
			const retained = new Set(after);
			const remove = db.prepare('DELETE FROM history WHERE rowid = ?');
			for (const entry of before) {
				if (!retained.has(entry)) remove.run(rowids.get(entry));
			}
			const insert = db.prepare(`INSERT INTO history (${fields})
				VALUES (@taskId, @task, @subtaskNumber, @durationSeconds, @timestamp, @occurrenceDate, @status, @recordedAt, @isExtra)`);
			for (const entry of after) {
				if (!previous.has(entry)) insert.run({ ...normalize(entry), isExtra: entry.isExtra ? 1 : 0 });
			}
			return after;
		}).immediate();
	} finally { db.close(); }
}

function assertOneOffDay(history: HistoryEntry[], entry: HistoryEntry) {
	if (entry.isExtra || entry.status === 'scheduled' || !/^oneoff-\d+$/.test(entry.taskId ?? '')) return;
	const other = history.find(h => !h.isExtra && h.status !== 'scheduled' && h.taskId === entry.taskId &&
		h.subtaskNumber === entry.subtaskNumber && entryDay(h) !== entryDay(entry));
	if (other) throw new HistoryConflict(`This one-off already has an entry on ${entryDay(other)}. Open that day to correct it.`);
}

export const appendHistory = (entries: HistoryEntry[]) => updateHistory(history => {
	const added: HistoryEntry[] = [];
	for (const item of entries) {
		const entry = normalize(item);
		assertOneOffDay(history, entry);
		assertOneOffDay(added, entry);
		added.push(entry);
	}
	return [...added, ...history];
});

export const replaceHistory = (entries: HistoryEntry[]) => updateHistory(() => entries.map(normalize));

export class HistoryConflict extends Error {}

// A timer and its completion belong to one subtask on one calendar day.
export function saveAction(entry: HistoryEntry, previousTimestamp: string | null) {
	return updateHistory(history => {
		entry = normalize(entry);
		assertOneOffDay(history, entry);
		const sameSlot = (h: HistoryEntry) => entryDay(h) === entryDay(entry) &&
			h.subtaskNumber === entry.subtaskNumber &&
			(h.taskId ? h.taskId === entry.taskId : h.task === entry.task && h.timestamp === previousTimestamp);
		const slot = history.filter(sameSlot);
		const duplicate = slot.some(h => h.status === entry.status && Boolean(h.isExtra) === Boolean(entry.isExtra) &&
			(h.recordedAt ?? h.timestamp) === (entry.recordedAt ?? entry.timestamp));
		if (duplicate) return history;
		const current = slot.find(h => !h.isExtra && h.status !== 'scheduled');
		if (!entry.isExtra && (current?.timestamp ?? null) !== previousTimestamp) throw new HistoryConflict();
		const retained = entry.isExtra ? history : history.filter(h =>
			!(sameSlot(h) && !h.isExtra && (h === current || h.status === 'scheduled')));
		// The legacy primary key includes the credited timestamp. Keep simultaneous
		// entries distinct and preserve the original recording time at full precision.
		const taken = new Set(retained.filter(h => h.taskId === entry.taskId && h.task === entry.task &&
			h.subtaskNumber === entry.subtaskNumber).map(h => h.timestamp));
		if (taken.has(entry.timestamp)) {
			entry.recordedAt ??= entry.timestamp;
			while (taken.has(entry.timestamp)) entry.timestamp = new Date(Date.parse(entry.timestamp) + 1).toISOString();
		}
		return [entry, ...retained];
	});
}

export function moveCompletion(source: HistoryEntry, day: string, timestamp: string) {
	return updateHistory(history => {
		const sameTask = (h: HistoryEntry) => (source.taskId ? h.taskId === source.taskId : !h.taskId && h.task === source.task) &&
			h.subtaskNumber === source.subtaskNumber;
		const sameEvent = (h: HistoryEntry) => sameTask(h) && h.status === 'done' &&
			Boolean(h.isExtra) === Boolean(source.isExtra) && h.durationSeconds === source.durationSeconds &&
			(h.recordedAt ?? h.timestamp) === (source.recordedAt ?? source.timestamp);
		const original = history.find(h => sameEvent(h) && entryDay(h) === entryDay(source) && h.timestamp === source.timestamp);
		if (!original) {
			if (history.some(h => sameEvent(h) && entryDay(h) === day && h.timestamp === timestamp)) return history;
			throw new HistoryConflict('This completion changed. Refresh its history and try again.');
		}
		if (entryDay(original) === day) return history;
		const target = { ...original, timestamp, occurrenceDate: day, recordedAt: original.recordedAt ?? original.timestamp };
		const retained = history.filter(h => h !== original);
		assertOneOffDay(retained, target);
		const inSlot = (h: HistoryEntry) => sameTask(h) && entryDay(h) === day && !h.isExtra;
		if ((!target.isExtra && retained.some(h => inSlot(h) && h.status !== 'scheduled')) ||
			retained.some(h => sameTask(h) && h.timestamp === timestamp && (h.isExtra || target.isExtra))) {
			throw new HistoryConflict('There is already an entry in that slot. Choose a different day.');
		}
		return [target, ...retained.filter(h => target.isExtra || !inSlot(h) || h.status !== 'scheduled')];
	});
}

export function getHistoryBackendStatus() { return { sqliteAvailable, sqliteLoadError }; }
