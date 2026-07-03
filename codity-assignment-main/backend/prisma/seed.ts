import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding database...');

  // 1. Create a default admin user
  const adminEmail = 'admin@scheduler.com';
  const existingUser = await prisma.user.findUnique({
    where: { email: adminEmail }
  });

  let user;
  if (!existingUser) {
    const passwordHash = await bcrypt.hash('password123', 10);
    user = await prisma.user.create({
      data: {
        email: adminEmail,
        passwordHash,
        name: 'Admin User'
      }
    });
    console.log(`Created user: ${user.email}`);
  } else {
    user = existingUser;
    console.log(`User already exists: ${user.email}`);
  }

  // 2. Create organization
  let org = await prisma.organization.findFirst();
  if (!org) {
    org = await prisma.organization.create({
      data: {
        name: 'Demo Organization'
      }
    });
    console.log(`Created organization: ${org.name}`);
  }

  // Associate user to organization if not already
  const userOrg = await prisma.userOrganization.findUnique({
    where: {
      userId_organizationId: {
        userId: user.id,
        organizationId: org.id
      }
    }
  });

  if (!userOrg) {
    await prisma.userOrganization.create({
      data: {
        userId: user.id,
        organizationId: org.id,
        role: 'ADMIN'
      }
    });
    console.log('Associated user to organization');
  }

  // 3. Create project
  let project = await prisma.project.findFirst();
  if (!project) {
    project = await prisma.project.create({
      data: {
        name: 'Production Project',
        organizationId: org.id
      }
    });
    console.log(`Created project: ${project.name}`);
  }

  // 4. Create queues with retry policies
  const queueConfigs = [
    {
      name: 'default',
      priority: 0,
      concurrencyLimit: 5,
      strategy: 'EXPONENTIAL',
      maxRetries: 3,
      baseDelayMs: 1000,
      maxDelayMs: 10000
    },
    {
      name: 'high-priority',
      priority: 10,
      concurrencyLimit: 10,
      strategy: 'FIXED',
      maxRetries: 5,
      baseDelayMs: 500,
      maxDelayMs: 500
    },
    {
      name: 'low-priority',
      priority: -5,
      concurrencyLimit: 2,
      strategy: 'LINEAR',
      maxRetries: 2,
      baseDelayMs: 5000,
      maxDelayMs: 15000
    }
  ];

  for (const qConf of queueConfigs) {
    const existingQueue = await prisma.queue.findFirst({
      where: {
        projectId: project.id,
        name: qConf.name
      }
    });

    if (!existingQueue) {
      const queue = await prisma.queue.create({
        data: {
          name: qConf.name,
          priority: qConf.priority,
          concurrencyLimit: qConf.concurrencyLimit,
          projectId: project.id,
          retryPolicies: {
            create: {
              strategy: qConf.strategy,
              maxRetries: qConf.maxRetries,
              baseDelayMs: qConf.baseDelayMs,
              maxDelayMs: qConf.maxDelayMs
            }
          }
        }
      });
      console.log(`Created queue: ${queue.name} in project ${project.name}`);
    } else {
      console.log(`Queue ${qConf.name} already exists`);
    }
  }

  console.log('Seeding completed successfully!');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
