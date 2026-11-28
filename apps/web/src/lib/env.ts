import 'server-only';
import { z } from 'zod';

export const serverEnv = z
  .object({ API_INTERNAL_URL: z.url().default('http://localhost:4000/v1') })
  .parse({ API_INTERNAL_URL: process.env.API_INTERNAL_URL });
