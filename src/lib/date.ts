const DEFAULT_DEV_DATE = '2025-12-25';

const readMockToday = () => {
	if (typeof import.meta !== 'undefined') {
		const metaEnv = (import.meta as any).env;
		const mock = metaEnv?.VITE_MOCK_TODAY ?? metaEnv?.MOCK_TODAY ?? metaEnv?.DEV_STATIC_TODAY;
		if (mock) return mock as string;
	}

	if (typeof process !== 'undefined') {
		const mock = process.env.VITE_MOCK_TODAY ?? process.env.MOCK_TODAY ?? process.env.DEV_STATIC_TODAY;
		if (mock) return mock;
	}

	return null;
};

const isDevEnv = (() => {
	if (typeof import.meta !== 'undefined') {
		const metaEnv = (import.meta as any).env;
		const val = metaEnv?.APP_ENV ?? metaEnv?.MODE;
		if (val === 'dev' || val === 'development') return true;
	}

	if (typeof process !== 'undefined') {
		const val = process.env.APP_ENV ?? process.env.NODE_ENV;
		if (val === 'dev' || val === 'development') return true;
	}

	return false;
})();

const mockTodayString = (() => {
	const explicit = readMockToday();
	if (explicit) return explicit;
	if (isDevEnv) return DEFAULT_DEV_DATE;
	return null;
})();

export const now = () => {
	if (mockTodayString) {
		const base = new Date(`${mockTodayString}T00:00:00`);
		if (!Number.isNaN(base.getTime())) {
			const realNow = new Date();
			base.setHours(realNow.getHours(), realNow.getMinutes(), realNow.getSeconds(), realNow.getMilliseconds());
			return base;
		}
	}
	return new Date();
};

export const toDateString = (date: Date) => {
	const month = String(date.getMonth() + 1).padStart(2, '0');
	const day = String(date.getDate()).padStart(2, '0');
	return `${date.getFullYear()}-${month}-${day}`;
};

export const todayIsoString = () => toDateString(now());
export const todayDisplayString = () => now().toDateString();

export function shiftDay(day: string, offset: number) {
	const date = new Date(`${day}T12:00:00`);
	date.setDate(date.getDate() + offset);
	return toDateString(date);
}

export function loggingDay(requested: string | null, today: string) {
	return requested && /^\d{4}-\d{2}-\d{2}$/.test(requested) && requested <= today &&
		toDateString(new Date(`${requested}T12:00:00`)) === requested ? requested : today;
}

export function entryDay(entry: { occurrenceDate?: string; timestamp: string }) {
	return entry.occurrenceDate || toDateString(new Date(entry.timestamp));
}

export function entryTimes(day: string, instant = now()) {
	const actual = instant.toISOString();
	if (day === toDateString(instant)) return { occurrenceDate: day, timestamp: actual };
	const credited = new Date(instant);
	const [year, month, date] = day.split('-').map(Number);
	credited.setFullYear(year, month - 1, date);
	return { occurrenceDate: day, timestamp: credited.toISOString(), recordedAt: actual };
}
