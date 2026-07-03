import { Response } from 'express';
import { z } from 'zod';
import parser from 'cron-parser';
import { prisma } from '../services/db';
import { AuthenticatedRequest } from '../middleware/authMiddleware';

const createJobSchema = z.object({
  payload: z.record(z.any()),
  priority: z.number().int().optional(),
  runAt: z.string().datetime().optional(),
  delayMs: z.number().int().min(0).optional(),
  cron: z.string().optional(),
  
  // Custom retry overrides
  maxRetries: z.number().int().min(0).optional(),
  retryStrategy: z.enum(['FIXED', 'LINEAR', 'EXPONENTIAL']).optional(),
  baseDelayMs: z.number().int().min(100).optional(),
  maxDelayMs: z.number().int().min(100).optional()
});

const createBatchJobsSchema = z.object({
  jobs: z.array(createJobSchema).min(1)
});

export async function createJob(req: AuthenticatedRequest, res: Response) {
  try {
    const { queueId } = req.params;
    const body = createJobSchema.parse(req.body);

    const queue = await prisma.queue.findUnique({
      where: { id: queueId }
    });

    if (!queue) {
      return res.status(404).json({ error: 'Queue not found' });
    }

    // Determine when this job should run
    let runAt = new Date();
    if (body.runAt) {
      runAt = new Date(body.runAt);
    } else if (body.delayMs) {
      runAt = new Date(Date.now() + body.delayMs);
    }

    // Check if it's a recurring cron job
    if (body.cron) {
      try {
        const interval = parser.parseExpression(body.cron);
        const nextRunAt = interval.next().toDate();

        // Create CronSchedule record
        const cronSchedule = await prisma.cronSchedule.create({
          data: {
            name: `Cron Job - ${body.cron}`,
            queueId,
            cron: body.cron,
            payload: JSON.stringify(body.payload),
            priority: body.priority ?? 0,
            nextRunAt
          }
        });

        // Queue the first run immediately
        const firstJob = await prisma.job.create({
          data: {
            queueId,
            payload: JSON.stringify(body.payload),
            status: 'QUEUED',
            priority: body.priority ?? 0,
            runAt: new Date(), // run immediate
            cron: body.cron,
            maxRetries: body.maxRetries,
            retryStrategy: body.retryStrategy,
            baseDelayMs: body.baseDelayMs,
            maxDelayMs: body.maxDelayMs
          }
        });

        return res.status(214).json({
          message: 'Recurring cron job scheduled',
          cronSchedule,
          initialJob: firstJob
        });
      } catch (err: any) {
        return res.status(400).json({ error: 'Invalid cron expression', details: err.message });
      }
    }

    // Normal single-run job (immediate or delayed)
    const job = await prisma.job.create({
      data: {
        queueId,
        payload: JSON.stringify(body.payload),
        status: runAt > new Date() ? 'SCHEDULED' : 'QUEUED',
        priority: body.priority ?? 0,
        runAt,
        maxRetries: body.maxRetries,
        retryStrategy: body.retryStrategy,
        baseDelayMs: body.baseDelayMs,
        maxDelayMs: body.maxDelayMs
      }
    });

    return res.status(214).json({ job });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Invalid input data', details: error.errors });
    }
    console.error('Create job error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

export async function createBatchJobs(req: AuthenticatedRequest, res: Response) {
  try {
    const { queueId } = req.params;
    const body = createBatchJobsSchema.parse(req.body);

    const queue = await prisma.queue.findUnique({
      where: { id: queueId }
    });

    if (!queue) {
      return res.status(404).json({ error: 'Queue not found' });
    }

    const batchId = Math.random().toString(36).substring(2, 15);
    const now = new Date();

    const jobsData = body.jobs.map((j) => {
      let runAt = now;
      if (j.runAt) {
        runAt = new Date(j.runAt);
      } else if (j.delayMs) {
        runAt = new Date(Date.now() + j.delayMs);
      }

      // Embed the batch ID directly in the payload so it can be tracked
      const payloadWithBatch = {
        ...j.payload,
        _batchId: batchId
      };

      return {
        queueId,
        payload: JSON.stringify(payloadWithBatch),
        status: runAt > now ? 'SCHEDULED' : 'QUEUED',
        priority: j.priority ?? 0,
        runAt,
        maxRetries: j.maxRetries,
        retryStrategy: j.retryStrategy,
        baseDelayMs: j.baseDelayMs,
        maxDelayMs: j.maxDelayMs
      };
    });

    // Create all jobs in transaction
    const createdCount = await prisma.job.createMany({
      data: jobsData
    });

    // Fetch the jobs we just created
    const createdJobs = await prisma.job.findMany({
      where: {
        queueId,
        payload: {
          contains: `"_batchId":"${batchId}"`
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    return res.status(214).json({
      message: `Successfully queued batch of ${createdCount.count} jobs`,
      batchId,
      jobs: createdJobs
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Invalid input data', details: error.errors });
    }
    console.error('Create batch jobs error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

export async function listJobs(req: AuthenticatedRequest, res: Response) {
  try {
    const { queueId } = req.params;
    const status = req.query.status as string | undefined;
    const query = req.query.query as string | undefined;
    const page = req.query.page ? parseInt(req.query.page as string) : 1;
    const limit = req.query.limit ? parseInt(req.query.limit as string) : 20;

    const skip = (page - 1) * limit;

    const where: any = { queueId };

    if (status) {
      where.status = status;
    }

    if (query) {
      where.payload = {
        contains: query
      };
    }

    const [jobs, total] = await prisma.$transaction([
      prisma.job.findMany({
        where,
        orderBy: [
          { priority: 'desc' },
          { createdAt: 'desc' }
        ],
        skip,
        take: limit,
        include: {
          worker: {
            select: { name: true }
          }
        }
      }),
      prisma.job.count({ where })
    ]);

    return res.status(200).json({
      jobs,
      pagination: {
        total,
        page,
        limit,
        pages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    console.error('List jobs error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

export async function getJobDetails(req: AuthenticatedRequest, res: Response) {
  try {
    const { jobId } = req.params;

    const job = await prisma.job.findUnique({
      where: { id: jobId },
      include: {
        worker: {
          select: { id: true, name: true, status: true }
        },
        queue: {
          include: { retryPolicies: true }
        },
        executions: {
          orderBy: { attemptNumber: 'desc' }
        },
        logs: {
          orderBy: { timestamp: 'asc' }
        }
      }
    });

    if (!job) {
      return res.status(404).json({ error: 'Job not found' });
    }

    return res.status(200).json({ job });
  } catch (error) {
    console.error('Get job details error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

export async function retryJob(req: AuthenticatedRequest, res: Response) {
  try {
    const { jobId } = req.params;

    const job = await prisma.job.findUnique({
      where: { id: jobId }
    });

    if (!job) {
      return res.status(404).json({ error: 'Job not found' });
    }

    if (job.status !== 'FAILED' && job.status !== 'DEAD') {
      return res.status(400).json({ error: 'Only FAILED or DEAD jobs can be retried' });
    }

    // Reset job state to QUEUED
    const updatedJob = await prisma.job.update({
      where: { id: jobId },
      data: {
        status: 'QUEUED',
        retryCount: 0,
        workerId: null,
        runAt: new Date(),
        claimedAt: null,
        finishedAt: null
      }
    });

    // Write a log entry
    await prisma.jobLog.create({
      data: {
        jobId,
        level: 'INFO',
        message: 'Job was manually queued for retry'
      }
    });

    // Clean up DLQ entry if it exists
    await prisma.deadLetterQueue.deleteMany({
      where: { jobId }
    });

    return res.status(200).json({ message: 'Job queued for retry', job: updatedJob });
  } catch (error) {
    console.error('Retry job error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

export async function deleteJob(req: AuthenticatedRequest, res: Response) {
  try {
    const { jobId } = req.params;

    const job = await prisma.job.findUnique({
      where: { id: jobId }
    });

    if (!job) {
      return res.status(404).json({ error: 'Job not found' });
    }

    await prisma.job.delete({
      where: { id: jobId }
    });

    return res.status(200).json({ message: 'Job deleted successfully' });
  } catch (error) {
    console.error('Delete job error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}
