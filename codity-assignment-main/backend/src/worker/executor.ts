import { prisma } from '../services/db';

export interface JobPayload {
  type?: 'HTTP_REQUEST' | 'SIMULATED_WORK';
  // HTTP properties
  url?: string;
  method?: string;
  headers?: Record<string, string>;
  body?: any;
  // Simulated Work properties
  durationMs?: number;
  failureRate?: number;
  errorMessage?: string;
}

export async function executeJob(jobId: string, rawPayload: string, attempt: number): Promise<void> {
  const payload: JobPayload = JSON.parse(rawPayload);
  const type = payload.type || 'SIMULATED_WORK';

  // Helper to append a job log to the database
  const log = async (level: 'INFO' | 'WARN' | 'ERROR', message: string) => {
    const formattedMessage = `[Attempt #${attempt}] ${message}`;
    console.log(`[Job ${jobId}] ${level}: ${formattedMessage}`);
    try {
      await prisma.jobLog.create({
        data: {
          jobId,
          level,
          message: formattedMessage
        }
      });
    } catch (e) {
      console.error('Failed to write job log:', e);
    }
  };

  await log('INFO', `Starting job execution. Type: ${type}`);

  if (type === 'HTTP_REQUEST') {
    if (!payload.url) {
      throw new Error('HTTP_REQUEST job requires a "url" in payload');
    }

    const method = payload.method || 'GET';
    const headers = payload.headers || {};
    const body = payload.body ? JSON.stringify(payload.body) : undefined;

    await log('INFO', `Sending HTTP ${method} to ${payload.url}`);

    const startTime = Date.now();
    try {
      const response = await fetch(payload.url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...headers
        },
        body
      });

      const responseText = await response.text();
      const duration = Date.now() - startTime;

      await log('INFO', `HTTP Response status: ${response.status} (${duration}ms)`);
      
      if (!response.ok) {
        throw new Error(`HTTP request failed with status ${response.status}: ${responseText.substring(0, 500)}`);
      }

      await log('INFO', `HTTP Request completed successfully: ${responseText.substring(0, 500)}`);
    } catch (err: any) {
      await log('ERROR', `HTTP Request failed: ${err.message}`);
      throw err;
    }
  } else {
    // Default: SIMULATED_WORK
    const durationMs = payload.durationMs ?? 2000;
    const failureRate = payload.failureRate ?? 0;
    const errorMessage = payload.errorMessage || 'Simulated execution failed';

    await log('INFO', `Running simulated work for ${durationMs}ms`);

    // Sleep
    await new Promise((resolve) => setTimeout(resolve, durationMs));

    // Determine failure
    if (Math.random() < failureRate) {
      await log('ERROR', `Simulated failure triggered (failure rate: ${failureRate})`);
      throw new Error(errorMessage);
    }

    await log('INFO', 'Simulated work completed successfully!');
  }
}
