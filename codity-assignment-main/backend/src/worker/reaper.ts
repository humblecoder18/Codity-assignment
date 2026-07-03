import { prisma } from '../services/db';
import { config } from '../config';

const pollIntervalMs = config.REAPER_INTERVAL_MS;
const staleTimeoutMs = config.STALE_WORKER_TIMEOUT_MS;

async function reapStaleWorkers() {
  const threshold = new Date(Date.now() - staleTimeoutMs);

  try {
    // 1. Find workers that haven't sent a heartbeat recently
    const staleWorkers = await prisma.worker.findMany({
      where: {
        status: { not: 'OFFLINE' },
        lastHeartbeatAt: { lt: threshold }
      }
    });

    if (staleWorkers.length === 0) return;

    console.log(`[Reaper] Found ${staleWorkers.length} stale worker(s). Starting cleanup...`);

    for (const worker of staleWorkers) {
      console.log(`[Reaper] Reaping worker: ${worker.name} (ID: ${worker.id}) - last heartbeat: ${worker.lastHeartbeatAt.toISOString()}`);

      // Transact worker offline status update and job rescheduling
      await prisma.$transaction(async (tx) => {
        // Mark worker as OFFLINE
        await tx.worker.update({
          where: { id: worker.id },
          data: { status: 'OFFLINE' }
        });

        // Find jobs currently claimed or running by this worker
        const affectedJobs = await tx.job.findMany({
          where: {
            workerId: worker.id,
            status: { in: ['CLAIMED', 'RUNNING'] }
          }
        });

        for (const job of affectedJobs) {
          const attempt = job.retryCount + 1;
          const finishedAt = new Date();

          // Write failed attempt details
          await tx.jobExecution.create({
            data: {
              jobId: job.id,
              workerId: worker.id,
              attemptNumber: attempt,
              status: 'FAILED',
              startedAt: job.claimedAt || job.updatedAt,
              finishedAt,
              errorMessage: `Worker crashed or went offline (no heartbeat for ${staleTimeoutMs / 1000}s)`
            }
          });

          // Read retry configuration
          let maxRetries = 3;
          const queuePolicy = await tx.retryPolicy.findUnique({
            where: { queueId: job.queueId }
          });
          if (queuePolicy) {
            maxRetries = queuePolicy.maxRetries;
          }
          if (job.maxRetries !== null && job.maxRetries !== undefined) {
            maxRetries = job.maxRetries;
          }

          if (job.retryCount < maxRetries) {
            // Re-enqueue job immediately
            await tx.job.update({
              where: { id: job.id },
              data: {
                status: 'QUEUED',
                retryCount: attempt,
                workerId: null,
                runAt: new Date() // run immediately
              }
            });

            await tx.jobLog.create({
              data: {
                jobId: job.id,
                level: 'WARN',
                message: `Worker offline. Job re-queued (retry attempt #${attempt})`
              }
            });
            console.log(`[Reaper] Re-queued Job ${job.id} from crashed worker`);
          } else {
            // Move to DLQ
            await tx.job.update({
              where: { id: job.id },
              data: {
                status: 'DEAD',
                finishedAt,
                workerId: null
              }
            });

            await tx.deadLetterQueue.create({
              data: {
                jobId: job.id,
                queueId: job.queueId,
                errorMessage: `Worker crashed. Max retries (${maxRetries}) reached.`,
                payload: job.payload
              }
            });

            await tx.jobLog.create({
              data: {
                jobId: job.id,
                level: 'ERROR',
                message: `Worker offline. Max retries exceeded. Sent to Dead Letter Queue.`
              }
            });
            console.log(`[Reaper] Job ${job.id} exceeded retries due to worker crash. Moved to DLQ.`);
          }
        }
      });
    }
  } catch (error) {
    console.error('[Reaper] Error during reaping run:', error);
  }
}

let intervalId: NodeJS.Timeout | null = null;

function startReaper() {
  if (intervalId) return;
  console.log(`[Reaper] Starting background reaper checking every ${pollIntervalMs}ms`);
  intervalId = setInterval(reapStaleWorkers, pollIntervalMs);
}

function stopReaper() {
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = null;
    console.log('[Reaper] Stopped background reaper');
  }
}

// Start reaper process only if run directly
if (require.main === module) {
  startReaper();
}

// Graceful Shutdown
function shutdown() {
  console.log('[Reaper] Shutting down reaper process...');
  stopReaper();
  prisma.$disconnect().then(() => {
    console.log('[Reaper] Database disconnected. Exiting.');
    process.exit(0);
  });
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
export { startReaper, stopReaper };
