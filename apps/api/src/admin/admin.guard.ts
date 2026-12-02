import {
  applyDecorators,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UseGuards,
} from '@nestjs/common';
import type { UserRow } from '../db/schema/index.js';

/** Runs after the global authentication guard, which has set `request.user`. */
@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const user = context.switchToHttp().getRequest<{ user?: UserRow | null }>().user;
    if (user?.role !== 'admin') {
      throw new ForbiddenException({ message: 'Admins only', errorCode: 'admin_only' });
    }
    return true;
  }
}

/** Restricts a controller or route to admins. */
export const AdminOnly = () => applyDecorators(UseGuards(AdminGuard));
