# Distributed Job Scheduler

A production-inspired, reliable, and highly concurrent distributed background job scheduling platform built with **TypeScript**, **Node.js/Express**, **Prisma ORM**, **SQLite (WAL Mode)**, and **React**.

This platform supports immediate, delayed, recurring (cron), and batch jobs. It guarantees **atomic job claiming** to prevent double-execution, enforces **global queue concurrency limits**, maintains worker heartbeats with CPU/RAM metrics, automatically re-enqueues jobs if a worker crashes, and presents visual metrics in a premium dark-mode dashboard.

---

## Architecture Diagram

```mermaid
graph TD
    Client[React Dashboard] <-->|REST APIs & Polling| API[Express API Server]
    API <-->|Prisma ORM| DB[(SQLite Database File)]
    
    Worker1[Worker Node 1] <-->|Heartbeats & Claim Job| DB
    Worker2[Worker Node 2] <-->|Heartbeats & Claim Job| DB
    
    subgraph Express Backend Process
        Cron[Cron Scheduler Loop] -->|Evaluate Schedules| DB
        Reaper[Worker Reaper Loop] -->|Failover Recovery| DB
    end

    subgraph Worker Process
        Poll[Polling Loop] -->|Atomic Dequeue SQL| Concurrency[Concurrency Manager]
        Concurrency -->|Async Execution| Exec[Job Executors]
        Exec -->|Write Logs & History| DB
    end
```

---

## Database Design & ER Diagram

```mermaid
erDiagram
    User ||--o{ UserOrganization : belongs
    Organization ||--o{ UserOrganization : houses
    Organization ||--o{ Project : owns
    Project ||--o{ Queue : has
    Queue ||--o{ Job : contains
    Queue ||--o{ RetryPolicy : configures
    Queue ||--o{ DeadLetterQueue : routes
    Job ||--o{ JobExecution : records
    Job ||--o{ JobLog : writes
    Job ||--o{ DeadLetterQueue : details
    Worker ||--o{ WorkerHeartbeat : logs
    Worker ||--o{ Job : claims
    Worker ||--o{ JobExecution : processes
    
    User {
        string id PK
        string email UK
        string passwordHash
        string name
        datetime createdAt
    }
    
    Organization {
        string id PK
        string name
        datetime createdAt
    }

    UserOrganization {
        string userId PK, FK
        string organizationId PK, FK
        string role
    }

    Project {
        string id PK
        string name
        string organizationId FK
        datetime createdAt
    }

    Queue {
        string id PK
        string name UK
        string projectId FK
        int priority
        int concurrencyLimit
        boolean paused
        datetime createdAt
    }

    RetryPolicy {
        string id PK
        string queueId FK, UK
        string strategy
        int maxRetries
        int baseDelayMs
        int maxDelayMs
    }

    Job {
        string id PK
        string queueId FK
        string payload
        string status
        int priority
        datetime runAt
        string cron
        string workerId FK
        int retryCount
        datetime createdAt
        datetime claimedAt
        datetime finishedAt
        int maxRetries
        string retryStrategy
        int baseDelayMs
        int maxDelayMs
    }

    Worker {
        string id PK
        string name
        string status
        datetime lastHeartbeatAt
        datetime createdAt
    }

    WorkerHeartbeat {
        string id PK
        string workerId FK
        float cpuUsage
        float memoryUsage
        int activeJobs
        datetime timestamp
    }

    JobExecution {
        string id PK
        string jobId FK
        string workerId FK
        int attemptNumber
        string status
        datetime startedAt
        datetime finishedAt
        string errorMessage
        string stackTrace
    }

    JobLog {
        string id PK
        string jobId FK
        string level
        string message
        datetime timestamp
    }

    DeadLetterQueue {
        string id PK
        string jobId FK
        string queueId FK
        datetime failedAt
        string errorMessage
        string payload
    }
    
    CronSchedule {
        string id PK
        string name
        string queueId
        string cron
        string payload
        int priority
        datetime lastRunAt
        datetime nextRunAt
    }
```

### Key DB Choices & Normalization
1. **Primary & Foreign Keys:** Every entity uses standard `UUID` strings as primary keys to scale across nodes. Relationships enforce strict relational integrity with Cascading Rules (e.g., deleting a Project cascade-deletes Queues; deleting a Worker sets `workerId` to `null` to retain execution history).
2. **SQLite WAL (Write-Ahead Log) Mode:** By executing `PRISMA` migrations, SQLite automatically initializes WAL mode, enabling multiple reader processes to run concurrently alongside a single write process without locks.
3. **Indexes for Polling Performance:** 
   - `Job(status, runAt, priority, createdAt)`: Supports index-backed sorting and filtering during polling.
   - `Job(queueId, status)`: Used to calculate active executions per queue for global concurrency enforcement.
   - `Worker(lastHeartbeatAt, status)`: Accelerates the reaper's scan for crashed workers.
   - `JobLog(jobId)` and `JobExecution(jobId)`: Accelerates inspector rendering.

---

## Reliability, Concurrency & Failover

### 1. Atomic Job Dequeuing
To prevent race conditions where multiple workers query the database and pull the same task, the worker triggers an atomic SQLite `UPDATE` query:
```sql
UPDATE "Job"
SET "status" = 'CLAIMED', "workerId" = ?, "claimedAt" = ?, "updatedAt" = ?
WHERE "id" = (
  SELECT j."id"
  FROM "Job" j
  JOIN "Queue" q ON j."queueId" = q."id"
  WHERE j."status" = 'QUEUED'
    AND (j."runAt" IS NULL OR j."runAt" <= ?)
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
RETURNING *;
```
This updates, locks, and returns the single claimed job atomically. If no matching job satisfies the queue's global concurrency limits or paused state, it returns empty and the worker sleeps.

### 2. Backoff Retry Policies
If a job throws an exception, the worker calculates the next scheduled execution time using the target policy:
- **FIXED:** `runAt = now + baseDelayMs`
- **LINEAR:** `runAt = now + (baseDelayMs * retryCount)`
- **EXPONENTIAL:** `runAt = now + min(baseDelayMs * 2^(retryCount - 1), maxDelayMs)`

Once `retryCount >= maxRetries`, the status shifts to `DEAD` and a copy is routed to the `DeadLetterQueue` table for manual recovery.

### 3. Worker Crash Recovery (Reaper)
Every 10 seconds, the API server runs the Reaper Sentinel. If a worker hasn't reported a heartbeat for over 30 seconds:
1. The worker's status shifts to `OFFLINE`.
2. All jobs marked `CLAIMED` or `RUNNING` by that worker are checked:
   - If they have retries remaining, they are re-queued to `QUEUED` with `workerId = null` to be picked up by active workers.
   - If retries are exhausted, they are moved to the Dead Letter Queue.
   - A failover warning log is appended to the job's log history.

---

## REST API Reference

All routes (except `/api/auth`) require the `Authorization: Bearer <JWT_TOKEN>` header.

### Authentication
* `POST /api/auth/signup`: Sign up. Auto-provisions a default organization, first project, and a default queue.
* `POST /api/auth/login`: Log in. Returns user data and JWT token.
* `GET /api/auth/me`: Get active user profile.

### Projects
* `GET /api/projects`: List projects the user has access to.
* `POST /api/projects`: Create a project. Auto-creates a default queue inside it.

### Queues
* `GET /api/queues/project/:projectId`: List queues in a project along with real-time job status breakdowns.
* `POST /api/queues/project/:projectId`: Create a queue with custom retry policies.
* `PATCH /api/queues/:queueId`: Update queue configuration (priority, global limits, paused status, retry policy).
* `DELETE /api/queues/:queueId`: Delete an empty queue.

### Jobs
* `POST /api/jobs/queue/:queueId`: Create an immediate, delayed (`delayMs`), or recurring (`cron`) job.
* `POST /api/jobs/queue/:queueId/batch`: Create a batch array of jobs in a single transaction.
* `GET /api/jobs/queue/:queueId`: List jobs (paginated, filter by status, search payload text).
* `GET /api/jobs/:jobId`: Get complete job details, execution history, and logs.
* `POST /api/jobs/:jobId/retry`: Manually reschedule a failed or dead job.
* `DELETE /api/jobs/:jobId`: Cancel/delete a job.

### System Monitoring
* `GET /api/monitor/workers`: List online workers and their CPU/RAM metrics.
* `GET /api/monitor/metrics`: Aggregate metrics, averages processing latency, and throughput numbers over the last 24 hours.

---

## Setup & Running Locally

### Prerequisites
* **Node.js** (v20+ recommended)
* **npm** (v10+ recommended)
* SQLite (built-in)

### Installation
1. Clone this repository.
2. Run the dependency installation command from the root directory:
   ```bash
   npm run install:all
   ```
   This installs dependencies for the root concurrently runner, the backend server, and the React frontend.

### Database Setup
To set up the SQLite database and tables, run:
```bash
# Inside root or backend folder
npm run prisma:migrate --prefix backend
```
Then, seed the database with a test user (`admin@scheduler.com` / `password123`) and initial queues:
```bash
npm run seed --prefix backend
```

### Running the Application
To run the development servers, run:
```bash
npm run dev
```
This boots:
* The **Express Server API** on `http://localhost:3000`
* The **React Vite Dashboard** on `http://localhost:5173` (configured to proxy API calls to port 3000)

To start a worker process that claims and executes jobs:
```bash
npm run worker
```
You can run multiple worker processes in separate terminals (e.g. `WORKER_NAME=Node-2 CONCURRENCY=5 npm run worker`) to observe distributed claiming and load sharing!

### Running Automated Tests
Run integration tests checking concurrency limits, atomic locks, retries, and DLQ pipelines:
```bash
npm test
```
