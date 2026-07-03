import { Response } from 'express';
import { z } from 'zod';
import { prisma } from '../services/db';
import { AuthenticatedRequest } from '../middleware/authMiddleware';

const projectCreateSchema = z.object({
  name: z.string().min(2),
  organizationId: z.string().optional()
});

export async function listProjects(req: AuthenticatedRequest, res: Response) {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });

    // Fetch projects belonging to any organization this user is in
    const userOrgs = await prisma.userOrganization.findMany({
      where: { userId },
      select: { organizationId: true }
    });

    const orgIds = userOrgs.map(uo => uo.organizationId);

    const projects = await prisma.project.findMany({
      where: {
        organizationId: { in: orgIds }
      },
      include: {
        organization: {
          select: { name: true }
        },
        _count: {
          select: { queues: true }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    return res.status(200).json({ projects });
  } catch (error) {
    console.error('List projects error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

export async function createProject(req: AuthenticatedRequest, res: Response) {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });

    const body = projectCreateSchema.parse(req.body);

    let orgId = body.organizationId;

    if (!orgId) {
      // Find the first organization the user belongs to
      const firstOrgRelation = await prisma.userOrganization.findFirst({
        where: { userId },
        select: { organizationId: true }
      });

      if (!firstOrgRelation) {
        return res.status(400).json({ error: 'User does not belong to any organization. Please sign up again.' });
      }

      orgId = firstOrgRelation.organizationId;
    } else {
      // Verify user belongs to the specified organization
      const belongs = await prisma.userOrganization.findUnique({
        where: {
          userId_organizationId: {
            userId,
            organizationId: orgId
          }
        }
      });
      if (!belongs) {
        return res.status(403).json({ error: 'You do not have access to this organization' });
      }
    }

    const project = await prisma.project.create({
      data: {
        name: body.name,
        organizationId: orgId
      }
    });

    // Create a default queue for the new project
    await prisma.queue.create({
      data: {
        name: 'default',
        projectId: project.id,
        priority: 0,
        concurrencyLimit: 5,
        retryPolicies: {
          create: {
            strategy: 'EXPONENTIAL',
            maxRetries: 3,
            baseDelayMs: 1000,
            maxDelayMs: 30000
          }
        }
      }
    });

    return res.status(214).json({ project });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Invalid input data', details: error.errors });
    }
    console.error('Create project error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}
