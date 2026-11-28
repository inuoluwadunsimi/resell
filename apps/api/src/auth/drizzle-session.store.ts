import { Injectable } from '@nestjs/common';
import {
  AuthenticationStorage,
  type SessionRecord,
  type SessionStore,
} from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, lt, lte, sql } from 'drizzle-orm';
import { sessions, users } from '../db/schema/index.js';
import type { Database } from '../db/types.js';

type SessionRow = typeof sessions.$inferSelect;

/** The package's records leave optional fields out rather than null. */
function toRecord(row: SessionRow): SessionRecord {
  const { mfa, metadata, ...rest } = row;
  return { ...rest, ...(mfa ? { mfa } : {}), ...(metadata ? { metadata } : {}) };
}

/**
 * Sessions for @nestjs/authentication in Postgres. Every method that decides whether
 * something happens once is a single conditional statement, so it holds across instances.
 */
@Injectable()
export class DrizzleSessionStore implements SessionStore {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    storage: AuthenticationStorage,
  ) {
    storage.registerSource({ sessions: this });
  }

  async getSession(id: string): Promise<SessionRecord | undefined> {
    // One query per authenticated request: the session and its user together.
    const [row] = await this.db
      .select({ session: sessions, user: users })
      .from(sessions)
      .leftJoin(users, sql`${users.id}::text = ${sessions.userId}`)
      .where(eq(sessions.id, id));
    if (!row) return undefined;
    return { ...toRecord(row.session), extra: row.user ? { user: row.user } : {} };
  }

  async createSession(record: SessionRecord): Promise<void> {
    const { extra: _extra, ...values } = record;
    await this.db.insert(sessions).values(values);
    await this.db.delete(sessions).where(lte(sessions.expiresAt, record.createdAt));
  }

  async touchSession(id: string, lastActiveAt: Date): Promise<void> {
    // Conditional: a session deleted by a sign-out stays deleted.
    await this.db
      .update(sessions)
      .set({ lastActiveAt })
      .where(and(eq(sessions.id, id), lt(sessions.lastActiveAt, lastActiveAt)));
  }

  async deleteSession(id: string): Promise<boolean> {
    const deleted = await this.db
      .delete(sessions)
      .where(eq(sessions.id, id))
      .returning({ id: sessions.id });
    return deleted.length > 0;
  }

  async listUserSessions(userId: string): Promise<SessionRecord[]> {
    const rows = await this.db.select().from(sessions).where(eq(sessions.userId, userId));
    return rows.map(toRecord);
  }

  async deleteUserSessions(userId: string): Promise<void> {
    await this.db.delete(sessions).where(eq(sessions.userId, userId));
  }
}
