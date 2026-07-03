import dotenv from 'dotenv';
import path from 'path';

// Load env vars
dotenv.config({ path: path.join(__dirname, '../.env') });

export const config = {
  PORT: process.env.PORT ? parseInt(process.env.PORT) : 3000,
  JWT_SECRET: process.env.JWT_SECRET || 'scheduler_secret_key_12345!@#',
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '7d',
  REAPER_INTERVAL_MS: process.env.REAPER_INTERVAL_MS ? parseInt(process.env.REAPER_INTERVAL_MS) : 10000, // 10s
  STALE_WORKER_TIMEOUT_MS: process.env.STALE_WORKER_TIMEOUT_MS ? parseInt(process.env.STALE_WORKER_TIMEOUT_MS) : 30000, // 30s
};
