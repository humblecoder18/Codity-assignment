import express from 'express';
import cors from 'cors';
import path from 'path';
import { config } from './config';
import authRoutes from './routes/authRoutes';
import projectRoutes from './routes/projectRoutes';
import queueRoutes from './routes/queueRoutes';
import jobRoutes from './routes/jobRoutes';
import monitorRoutes from './routes/monitorRoutes';
import { startCronScheduler, stopCronScheduler } from './services/cronScheduler';
import { startReaper, stopReaper } from './worker/reaper';

const app = express();

// Standard Middlewares
app.use(cors());
app.use(express.json());

// API Request Logging
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    console.log(`[API] ${req.method} ${req.originalUrl} ${res.statusCode} - ${Date.now() - start}ms`);
  });
  next();
});

// REST API Routes
app.use('/api/auth', authRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/queues', queueRoutes);
app.use('/api/jobs', jobRoutes);
app.use('/api/monitor', monitorRoutes);

// Status endpoint
app.get('/api/status', (_req, res) => {
  res.status(200).json({ status: 'OK', timestamp: new Date() });
});

// Serve frontend static files in production
const frontendDistPath = path.join(__dirname, '../../frontend/dist');
app.use(express.static(frontendDistPath));

// Fallback to React app for non-API requests (for client-side routing)
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api')) {
    return next();
  }
  res.sendFile(path.join(frontendDistPath, 'index.html'), (err) => {
    if (err) {
      // If index.html isn't built yet, return a simple greeting
      res.status(200).send('Scheduler API is running. Frontend has not been built yet.');
    }
  });
});

// Start Server only if not running tests
let server: any;
if (process.env.NODE_ENV !== 'test') {
  server = app.listen(config.PORT, () => {
    console.log(`[Server] Express server running on port ${config.PORT}`);
    
    // Start the background services
    startCronScheduler();
    startReaper();
  });
}

// Graceful Shutdown
function shutdown(signal: string) {
  console.log(`[Server] Received ${signal}. Starting graceful shutdown...`);
  
  stopCronScheduler();
  stopReaper();
  
  if (server) {
    server.close(() => {
      console.log('[Server] HTTP server closed.');
      process.exit(0);
    });
  } else {
    process.exit(0);
  }
  
  // Timeout exit
  setTimeout(() => {
    console.error('[Server] Forced shutdown after timeout');
    process.exit(1);
  }, 10000);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

export default app;
