import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { OtpChannel, UserDto } from '@resell/shared';
import { eq } from 'drizzle-orm';
import { users, type UserRow } from '../db/schema/index.js';
import type { Database } from '../db/types.js';

export function toUserDto(user: UserRow): UserDto {
  return {
    id: user.id,
    email: user.email,
    phone: user.phone,
    displayName: user.displayName,
    role: user.role,
    createdAt: user.createdAt.toISOString(),
  };
}

@Injectable()
export class UsersRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async findById(id: string): Promise<UserRow | undefined> {
    const [user] = await this.db.select().from(users).where(eq(users.id, id));
    return user;
  }

  async findByContact(channel: OtpChannel, destination: string): Promise<UserRow | undefined> {
    const column = channel === 'email' ? users.email : users.phone;
    const [user] = await this.db.select().from(users).where(eq(column, destination));
    return user;
  }

  /**
   * Returns the user owning a verified contact, creating the account on first sign-in.
   * Safe under concurrency: a parallel sign-up for the same contact resolves to one user.
   */
  async findOrCreateByVerifiedContact(
    channel: OtpChannel,
    destination: string,
  ): Promise<{ user: UserRow; created: boolean }> {
    const existing = await this.findByContact(channel, destination);
    if (existing) return { user: existing, created: false };

    const now = new Date();
    const values =
      channel === 'email'
        ? { email: destination, emailVerifiedAt: now }
        : { phone: destination, phoneVerifiedAt: now };
    const [created] = await this.db.insert(users).values(values).onConflictDoNothing().returning();
    if (created) return { user: created, created: true };

    const raced = await this.findByContact(channel, destination);
    if (!raced) throw new Error('User vanished after conflicting insert');
    return { user: raced, created: false };
  }

  async updateProfile(id: string, changes: { displayName: string }): Promise<UserRow | undefined> {
    const [user] = await this.db.update(users).set(changes).where(eq(users.id, id)).returning();
    return user;
  }
}
