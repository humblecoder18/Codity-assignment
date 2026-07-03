import { PrismaClient } from '@prisma/client';

export const prisma = new PrismaClient();

// Handle graceful connection closures
process.on('beforeExit', async () => {
  await prisma.$disconnect();
});
