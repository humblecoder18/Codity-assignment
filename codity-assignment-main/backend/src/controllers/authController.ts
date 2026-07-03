import { Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { prisma } from '../services/db';
import { config } from '../config';
import { AuthenticatedRequest } from '../middleware/authMiddleware';

const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  name: z.string().min(2)
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string()
});

export async function signup(req: AuthenticatedRequest, res: Response) {
  try {
    const body = signupSchema.parse(req.body);

    const existingUser = await prisma.user.findUnique({
      where: { email: body.email }
    });

    if (existingUser) {
      return res.status(400).json({ error: 'Email already registered' });
    }

    const passwordHash = await bcrypt.hash(body.password, 10);

    // Create User, Org, Project, and Default Queue in a transaction
    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: body.email,
          passwordHash,
          name: body.name
        }
      });

      const org = await tx.organization.create({
        data: {
          name: `${body.name}'s Organization`
        }
      });

      await tx.userOrganization.create({
        data: {
          userId: user.id,
          organizationId: org.id,
          role: 'ADMIN'
        }
      });

      const project = await tx.project.create({
        data: {
          name: 'My First Project',
          organizationId: org.id
        }
      });

      // Create default queue
      await tx.queue.create({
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

      return { user, project };
    });

    const token = jwt.sign(
      { id: result.user.id, email: result.user.email, name: result.user.name },
      config.JWT_SECRET,
      { expiresIn: config.JWT_EXPIRES_IN as any }
    );

    return res.status(214).json({
      message: 'Signup successful',
      token,
      user: {
        id: result.user.id,
        email: result.user.email,
        name: result.user.name
      },
      project: result.project
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Invalid input data', details: error.errors });
    }
    console.error('Signup error:', error);
    return res.status(500).json({ error: 'Internal server error during signup' });
  }
}

export async function login(req: AuthenticatedRequest, res: Response) {
  try {
    const body = loginSchema.parse(req.body);

    const user = await prisma.user.findUnique({
      where: { email: body.email }
    });

    if (!user) {
      return res.status(400).json({ error: 'Invalid email or password' });
    }

    const isValid = await bcrypt.compare(body.password, user.passwordHash);
    if (!isValid) {
      return res.status(400).json({ error: 'Invalid email or password' });
    }

    // Find the user's project
    const userOrg = await prisma.userOrganization.findFirst({
      where: { userId: user.id },
      include: {
        organization: {
          include: {
            projects: true
          }
        }
      }
    });

    const project = userOrg?.organization.projects[0] || null;

    const token = jwt.sign(
      { id: user.id, email: user.email, name: user.name },
      config.JWT_SECRET,
      { expiresIn: config.JWT_EXPIRES_IN as any }
    );

    return res.status(200).json({
      message: 'Login successful',
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name
      },
      project
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Invalid input data', details: error.errors });
    }
    console.error('Login error:', error);
    return res.status(500).json({ error: 'Internal server error during login' });
  }
}

export async function getProfile(req: AuthenticatedRequest, res: Response) {
  try {
    if (!req.user) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: {
        id: true,
        email: true,
        name: true,
        createdAt: true,
        organizations: {
          include: {
            organization: {
              include: {
                projects: true
              }
            }
          }
        }
      }
    });

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    return res.status(200).json({ user });
  } catch (error) {
    console.error('Get profile error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}
