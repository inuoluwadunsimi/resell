import { Body, Controller, Get, NotFoundException, Patch } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { updateProfileSchema, type UpdateProfile, type UserDto } from '@resell/shared';
import type { UserRow } from '../db/schema/index.js';
import { toUserDto, UsersRepository } from './users.repository.js';

@Controller('me')
export class MeController {
  constructor(private readonly users: UsersRepository) {}

  @Get()
  me(@CurrentUser() user: UserRow): UserDto {
    return toUserDto(user);
  }

  @Patch()
  async update(
    @CurrentUser() user: UserRow,
    @Body({ schema: updateProfileSchema }) body: UpdateProfile,
  ): Promise<UserDto> {
    const updated = await this.users.updateProfile(user.id, body);
    if (!updated) throw new NotFoundException();
    return toUserDto(updated);
  }
}
