import { Router } from 'express';
import { getWorkersList, getSystemMetrics } from '../controllers/monitorController';
import { authMiddleware } from '../middleware/authMiddleware';

const router = Router();

router.use(authMiddleware as any);

router.get('/workers', getWorkersList as any);
router.get('/metrics', getSystemMetrics as any);

export default router;
