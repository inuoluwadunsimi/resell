import type { UserRow } from '../db/schema/index.js';

declare module '@nestjs/authentication' {
  interface AuthenticationTypes {
    user: UserRow;
    /** The user row joined by DrizzleSessionStore.getSession(), if it exists. */
    sessionExtra: { user?: UserRow };
  }
}
