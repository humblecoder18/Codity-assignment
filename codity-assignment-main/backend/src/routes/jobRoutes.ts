import { Router } from 'express';
import { createJob, createBatchJobs, listJobs, getJobDetails, retryJob, deleteJob } from '../controllers/jobController';
import { authMiddleware } from '../middleware/authMiddleware';

const router = Router();

router.use(authMiddleware as any);

router.post('/queue/:queueId', createJob as any);
router.post('/queue/:queueId/batch', createBatchJobs as any);
router.get('/queue/:queueId', listJobs as any);
router.get('/:jobId', getJobDetails as any);
router.post('/:jobId/retry', retryJob as any);
router.delete('/:jobId', deleteJob as any);

export default router;
