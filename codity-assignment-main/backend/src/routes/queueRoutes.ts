import { Router } from 'express';
import { listQueues, createQueue, updateQueue, deleteQueue } from '../controllers/queueController';
import { authMiddleware } from '../middleware/authMiddleware';

const router = Router();

router.use(authMiddleware as any);

router.get('/project/:projectId', listQueues as any);
router.post('/project/:projectId', createQueue as any);
router.patch('/:queueId', updateQueue as any);
router.delete('/:queueId', deleteQueue as any);

export default router;
