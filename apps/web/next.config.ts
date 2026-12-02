import path from 'node:path';
import type { NextConfig } from 'next';

const apiUrl = (process.env.API_INTERNAL_URL ?? 'http://localhost:4000/v1').replace(/\/$/, '');

const nextConfig: NextConfig = {
  // Self-contained server for the Docker image; traced from the monorepo root so the
  // workspace packages are included. (`next build` runs in apps/web.)
  output: 'standalone',
  outputFileTracingRoot: path.resolve(process.cwd(), '../..'),
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
  // Browser -> /api/* -> NestJS. Keeps the session cookie first-party and avoids CORS.
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiUrl}/:path*` }];
  },
};

export default nextConfig;
