import os from 'os';
import { prisma } from '../services/db';
import { executeJob } from './executor';

// Parse command line arguments or use defaults
const workerName = process.env.WORKER_NAME || `Worker-${os.hostname()}-${Math.random().toString(36).substring(2, 7)}`;
const maxConcurrency = process.env.CONCURRENCY ? parseInt(process.env.CONCURRENCY) : 10;
const pollIntervalMs = process.env.POLL_INTERVAL_MS ? parseInt(process.env.POLL_INTERVAL_MS) : 1000;
const heartbeatIntervalMs = 5000;

let workerId: string | null = null;
let activeJobsCount = 0;
let shuttingDown = false;
let pollTimeout: NodeJS.Timeout | null = null;
let heartbeatInterval: NodeJS.Timeout | null = null;

async function registerWorker() {
  console.log(`[Worker] Registering worker '${workerName}' with max concurrency ${maxConcurrency}`);
  
  const worker = await prisma.worker.create({
    data: {
      name: workerName,
      status: 'IDLE'
    }
  });
  
  workerId = worker.id;
  console.log(`[Worker] Successfully registered. Assigned ID: ${workerId}`);
}

async function sendHeartbeat() {
  if (!workerId) return;

  try {
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const memoryUsage = Math.round(((totalMem - freeMem) / totalMem) * 10000) / 100; // as percentage
    
    // Native Node.js CPU load average (1-min) normalized to percentage based on CPU cores
    const cpus = os.cpus().length;
    const loadAvg = os.loadavg()[0];
    const cpuUsage = Math.min(100, Math.round((loadAvg / cpus) * 10000) / 100);

    const status = activeJobsCount > 0 ? 'ACTIVE' : 'IDLE';

    await prisma.$transaction([
      prisma.worker.update({
        where: { id: workerId },
        data: {
          status,
          lastHeartbeatAt: new Date()
        }
      }),
      prisma.workerHeartbeat.create({
        data: {
          workerId,
          cpuUsage,
          memoryUsage,
          activeJobs: activeJobsCount
        }
      })
    ]);
  } catch (error) {
    console.error('[Worker] Failed to send heartbeat:', error);
  }
}

// Atomic claim query using raw SQL
async function claimJob(): Promise<any | null> {
  if (!workerId) return null;
  const now = new Date();

  try {
    // We execute the raw SQL UPDATE RETURNING
    // Note: SQLite dates in Prisma are represented as ISO strings/integers,
    // so we pass the Date object which Prisma serializes correctly.
    const result = await prisma.$queryRawUnsafe<any[]>(
      `UPDATE "Job"
       SET "status" = 'CLAIMED', "workerId" = $1, "claimedAt" = $2, "updatedAt" = $3
       WHERE "id" = (
         SELECT j."id"
         FROM "Job" j
         JOIN "Queue" q ON j."queueId" = q."id"
         WHERE j."status" = 'QUEUED'
           AND (j."runAt" IS NULL OR j."runAt" <= $4)
           AND q."paused" = 0
           AND (
             SELECT COUNT(*)
             FROM "Job" active_j
             WHERE active_j."queueId" = q."id"
               AND active_j."status" IN ('CLAIMED', 'RUNNING')
           ) < q."concurrencyLimit"
         ORDER BY j."priority" DESC, j."createdAt" ASC
         LIMIT 1
       )
       RETURNING *;`,
      workerId,
      now,
      now,
      now
    );

    if (result && result.length > 0) {
      return result[0];
    }
  } catch (error) {
    console.error('[Worker] Error executing claim job query:', error);
  }

  return null;
}

function calculateBackoff(
  strategy: string,
  retryCount: number,
  baseDelayMs: number,
  maxDelayMs: number
): number {
  switch (strategy) {
    case 'EXPONENTIAL':
      return Math.min(baseDelayMs * Math.pow(2, retryCount), maxDelayMs);
    case 'LINEAR':
      return Math.min(baseDelayMs * (retryCount + 1), maxDelayMs);
    case 'FIXED':
    default:
      return baseDelayMs;
  }
}

async function handleJobFailure(job: any, error: any) {
  const now = new Date();
  const nextAttemptNumber = job.retryCount + 1;

  // 1. Log failure execution history
  const execution = await prisma.jobExecution.create({
    data: {
      jobId: job.id,
      workerId,
      attemptNumber: nextAttemptNumber,
      status: 'FAILED',
      startedAt: job.claimedAt || now,
      finishedAt: now,
      errorMessage: error.message || 'Unknown execution error',
      stackTrace: error.stack || null
    }
  });

  // 2. Fetch retry policy
  let maxRetries = 3;
  let strategy = 'EXPONENTIAL';
  let baseDelayMs = 1000;
  let maxDelayMs = 30000;

  // Use Job-specific overrides if set, otherwise fetch queue retry policy
  if (job.maxRetries !== null && job.maxRetries !== undefined) {
    maxRetries = job.maxRetries;
    strategy = job.retryStrategy || 'FIXED';
    baseDelayMs = job.baseDelayMs || 1000;
    maxDelayMs = job.maxDelayMs || 30000;
  } else {
    const queuePolicy = await prisma.retryPolicy.findUnique({
      where: { queueId: job.queueId }
    });
    if (queuePolicy) {
      maxRetries = queuePolicy.maxRetries;
      strategy = queuePolicy.strategy;
      baseDelayMs = queuePolicy.baseDelayMs;
      maxDelayMs = queuePolicy.maxDelayMs;
    }
  }

  if (job.retryCount < maxRetries) {
    // Schedule retry
    const delay = calculateBackoff(strategy, job.retryCount, baseDelayMs, maxDelayMs);
    const runAt = new Date(Date.now() + delay);

    await prisma.job.update({
      where: { id: job.id },
      data: {
        status: 'QUEUED',
        retryCount: nextAttemptNumber,
        workerId: null,
        runAt,
        updatedAt: now
      }
    });

    await prisma.jobLog.create({
      data: {
        jobId: job.id,
        level: 'WARN',
        message: `Job failed: ${error.message || 'Unknown error'}. Retry #${nextAttemptNumber} scheduled in ${delay}ms (runAt: ${runAt.toISOString()})`
      }
    });
  } else {
    // Max retries reached. Move to Dead Letter Queue (DLQ)
    await prisma.$transaction([
      prisma.job.update({
        where: { id: job.id },
        data: {
          status: 'DEAD',
          finishedAt: now,
          updatedAt: now
        }
      }),
      prisma.deadLetterQueue.create({
        data: {
          jobId: job.id,
          queueId: job.queueId,
          errorMessage: error.message || 'Max retries reached',
          payload: job.payload
        }
      }),
      prisma.jobLog.create({
        data: {
          jobId: job.id,
          level: 'ERROR',
          message: `Job failed permanently: ${error.message || 'Max retries exceeded'}. Sent to Dead Letter Queue.`
        }
      })
    ]);
  }
}

async function runJob(job: any) {
  activeJobsCount++;
  const startTime = new Date();

  console.log(`[Worker] Running Job ${job.id} on queue ${job.queueId}`);

  try {
    // 1. Mark job as running and write run log
    await prisma.job.update({
      where: { id: job.id },
      data: {
        status: 'RUNNING'
      }
    });

    await prisma.jobExecution.create({
      data: {
        jobId: job.id,
        workerId,
        attemptNumber: job.retryCount + 1,
        status: 'RUNNING',
        startedAt: startTime
      }
    });

    // 2. Execute task logic
    await executeJob(job.id, job.payload, job.retryCount + 1);

    // 3. Mark job completed
    const endTime = new Date();
    await prisma.$transaction([
      prisma.job.update({
        where: { id: job.id },
        data: {
          status: 'COMPLETED',
          finishedAt: endTime,
          updatedAt: endTime
        }
      }),
      prisma.jobExecution.create({
        data: {
          jobId: job.id,
          workerId,
          attemptNumber: job.retryCount + 1,
          status: 'COMPLETED',
          startedAt: startTime,
          finishedAt: endTime
        }
      }),
      prisma.jobLog.create({
        data: {
          jobId: job.id,
          level: 'INFO',
          message: `Job completed successfully in ${endTime.getTime() - startTime.getTime()}ms`
        }
      })
    ]);

  } catch (err: any) {
    console.error(`[Worker] Job ${job.id} execution failed:`, err);
    try {
      await handleJobFailure(job, err);
    } catch (failErr) {
      console.error('[Worker] Fatal error writing job failure state:', failErr);
    }
  } finally {
    activeJobsCount--;
    // Immediately check for more work
    triggerPoll();
  }
}

async function pollTick() {
  if (shuttingDown) return;

  if (activeJobsCount >= maxConcurrency) {
    // Concurrency limit reached. Wait for running jobs to finish.
    triggerPoll(pollIntervalMs);
    return;
  }

  const job = await claimJob();

  if (job) {
    // Run job asynchronously
    runJob(job);
    
    // Immediately check if we can claim another job since we have capacity
    triggerPoll(10);
  } else {
    // Queue empty, wait and poll again
    triggerPoll(pollIntervalMs);
  }
}

function triggerPoll(delay: number = 0) {
  if (shuttingDown) return;
  if (pollTimeout) clearTimeout(pollTimeout);
  pollTimeout = setTimeout(() => {
    pollTick().catch(err => {
      console.error('[Worker] Polling tick uncaught error:', err);
      triggerPoll(pollIntervalMs);
    });
  }, delay);
}

async function start() {
  await registerWorker();
  
  // Send first heartbeat immediately and setup tick
  await sendHeartbeat();
  heartbeatInterval = setInterval(sendHeartbeat, heartbeatIntervalMs);
  
  // Start polling
  triggerPoll();

  console.log(`[Worker] Started polling loop with ${pollIntervalMs}ms interval.`);
}

// Graceful Shutdown
async function shutdown(signal: string) {
  if (shuttingDown) return;
  console.log(`[Worker] Received ${signal}. Stopping polling loop...`);
  shuttingDown = true;
  
  if (pollTimeout) clearTimeout(pollTimeout);
  if (heartbeatInterval) clearInterval(heartbeatInterval);

  if (activeJobsCount > 0) {
    console.log(`[Worker] Waiting for ${activeJobsCount} active jobs to finish execution. Timeout in 10s...`);
    const startTime = Date.now();
    while (activeJobsCount > 0 && Date.now() - startTime < 10000) {
      await new Promise(resolve => setTimeout(resolve, 500));
    }
  }

  if (workerId) {
    try {
      await prisma.worker.update({
        where: { id: workerId },
        data: {
          status: 'OFFLINE',
          lastHeartbeatAt: new Date()
        }
      });
      console.log('[Worker] Set worker state to OFFLINE.');
    } catch (e) {
      console.error('[Worker] Failed to set worker offline:', e);
    }
  }

  await prisma.$disconnect();
  console.log('[Worker] Database disconnected. Exiting worker process.');
  process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

// Boot worker
start().catch(err => {
  console.error('[Worker] Fatal bootstrap error:', err);
  process.exit(1);
});
