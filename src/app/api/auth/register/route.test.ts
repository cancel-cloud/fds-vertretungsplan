import { beforeEach, describe, expect, it, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import { __resetRateLimitStoreForTests } from '@/lib/security/rate-limit';
import { buildJsonRequest } from '@/test/http';
import { createUserRecord } from '@/test/factories/user-system';

const userFindUniqueMock = vi.fn();
const userCountMock = vi.fn();
const userCreateMock = vi.fn();

vi.mock('@/lib/prisma', () => ({
  prisma: {
    user: {
      findUnique: userFindUniqueMock,
      count: userCountMock,
      create: userCreateMock,
    },
  },
}));

describe('api/auth/register POST', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    __resetRateLimitStoreForTests();
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('ADMIN_EMAILS', 'bootstrap@example.com,other@example.com');
    vi.spyOn(bcrypt, 'hash').mockResolvedValue('hashed-password' as never);

    userFindUniqueMock.mockResolvedValue(null);
    userCountMock.mockResolvedValue(0);
    userCreateMock.mockResolvedValue(createUserRecord({ role: 'ADMIN' }));
  });

  it('allows first registration only for the bootstrap admin email', async () => {
    const { POST } = await import('@/app/api/auth/register/route');
    const response = await POST(
      buildJsonRequest('http://localhost/api/auth/register', {
        email: 'bootstrap@example.com',
        password: 'very-secure-password',
      })
    );
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(body.user.role).toBe('ADMIN');
    expect(userCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          role: 'ADMIN',
          email: 'bootstrap@example.com',
        }),
      })
    );
  });

  it('fails closed when no bootstrap admin email is configured and no admin exists', async () => {
    vi.stubEnv('ADMIN_EMAILS', '');

    const { POST } = await import('@/app/api/auth/register/route');
    const response = await POST(
      buildJsonRequest('http://localhost/api/auth/register', {
        email: 'first@example.com',
        password: 'very-secure-password',
      })
    );
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(String(body.error)).toContain('ADMIN_EMAILS');
    expect(userCreateMock).not.toHaveBeenCalled();
  });

  it('rejects first registration for non-bootstrap email', async () => {
    const { POST } = await import('@/app/api/auth/register/route');
    const response = await POST(
      buildJsonRequest('http://localhost/api/auth/register', {
        email: 'other@example.com',
        password: 'very-secure-password',
      })
    );
    const body = await response.json();

    expect(response.status).toBe(403);
    expect(String(body.error)).toContain('Bootstrap-Admin');
    expect(userCreateMock).not.toHaveBeenCalled();
  });

  it.each(['other@example.com', 'new-user@example.com', 'bootstrap@example.com'])(
    'registers %s as USER once an admin exists',
    async (email) => {
      userCountMock.mockResolvedValue(1);
      userCreateMock.mockImplementation(({ data }) => createUserRecord(data));

      const { POST } = await import('@/app/api/auth/register/route');
      const response = await POST(
        buildJsonRequest('http://localhost/api/auth/register', { email, password: 'very-secure-password' })
      );
      const body = await response.json();

      expect(response.status).toBe(201);
      expect(userCreateMock).toHaveBeenCalledWith({ data: expect.objectContaining({ email, role: 'USER' }) });
      expect(body.user.role).toBe('USER');
      expect(body.requiresAdminSetup).toBe(false);
    }
  );

  it('enforces registration throttling with 429 and Retry-After', async () => {
    userCountMock.mockResolvedValue(1);
    userCreateMock.mockResolvedValue(
      createUserRecord({ email: 'new-user@example.com', role: 'USER', passwordHash: 'hashed-password' })
    );
    const { POST } = await import('@/app/api/auth/register/route');

    for (let index = 0; index < 5; index += 1) {
      const response = await POST(
        buildJsonRequest('http://localhost/api/auth/register', {
          email: 'new-user@example.com',
          password: 'very-secure-password',
        })
      );
      expect(response.status).toBe(201);
    }

    const throttled = await POST(
      buildJsonRequest('http://localhost/api/auth/register', {
        email: 'new-user@example.com',
        password: 'very-secure-password',
      })
    );
    const body = await throttled.json();

    expect(throttled.status).toBe(429);
    expect(String(body.error)).toContain('Zu viele Registrierungsversuche');
    expect(throttled.headers.get('Retry-After')).toBeTruthy();
  });
});
