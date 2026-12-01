import { defineConfig } from 'vitest/config';
import { testEnv } from './test/test-env.js';

export default defineConfig({
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts'],
    globalSetup: ['./test/global-setup.ts'],
    env: {
      ...testEnv(),
      NODE_ENV: 'test',
      OTP_SECRET: 'test-otp-secret-0123456789abcdef0123456789',
      // Senders are replaced in tests; make sure real providers are never configured.
      RESEND_API_KEY: '',
      TERMII_API_KEY: '',
      // A dummy key: the Paystack client is faked in tests, but webhooks need a secret to sign with.
      PAYSTACK_SECRET_KEY: 'sk_test_e2e_not_a_real_key',
    },
    // e2e suites share one database; keep them sequential.
    fileParallelism: false,
  },
});
