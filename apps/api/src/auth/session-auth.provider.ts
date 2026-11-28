import { Injectable } from '@nestjs/common';
import {
  AuthenticationRegistry,
  SessionCookieProvider,
  type SessionRecord,
} from '@nestjs/authentication';
import type { UserRow } from '../db/schema/index.js';
import { UsersRepository } from '../users/users.repository.js';

@Injectable()
export class SessionAuth extends SessionCookieProvider<UserRow> {
  constructor(
    private readonly usersRepository: UsersRepository,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerProvider(this);
  }

  /** Runs on every cookie request. Returning null (deleted or suspended user) ends the session. */
  async validate(session: SessionRecord): Promise<UserRow | null> {
    const user = session.extra?.user ?? (await this.usersRepository.findById(session.userId));
    return user && user.status === 'active' ? user : null;
  }
}
