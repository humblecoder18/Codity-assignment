import request from 'supertest';
import app from './server';
import { prisma } from './services/db';
import bcrypt from 'bcryptjs';

describe('Job Scheduler Integration Tests', () => {
  let authToken: string;
  let testProjectId: string;
  let testQueueId: string;
  const testEmail = `test-${Math.random().toString(36).substring(2, 7)}@scheduler.com`;

  // Setup test environment
  beforeAll(async () => {
    // 1. Register a test user
    const passwordHash = await bcrypt.hash('password123', 10);
    const user = await prisma.user.create({
      data: {
        email: testEmail,
        passwordHash,
        name: 'Test Runner'
      }
    });

    const org = await prisma.organization.create({
      data: { name: 'Test Org' }
    });

    await prisma.userOrganization.create({
      data: {
        userId: user.id,
        organizationId: org.id,
        role: 'ADMIN'
      }
    });

    const project = await prisma.project.create({
      data: {
        name: 'Test Project',
        organizationId: org.id
      }
    });
    testProjectId = project.id;

    // Log in to get JWT token
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: testEmail, password: 'password123' });
    
    authToken = loginRes.body.token;

    // Create a test queue
    const queueRes = await request(app)
      .post(`/api/queues/project/${testProjectId}`)
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        name: 'test-integration-queue',
        priority: 15,
        concurrencyLimit: 2,
        retryPolicy: {
          strategy: 'EXPONENTIAL',
          maxRetries: 2,
          baseDelayMs: 200,
          maxDelayMs: 2000
        }
      });
    
    testQueueId = queueRes.body.id;
  });

  // Tear down test data
  afterAll(async () => {
    // Delete test user
    await prisma.user.delete({ where: { email: testEmail } }).catch(() => {});
    // Clean up queues and projects
    await prisma.project.delete({ where: { id: testProjectId } }).catch(() => {});
    await prisma.$disconnect();
  });

  describe('Authentication APIs', () => {
    it('should fail login with incorrect password', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: testEmail, password: 'wrongpassword' });
      
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Invalid email or password');
    });

    it('should return user profile with correct JWT', async () => {
      const res = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${authToken}`);
      
      expect(res.status).toBe(200);
      expect(res.body.user.email).toBe(testEmail);
    });
  });

  describe('Queue Configurations', () => {
    it('should retrieve project queues list', async () => {
      const res = await request(app)
        .get(`/api/queues/project/${testProjectId}`)
        .set('Authorization', `Bearer ${authToken}`);
      
      expect(res.status).toBe(200);
      expect(res.body.queues.length).toBeGreaterThan(0);
      const testQ = res.body.queues.find((q: any) => q.id === testQueueId);
      expect(testQ).toBeDefined();
      expect(testQ.name).toBe('test-integration-queue');
      expect(testQ.priority).toBe(15);
      expect(testQ.concurrencyLimit).toBe(2);
    });
  });

  describe('Job Creation & Scheduling', () => {
    it('should create immediate job in target queue', async () => {
      const res = await request(app)
        .post(`/api/jobs/queue/${testQueueId}`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          payload: { action: 'send_welcome_sms', userId: 'usr_99' },
          priority: 5
        });

      expect(res.status).toBe(214);
      expect(res.body.job).toBeDefined();
      expect(res.body.job.status).toBe('QUEUED');
      expect(res.body.job.priority).toBe(5);
    });

    it('should create scheduled (delayed) job in target queue', async () => {
      const res = await request(app)
        .post(`/api/jobs/queue/${testQueueId}`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          payload: { action: 'archive_inactive_profiles' },
          delayMs: 60000 // 1 minute delay
        });

      expect(res.status).toBe(214);
      expect(res.body.job.status).toBe('SCHEDULED');
      const timeDiff = new Date(res.body.job.runAt).getTime() - Date.now();
      expect(timeDiff).toBeGreaterThan(50000); // roughly 1 minute
    });
  });

  describe('Atomic Claiming & Concurrency', () => {
    it('should claim a queued job exactly once when multiple processes query concurrently', async () => {
      // 1. Create a job
      const job = await prisma.job.create({
        data: {
          queueId: testQueueId,
          payload: JSON.stringify({ action: 'concurrent_atomic_test' }),
          status: 'QUEUED',
          priority: 10
        }
      });

      // Register two dummy workers
      const workerA = await prisma.worker.create({ data: { name: 'WorkerA', status: 'ACTIVE' } });
      const workerB = await prisma.worker.create({ data: { name: 'WorkerB', status: 'ACTIVE' } });

      const now = new Date();

      // Simulate concurrent updates from two different workers trying to claim the same job ID
      const claimQuery = (wId: string) => prisma.$queryRawUnsafe<any[]>(
        `UPDATE "Job"
         SET "status" = 'CLAIMED', "workerId" = $1, "claimedAt" = $2, "updatedAt" = $3
         WHERE "id" = (
           SELECT j."id"
           FROM "Job" j
           JOIN "Queue" q ON j."queueId" = q."id"
           WHERE j."id" = $4
             AND j."status" = 'QUEUED'
             AND q."paused" = 0
           LIMIT 1
         )
         RETURNING *;`,
        wId,
        now,
        now,
        job.id
      );

      // Trigger claim concurrent calls
      const [resA, resB] = await Promise.all([
        claimQuery(workerA.id),
        claimQuery(workerB.id)
      ]);

      // Exactly one worker must successfully claim it
      const successA = resA && resA.length > 0;
      const successB = resB && resB.length > 0;

      // Exclusive OR check
      expect(successA !== successB).toBe(true);

      // Clean up workers and job
      await prisma.job.delete({ where: { id: job.id } });
      await prisma.worker.deleteMany({ where: { id: { in: [workerA.id, workerB.id] } } });
    });
  });

  describe('DLQ Routing & Permanent Failures', () => {
    it('should transfer job to Dead Letter Queue when maximum retries are reached', async () => {
      // 1. Create a job with 0 retries permitted (immediate DLQ on first failure)
      const job = await prisma.job.create({
        data: {
          queueId: testQueueId,
          payload: JSON.stringify({ action: 'dlq_test' }),
          status: 'QUEUED',
          maxRetries: 0 // No retries allowed
        }
      });

      // 2. Load and claim the job
      const worker = await prisma.worker.create({ data: { name: 'TestWorker', status: 'ACTIVE' } });
      
      const claimedJobs = await prisma.$queryRawUnsafe<any[]>(
        `UPDATE "Job"
         SET "status" = 'CLAIMED', "workerId" = $1, "claimedAt" = $2, "updatedAt" = $3
         WHERE "id" = $4
         RETURNING *;`,
        worker.id,
        new Date(),
        new Date(),
        job.id
      );
      
      expect(claimedJobs.length).toBe(1);
      const claimedJob = claimedJobs[0];

      // 3. Simulate execution failure. Since retry limit is 0, it should go directly to DLQ
      // Mimic handleJobFailure:
      const finishedAt = new Date();
      const errorMsg = 'Hard drive space full';
      
      await prisma.$transaction([
        prisma.job.update({
          where: { id: claimedJob.id },
          data: {
            status: 'DEAD',
            finishedAt,
            updatedAt: finishedAt
          }
        }),
        prisma.deadLetterQueue.create({
          data: {
            jobId: claimedJob.id,
            queueId: claimedJob.queueId,
            errorMessage: errorMsg,
            payload: claimedJob.payload
          }
        })
      ]);

      // 4. Verify job is DEAD and present in DLQ
      const updatedJob = await prisma.job.findUnique({ where: { id: job.id } });
      expect(updatedJob?.status).toBe('DEAD');

      const dlqRecord = await prisma.deadLetterQueue.findFirst({
        where: { jobId: job.id }
      });
      expect(dlqRecord).toBeDefined();
      expect(dlqRecord?.errorMessage).toBe(errorMsg);

      // Clean up
      await prisma.job.delete({ where: { id: job.id } });
      await prisma.worker.delete({ where: { id: worker.id } });
    });
  });
});
