import parser from 'cron-parser';
import { prisma } from './db';

let intervalId: NodeJS.Timeout | null = null;

export function startCronScheduler(intervalMs: number = 5000) {
  if (intervalId) return;

  console.log(`[CronScheduler] Started scheduler polling every ${intervalMs}ms`);

  intervalId = setInterval(async () => {
    try {
      const now = new Date();
      // Find all cron schedules that are due
      const dueSchedules = await prisma.cronSchedule.findMany({
        where: {
          nextRunAt: { lte: now }
        }
      });

      if (dueSchedules.length === 0) return;

      console.log(`[CronScheduler] Found ${dueSchedules.length} due recurring schedule(s)`);

      for (const schedule of dueSchedules) {
        try {
          await prisma.$transaction(async (tx) => {
            // 1. Create the new executable job
            await tx.job.create({
              data: {
                queueId: schedule.queueId,
                payload: schedule.payload,
                status: 'QUEUED',
                priority: schedule.priority,
                runAt: now,
                cron: schedule.cron
              }
            });

            // 2. Compute the next run time
            const interval = parser.parseExpression(schedule.cron, {
              currentDate: schedule.nextRunAt // Calculate relative to last planned run to avoid skew
            });
            const nextRunAt = interval.next().toDate();

            // 3. Update the schedule record
            await tx.cronSchedule.update({
              where: { id: schedule.id },
              data: {
                lastRunAt: schedule.nextRunAt,
                nextRunAt
              }
            });
          });
          console.log(`[CronScheduler] Spawned job for cron: ${schedule.cron}`);
        } catch (scheduleErr) {
          console.error(`[CronScheduler] Failed to process cron schedule ${schedule.id}:`, scheduleErr);
        }
      }
    } catch (error) {
      console.error('[CronScheduler] Error in scheduler polling tick:', error);
    }
  }, intervalMs);
}

export function stopCronScheduler() {
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = null;
    console.log('[CronScheduler] Stopped scheduler');
  }
}
