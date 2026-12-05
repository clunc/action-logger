import type { PageServerLoad } from './$types';
import { loadPillarEmojiMap, loadTaskTemplate } from '$lib/server/taskConfig';
import { listOneOffs } from '$lib/server/oneOffStore';
import { listRecurringTasks } from '$lib/server/recurringStore';
import { createOneOff } from '$lib/server/oneOffStore';
import { createRecurringTask } from '$lib/server/recurringStore';
import { readHistory, appendHistory } from '$lib/server/historyStore';
import type { OneOffTask, RecurringTask, TaskTemplate } from '$lib/types';
import { isDevEnv } from '$lib/env';
import { pickIds, seedScheduledHistory } from '$lib/server/scheduledHistory';
import { seededHistory, seededOneOffs, seededRecurring, seededTemplates } from '$lib/devSeed';
import { todayIsoString } from '$lib/date';

export const load: PageServerLoad = async () => {
	try {
		const todayIso = todayIsoString();
		let { template, version } = await loadTaskTemplate();
		const { map: pillarEmojiMap } = await loadPillarEmojiMap();
		let recurring = await listRecurringTasks();
		let oneOffs = await listOneOffs();
		// Dev seed to quickly test business logic without touching prod data.
		if (isDevEnv) {
			if (!template.length) {
				template = seededTemplates();
			}
			if (!recurring.length) {
				recurring = await Promise.all(seededRecurring().map((r) => createRecurringTask(r)));
			}
			if (!oneOffs.length) {
				oneOffs = await Promise.all(seededOneOffs(todayIso).map((o) => createOneOff(o)));
			}
			if (!(await readHistory()).length) {
				await appendHistory(seededHistory(todayIso));
			}
		}

		await seedScheduledHistory();
		return {
			taskTemplate: pickIds(template),
			templateVersion: version,
			oneOffs: oneOffs as OneOffTask[],
			recurringTasks: recurring as RecurringTask[],
			pillarEmojiMap
		};
	} catch (error) {
		console.error('Failed to load task template, using fallback', error);
		const fallback: TaskTemplate[] = [{ name: 'Forward Fold', defaultDurationSeconds: 60 }];
		return {
			taskTemplate: pickIds(fallback),
			templateVersion: Date.now(),
			oneOffs: [] as OneOffTask[],
			recurringTasks: [] as RecurringTask[],
			pillarEmojiMap: {}
		};
	}
};
