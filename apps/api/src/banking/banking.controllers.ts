import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { minutes, Throttle } from '@nestjs/throttler';
import {
  addBankAccountSchema,
  resolveBankAccountSchema,
  type AddBankAccount,
  type Bank,
  type BankAccountDto,
  type ResolveBankAccount,
  type ResolvedBankAccount,
} from '@resell/shared';
import type { UserRow } from '../db/schema/index.js';
import { BankAccountsService } from './bank-accounts.service.js';
import { BanksService } from './banks.service.js';

@Controller('banks')
export class BanksController {
  constructor(private readonly banks: BanksService) {}

  @Get()
  list(): Promise<Bank[]> {
    return this.banks.list();
  }
}

@Controller('me/bank-accounts')
export class BankAccountsController {
  constructor(private readonly accounts: BankAccountsService) {}

  @Get()
  list(@CurrentUser() user: UserRow): Promise<BankAccountDto[]> {
    return this.accounts.list(user.id);
  }

  // Each resolve is a Paystack lookup; keep it tight per session.
  @Throttle({ session: { limit: 15, ttl: minutes(10) } })
  @Post('resolve')
  @HttpCode(200)
  resolve(
    @Body({ schema: resolveBankAccountSchema }) body: ResolveBankAccount,
  ): Promise<ResolvedBankAccount> {
    return this.accounts.resolve(body);
  }

  @Throttle({ session: { limit: 10, ttl: minutes(10) } })
  @Post()
  add(
    @CurrentUser() user: UserRow,
    @Body({ schema: addBankAccountSchema }) body: AddBankAccount,
  ): Promise<BankAccountDto> {
    return this.accounts.add(user.id, body);
  }

  @Post(':id/default')
  @HttpCode(200)
  setDefault(
    @CurrentUser() user: UserRow,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<BankAccountDto> {
    return this.accounts.setDefault(user.id, id);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUser() user: UserRow, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.accounts.remove(user.id, id);
  }
}
