import { Response } from 'express';
import { prisma } from '../services/db';
import { AuthenticatedRequest } from '../middleware/authMiddleware';

export async function getWorkersList(_req: AuthenticatedRequest, res: Response) {
  try {
    const workers = await prisma.worker.findMany({
      include: {
        heartbeats: {
          orderBy: { timestamp: 'desc' },
          take: 1
        },
        _count: {
          select: {
            executions: {
              where: { status: 'RUNNING' }
            }
          }
        }
      },
      orderBy: { lastHeartbeatAt: 'desc' }
    });

    const formattedWorkers = workers.map(w => {
      const lastHeartbeat = w.heartbeats[0] || null;
      return {
        id: w.id,
        name: w.name,
        status: w.status,
        lastHeartbeatAt: w.lastHeartbeatAt,
        cpuUsage: lastHeartbeat?.cpuUsage ?? 0,
        memoryUsage: lastHeartbeat?.memoryUsage ?? 0,
        activeJobsCount: w._count.executions
      };
    });

    return res.status(200).json({ workers: formattedWorkers });
  } catch (error) {
    console.error('Get workers list error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

export async function getSystemMetrics(req: AuthenticatedRequest, res: Response) {
  try {
    const { projectId } = req.query;

    const whereQueue: any = {};
    if (projectId) {
      whereQueue.projectId = projectId as string;
    }

    // 1. Get total queues
    const totalQueues = await prisma.queue.count({ where: whereQueue });

    // Find the queues matching project filter
    const queues = await prisma.queue.findMany({
      where: whereQueue,
      select: { id: true }
    });
    const queueIds = queues.map(q => q.id);

    // 2. Global job status breakdown
    const jobCounts = await prisma.job.groupBy({
      by: ['status'],
      where: { queueId: { in: queueIds } },
      _count: { id: true }
    });

    const statusBreakdown = {
      QUEUED: 0,
      SCHEDULED: 0,
      CLAIMED: 0,
      RUNNING: 0,
      COMPLETED: 0,
      FAILED: 0,
      DEAD: 0
    };

    jobCounts.forEach((group) => {
      const status = group.status as keyof typeof statusBreakdown;
      if (status in statusBreakdown) {
        statusBreakdown[status] = group._count.id;
      }
    });

    // 3. Worker counts
    const activeWorkersCount = await prisma.worker.count({
      where: { status: 'ACTIVE' }
    });
    const totalWorkersCount = await prisma.worker.count();

    // 4. Hourly throughput for the last 24 hours (Completed vs Failed)
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const recentExecutions = await prisma.jobExecution.findMany({
      where: {
        startedAt: { gte: oneDayAgo },
        status: { in: ['COMPLETED', 'FAILED'] },
        job: { queueId: { in: queueIds } }
      },
      select: {
        status: true,
        startedAt: true
      }
    });

    // Bucket executions by hour
    const hourlyBuckets: Record<string, { hour: string; completed: number; failed: number }> = {};
    
    // Initialize 24 buckets
    for (let i = 23; i >= 0; i--) {
      const d = new Date(Date.now() - i * 60 * 60 * 1000);
      const hourStr = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const bucketKey = d.toISOString().slice(0, 13); // YYYY-MM-DDTHH
      hourlyBuckets[bucketKey] = { hour: hourStr, completed: 0, failed: 0 };
    }

    recentExecutions.forEach((exec) => {
      const bucketKey = exec.startedAt.toISOString().slice(0, 13);
      if (hourlyBuckets[bucketKey]) {
        if (exec.status === 'COMPLETED') {
          hourlyBuckets[bucketKey].completed++;
        } else if (exec.status === 'FAILED') {
          hourlyBuckets[bucketKey].failed++;
        }
      }
    });

    const throughputData = Object.values(hourlyBuckets);

    // 5. Compute average execution latency (completed jobs duration)
    const sampleCompletedExecutions = await prisma.jobExecution.findMany({
      where: {
        status: 'COMPLETED',
        finishedAt: { not: null },
        job: { queueId: { in: queueIds } }
      },
      take: 100,
      orderBy: { finishedAt: 'desc' },
      select: {
        startedAt: true,
        finishedAt: true
      }
    });

    let avgLatencyMs = 0;
    if (sampleCompletedExecutions.length > 0) {
      const totalDuration = sampleCompletedExecutions.reduce((acc, exec) => {
        const duration = exec.finishedAt!.getTime() - exec.startedAt.getTime();
        return acc + duration;
      }, 0);
      avgLatencyMs = Math.round(totalDuration / sampleCompletedExecutions.length);
    }

    // 6. DLQ count
    const dlqCount = await prisma.deadLetterQueue.count({
      where: { queueId: { in: queueIds } }
    });

    return res.status(200).json({
      queuesCount: totalQueues,
      jobsCount: statusBreakdown,
      activeWorkersCount,
      totalWorkersCount,
      throughputData,
      avgLatencyMs,
      dlqCount
    });
  } catch (error) {
    console.error('Get system metrics error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}
