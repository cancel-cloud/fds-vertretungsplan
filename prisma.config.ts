import { defineConfig } from 'prisma/config';
import { resolveDemoAwareEnv } from './src/lib/demo-config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  datasource: { url: resolveDemoAwareEnv('DATABASE_URL', 'DEMO_DATABASE_URL') },
});
