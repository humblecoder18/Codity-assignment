import { Response } from 'express';
import { z } from 'zod';
import { prisma } from '../services/db';
import { AuthenticatedRequest } from '../middleware/authMiddleware';

const retryPolicySchema = z.object({
  strategy: z.enum(['FIXED', 'LINEAR', 'EXPONENTIAL']),
  maxRetries: z.number().int().min(0).max(50),
  baseDelayMs: z.number().int().min(100),
  maxDelayMs: z.number().int().min(100)
});

const createQueueSchema = z.object({
  name: z.string().min(1).regex(/^[a-zA-Z0-9-_]+$/, 'Queue name must only contain alphanumeric characters, hyphens, and underscores'),
  priority: z.number().int(),
  concurrencyLimit: z.number().int().min(1).max(1000),
  retryPolicy: retryPolicySchema
});

const updateQueueSchema = z.object({
  priority: z.number().int().optional(),
  concurrencyLimit: z.number().int().min(1).max(1000).optional(),
  paused: z.boolean().optional(),
  retryPolicy: retryPolicySchema.optional()
});

export async function listQueues(req: AuthenticatedRequest, res: Response) {
  try {
    const { projectId } = req.params;

    // Verify project exists
    const projectExists = await prisma.project.findUnique({
      where: { id: projectId }
    });

    if (!projectExists) {
      return res.status(404).json({ error: 'Project not found' });
    }

    const queues = await prisma.queue.findMany({
      where: { projectId },
      include: {
        retryPolicies: true,
      },
      orderBy: { priority: 'desc' }
    });

    // Compute stats for each queue
    const queuesWithStats = await Promise.all(
      queues.map(async (queue) => {
        const jobCounts = await prisma.job.groupBy({
          by: ['status'],
          where: { queueId: queue.id },
          _count: { id: true }
        });

        const stats = {
          QUEUED: 0,
          SCHEDULED: 0,
          CLAIMED: 0,
          RUNNING: 0,
          COMPLETED: 0,
          FAILED: 0,
          DEAD: 0
        };

        jobCounts.forEach((group) => {
          const status = group.status as keyof typeof stats;
          if (status in stats) {
            stats[status] = group._count.id;
          }
        });

        return {
          ...queue,
          retryPolicy: queue.retryPolicies[0] || null,
          stats
        };
      })
    );

    return res.status(200).json({ queues: queuesWithStats });
  } catch (error) {
    console.error('List queues error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

export async function createQueue(req: AuthenticatedRequest, res: Response) {
  try {
    const { projectId } = req.params;
    const body = createQueueSchema.parse(req.body);

    const projectExists = await prisma.project.findUnique({
      where: { id: projectId }
    });

    if (!projectExists) {
      return res.status(404).json({ error: 'Project not found' });
    }

    // Check for duplicate queue names
    const existingQueue = await prisma.queue.findUnique({
      where: {
        projectId_name: {
          projectId,
          name: body.name
        }
      }
    });

    if (existingQueue) {
      return res.status(400).json({ error: `Queue with name '${body.name}' already exists in this project` });
    }

    const queue = await prisma.queue.create({
      data: {
        name: body.name,
        priority: body.priority,
        concurrencyLimit: body.concurrencyLimit,
        projectId,
        retryPolicies: {
          create: {
            strategy: body.retryPolicy.strategy,
            maxRetries: body.retryPolicy.maxRetries,
            baseDelayMs: body.retryPolicy.baseDelayMs,
            maxDelayMs: body.retryPolicy.maxDelayMs
          }
        }
      },
      include: {
        retryPolicies: true
      }
    });

    return res.status(214).json({
      ...queue,
      retryPolicy: queue.retryPolicies[0] || null
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Invalid input data', details: error.errors });
    }
    console.error('Create queue error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

export async function updateQueue(req: AuthenticatedRequest, res: Response) {
  try {
    const { queueId } = req.params;
    const body = updateQueueSchema.parse(req.body);

    const queue = await prisma.queue.findUnique({
      where: { id: queueId }
    });

    if (!queue) {
      return res.status(404).json({ error: 'Queue not found' });
    }

    const updatedQueue = await prisma.$transaction(async (tx) => {
      // Update queue details
      const q = await tx.queue.update({
        where: { id: queueId },
        data: {
          priority: body.priority,
          concurrencyLimit: body.concurrencyLimit,
          paused: body.paused
        },
        include: {
          retryPolicies: true
        }
      });

      // Update retry policy if provided
      if (body.retryPolicy) {
        const policy = q.retryPolicies[0];
        if (policy) {
          await tx.retryPolicy.update({
            where: { id: policy.id },
            data: {
              strategy: body.retryPolicy.strategy,
              maxRetries: body.retryPolicy.maxRetries,
              baseDelayMs: body.retryPolicy.baseDelayMs,
              maxDelayMs: body.retryPolicy.maxDelayMs
            }
          });
        } else {
          await tx.retryPolicy.create({
            data: {
              queueId,
              strategy: body.retryPolicy.strategy,
              maxRetries: body.retryPolicy.maxRetries,
              baseDelayMs: body.retryPolicy.baseDelayMs,
              maxDelayMs: body.retryPolicy.maxDelayMs
            }
          });
        }
      }

      return tx.queue.findUnique({
        where: { id: queueId },
        include: { retryPolicies: true }
      });
    });

    return res.status(200).json({
      ...updatedQueue,
      retryPolicy: updatedQueue?.retryPolicies[0] || null
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Invalid input data', details: error.errors });
    }
    console.error('Update queue error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

export async function deleteQueue(req: AuthenticatedRequest, res: Response) {
  try {
    const { queueId } = req.params;

    const queue = await prisma.queue.findUnique({
      where: { id: queueId }
    });

    if (!queue) {
      return res.status(404).json({ error: 'Queue not found' });
    }

    await prisma.queue.delete({
      where: { id: queueId }
    });

    return res.status(200).json({ message: 'Queue deleted successfully' });
  } catch (error) {
    console.error('Delete queue error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}
