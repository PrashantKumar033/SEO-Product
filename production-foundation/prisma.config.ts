// Intended for a separate production-stack workspace with Prisma 7 installed.
import 'dotenv/config';
import { defineConfig, env } from 'prisma/config';
export default defineConfig({schema:'prisma/schema.prisma',migrations:{path:'prisma/migrations'},datasource:{url:env('DATABASE_URL')}});
