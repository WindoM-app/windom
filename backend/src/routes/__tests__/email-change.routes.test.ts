import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LightMyRequestResponse } from 'fastify';
import { buildApp } from '../../app.js';
import { db } from '../../db/client.js';
import { auditLogs, emailTokens, users } from '../../db/schema.js';
import { hashPassword } from '../../lib/password.js';
import { signAccessToken } from '../../lib/jwt.js';
import * as mail from '../../lib/email.js';
import { createSession, findSessionByToken } from '../../services/session.service.js';
import { MAX_EMAIL_CHANGES_PER_DAY, resetPassword, sendPasswordReset } from '../../services/auth-email.service.js';
import { buildTestApp } from '../../test-utils/app.js';
import { closeDb, truncateAll } from '../../test-utils/db.js';

/** Changing the sign-in address (issue #708): re-authentication, proof of the new address, revocation. */
vi.mock('../../lib/email.js', () => ({
  sendVerificationEmail: vi.fn(() => Promise.resolve()),
  sendPasswordResetEmail: vi.fn(() => Promise.resolve()),
  sendGoogleOnlyResetEmail: vi.fn(() => Promise.resolve()),
  sendEmailChangeConfirmEmail: vi.fn(() => Promise.resolve()),
  sendEmailAlreadyRegisteredEmail: vi.fn(() => Promise.resolve()),
  sendEmailChangeRequestedNotice: vi.fn(() => Promise.resolve()),
  sendEmailChangedNotice: vi.fn(() => Promise.resolve()),
}));

const app = await buildTestApp();
const meta = { ip: '127.0.0.1', userAgent: 'test' };
const PASSWORD = 'original-password';
const OLD = 'old@example.com';
const NEW = 'new@example.com';

beforeEach(async () => {
  await truncateAll();
  vi.clearAllMocks();
});
afterAll(async () => {
  await app.close();
  await closeDb();
});

interface Account {
  id: string;
  auth: { authorization: string };
}

async function account(opts: { email?: string; password?: string | null; verified?: boolean } = {}): Promise<Account> {
  const email = opts.email ?? OLD;
  const password = opts.password === undefined ? PASSWORD : opts.password;
  const [user] = await db
    .insert(users)
    .values({
      email,
      name: 'Ada',
      passwordHash: password === null ? null : await hashPassword(password),
      emailVerified: opts.verified ?? true,
    })
    .returning({ id: users.id });
  const token = await signAccessToken({ sub: user.id, email, name: 'Ada', emailVerified: true });
  return { id: user.id, auth: { authorization: `Bearer ${token}` } };
}

const request = (a: Account, payload: Record<string, unknown> = {}): Promise<LightMyRequestResponse> =>
  app.inject({
    method: 'POST',
    url: '/me/email',
    headers: a.auth,
    payload: { newEmail: NEW, currentPassword: PASSWORD, ...payload },
  });

const confirm = (token: string): Promise<LightMyRequestResponse> =>
  app.inject({ method: 'POST', url: '/auth/confirm-email-change', payload: { token } });

const sentToken = (): string => vi.mocked(mail.sendEmailChangeConfirmEmail).mock.calls.at(-1)?.[1] ?? '';
const userRow = async (id: string) => (await db.select().from(users).where(eq(users.id, id)))[0];

describe('POST /me/email', () => {
  it('changes nothing yet: mails a link to the new address and a notice to the old one', async () => {
    const a = await account();
    const res = await request(a);

    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ ok: true });
    expect(await userRow(a.id)).toMatchObject({ email: OLD });
    expect(mail.sendEmailChangeConfirmEmail).toHaveBeenCalledWith(NEW, expect.any(String));
    expect(mail.sendEmailChangeRequestedNotice).toHaveBeenCalledWith(OLD, 'Ada', NEW);
    const [row] = await db.select().from(emailTokens);
    expect(row).toMatchObject({ type: 'change_email', newEmail: NEW });
    expect(row.token).not.toBe(sentToken());
  });

  it('needs a token', async () => {
    const res = await app.inject({ method: 'POST', url: '/me/email', payload: {} });
    expect(res.statusCode).toBe(401);
  });

  it.each([
    ['not an address', { newEmail: 'nope' }],
    ['no password', { currentPassword: undefined }],
    ['an address longer than 254 characters', { newEmail: `${'a'.repeat(250)}@example.com` }],
  ])('refuses %s', async (_label, payload) => {
    const a = await account();
    expect((await request(a, payload)).statusCode).toBe(400);
    expect(await db.select().from(emailTokens)).toEqual([]);
  });

  it('refuses a wrong current password', async () => {
    const a = await account();
    const res = await request(a, { currentPassword: 'wrong-password' });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'WRONG_PASSWORD' });
    expect(mail.sendEmailChangeConfirmEmail).not.toHaveBeenCalled();
    expect(mail.sendEmailChangeRequestedNotice).not.toHaveBeenCalled();
  });

  it('refuses a Google-only account, which has nothing to re-authenticate with', async () => {
    const a = await account({ password: null });
    const res = await request(a);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'NO_PASSWORD_SET' });
  });

  it('refuses the address the account already has, in any case', async () => {
    const a = await account();
    const res = await request(a, { newEmail: 'OLD@example.com' });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'SAME_EMAIL' });
  });

  it('answers a taken address exactly like a free one, and sends its owner no link', async () => {
    const a = await account();
    await account({ email: 'Taken@example.com' });
    const free = await request(a);
    vi.clearAllMocks();
    const taken = await request(a, { newEmail: 'taken@example.com' });

    expect(taken.statusCode).toBe(free.statusCode);
    expect(taken.body).toBe(free.body);
    expect(mail.sendEmailChangeConfirmEmail).not.toHaveBeenCalled();
    expect(mail.sendEmailAlreadyRegisteredEmail).toHaveBeenCalledWith('taken@example.com');
    expect(mail.sendEmailChangeRequestedNotice).toHaveBeenCalledOnce();
  });

  it(`allows ${MAX_EMAIL_CHANGES_PER_DAY} requests per account per day`, async () => {
    const a = await account();
    for (let n = 0; n < MAX_EMAIL_CHANGES_PER_DAY; n++) expect((await request(a)).statusCode).toBe(200);
    const res = await request(a);
    expect(res.statusCode).toBe(429);
    expect(res.json()).toMatchObject({ code: 'EMAIL_CHANGE_LIMIT' });

    await db.update(auditLogs).set({ createdAt: new Date(Date.now() - 25 * 3_600_000) });
    expect((await request(a)).statusCode).toBe(200);
  });

  it('holds the daily limit against concurrent requests', async () => {
    const a = await account();
    const all = await Promise.all(Array.from({ length: MAX_EMAIL_CHANGES_PER_DAY + 3 }, () => request(a)));
    expect(all.filter((r) => r.statusCode === 200)).toHaveLength(MAX_EMAIL_CHANGES_PER_DAY);
  });

  it('is limited to 5 requests per hour per IP', async () => {
    const limited = await buildApp({ logger: false });
    const a = await account();
    const send = (): Promise<LightMyRequestResponse> =>
      limited.inject({
        method: 'POST',
        url: '/me/email',
        headers: a.auth,
        payload: { newEmail: NEW, currentPassword: 'wrong-password' },
      });
    for (let n = 0; n < 5; n++) expect((await send()).statusCode).toBe(403);
    expect((await send()).statusCode).toBe(429);
    await limited.close();
  });
});

describe('confirming the new address', () => {
  it('shows a button on GET and changes nothing, so a mail scanner cannot confirm it', async () => {
    const a = await account();
    await request(a);
    const res = await app.inject({ method: 'GET', url: `/auth/confirm-email-change?token=${sentToken()}` });

    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('method="POST" action="/auth/confirm-email-change"');
    expect(res.headers['referrer-policy']).toBe('same-origin');
    expect(await userRow(a.id)).toMatchObject({ email: OLD });
  });

  it('moves the account, marks it verified, ends every session and tells the old address', async () => {
    const a = await account({ verified: false });
    const session = await createSession(a.id, meta);
    await sendPasswordReset(OLD);
    const resetToken = vi.mocked(mail.sendPasswordResetEmail).mock.calls[0]?.[2] ?? '';
    await request(a);

    const res = await confirm(sentToken());

    expect(res.statusCode, res.body).toBe(200);
    expect(await userRow(a.id)).toMatchObject({ email: NEW, emailVerified: true });
    expect(await findSessionByToken(session)).toBeNull();
    expect(mail.sendEmailChangedNotice).toHaveBeenCalledWith(OLD, 'Ada', NEW);
    // A reset link waiting in the old mailbox must not open the account any more.
    expect(await resetPassword(resetToken, 'attacker-password')).toBe('invalid');
    const actions = (await db.select().from(auditLogs)).map((r) => r.action);
    expect(actions).toContain('email_changed');
  });

  it('accepts the HTML form and answers with a page', async () => {
    const a = await account();
    await request(a);
    const res = await app.inject({
      method: 'POST',
      url: '/auth/confirm-email-change',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: `token=${sentToken()}`,
    });
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.body).toContain('Email changed');
    expect(await userRow(a.id)).toMatchObject({ email: NEW });
  });

  it('works once', async () => {
    const a = await account();
    await request(a);
    const token = sentToken();
    const [first, second] = await Promise.all([confirm(token), confirm(token)]);
    expect([first.statusCode, second.statusCode].sort()).toEqual([200, 400]);
    expect((await confirm(token)).json()).toMatchObject({ error: 'INVALID_TOKEN' });
  });

  it('refuses an expired link, a missing one and one a newer request replaced', async () => {
    const a = await account();
    await request(a);
    const replaced = sentToken();
    await request(a);
    expect((await confirm(replaced)).statusCode).toBe(400);
    await db.update(emailTokens).set({ expiresAt: new Date(Date.now() - 1000) });
    expect((await confirm(sentToken())).statusCode).toBe(400);
    expect((await confirm('')).statusCode).toBe(400);
    expect(await userRow(a.id)).toMatchObject({ email: OLD });
  });

  it('refuses when someone else registered the address in the meantime', async () => {
    const a = await account();
    await request(a);
    await account({ email: NEW });
    expect((await confirm(sentToken())).statusCode).toBe(400);
    expect(await userRow(a.id)).toMatchObject({ email: OLD });
  });

  it.each([
    [
      'a password change',
      async (a: Account) => {
        const res = await app.inject({
          method: 'PATCH',
          url: '/me',
          headers: a.auth,
          payload: { currentPassword: PASSWORD, newPassword: 'another-password' },
        });
        expect(res.statusCode).toBe(200);
      },
    ],
    [
      'a password reset',
      async () => {
        await sendPasswordReset(OLD);
        const token = vi.mocked(mail.sendPasswordResetEmail).mock.calls.at(-1)?.[2] ?? '';
        expect(await resetPassword(token, 'another-password')).toBe('ok');
      },
    ],
  ])('is cancelled by %s', async (_label, act) => {
    const a = await account();
    await request(a);
    const token = sentToken();
    await act(a);
    expect((await confirm(token)).statusCode).toBe(400);
    expect(await userRow(a.id)).toMatchObject({ email: OLD });
  });
});
