import { Router } from 'express';
import { listProjects, createProject } from '../controllers/projectController';
import { authMiddleware } from '../middleware/authMiddleware';

const router = Router();

// Apply auth middleware to all project routes
router.use(authMiddleware as any);

router.get('/', listProjects as any);
router.post('/', createProject as any);

export default router;
