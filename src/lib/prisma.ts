import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@/generated/prisma/client';
import { resolveDemoAwareEnv } from '@/lib/demo-config';

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };
// Build and public routes can load this module without a configured database.
// Never let pg fall back to a local database when the URL is missing.
const adapter = {
  provider: 'postgres' as const,
  adapterName: '@prisma/adapter-pg',
  async connect() {
    const connectionString = resolveDemoAwareEnv('DATABASE_URL', 'DEMO_DATABASE_URL');
    if (!connectionString) throw new Error('Missing DATABASE_URL');
    const params = new URL(connectionString).searchParams;
    const limit = Number(params.get('connection_limit'));
    return new PrismaPg(
      {
        connectionString,
        max: Number.isSafeInteger(limit) && limit > 0 ? limit : 10,
        connectionTimeoutMillis: 10000,
      },
      { schema: params.get('schema') || 'public' }
    ).connect();
  },
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}
