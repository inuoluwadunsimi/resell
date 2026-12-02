import 'server-only';
import { userSchema, type UserDto } from '@resell/shared';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { serverEnv } from '../env';
import { ApiError } from './errors';

/** Server-side API calls, forwarding the visitor's cookies. Never cached. */
export async function serverApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  const cookieHeader = (await cookies()).toString();
  const res = await fetch(`${serverEnv.API_INTERNAL_URL}${path}`, {
    ...init,
    cache: 'no-store',
    headers: {
      Accept: 'application/json',
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      ...init.headers,
    },
  });
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, body);
  return body as T;
}

/** The signed-in user, or null. */
export async function getCurrentUser(): Promise<UserDto | null> {
  try {
    return userSchema.parse(await serverApi('/me'));
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

/** The signed-in user; otherwise redirects to /login and comes back to `returnTo`. */
export async function requireUser(returnTo: string): Promise<UserDto> {
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(returnTo)}`);
  return user;
}

/** The signed-in admin; anyone else gets a 404 so the back office isn't advertised. */
export async function requireAdmin(returnTo: string): Promise<UserDto> {
  const user = await requireUser(returnTo);
  if (user.role !== 'admin') notFound();
  return user;
}
