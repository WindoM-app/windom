import { randomBytes, createHash } from 'node:crypto';
import { eq, and, isNull, gt, inArray, ne, sql } from 'drizzle-orm';
import bcrypt from 'bcryptjs';
import { BCRYPT_ROUNDS } from '../types/constants.js';
import { db } from '../db/client.js';
import { users, emailTokens, auditLogs } from '../db/schema.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { revokeAllUserSessions } from './session.service.js';
import { recordAudit } from './audit.service.js';
import type { SessionMeta } from '../types/auth.types.js';
import {
  sendVerificationEmail,
  sendPasswordResetEmail,
  sendGoogleOnlyResetEmail,
  sendEmailChangeConfirmEmail,
  sendEmailAlreadyRegisteredEmail,
  sendEmailChangeRequestedNotice,
  sendEmailChangedNotice,
} from '../lib/email.js';
import { logger } from '../lib/logger.js';

type TokenType = 'verify_email' | 'password_reset' | 'change_email';

/** Change requests one account may make in any 24 hours: each one sends mail to an address the caller typed. */
export const MAX_EMAIL_CHANGES_PER_DAY = 5;

function sha256hex(s: string): string {
  return createHash('sha256').update(s).digest('hex');
}

async function createToken(userId: string, type: TokenType, ttlMs: number, newEmail?: string): Promise<string> {
  // Delete any prior unused token of the same type for this user
  await cancelPendingTokens(userId, type);

  const token = randomBytes(32).toString('hex');
  const tokenLookup = sha256hex(token);
  const tokenHash = await bcrypt.hash(token, BCRYPT_ROUNDS);

  await db.insert(emailTokens).values({
    userId,
    token: tokenHash, // store bcrypt hash, not plaintext
    tokenHash,
    tokenLookup,
    type,
    newEmail: newEmail ?? null,
    expiresAt: new Date(Date.now() + ttlMs),
  });
  return token;
}

/** Marks a live token used and returns its row. The conditional update lets only one of two racing clicks through. */
async function consumeToken(token: string, type: TokenType): Promise<typeof emailTokens.$inferSelect | null> {
  const lookup = sha256hex(token);
  const [row] = await db
    .select()
    .from(emailTokens)
    .where(
      and(
        eq(emailTokens.tokenLookup, lookup),
        eq(emailTokens.type, type),
        isNull(emailTokens.usedAt),
        gt(emailTokens.expiresAt, new Date()),
      ),
    )
    .limit(1);
  if (!row) return null;
  // Verify via bcrypt (row.tokenHash is set for new rows; old rows with null fail here)
  if (!row.tokenHash || !(await bcrypt.compare(token, row.tokenHash))) return null;
  const used = await db
    .update(emailTokens)
    .set({ usedAt: new Date() })
    .where(and(eq(emailTokens.id, row.id), isNull(emailTokens.usedAt)))
    .returning({ id: emailTokens.id });
  return used.length > 0 ? row : null;
}

/** Deletes the account's unused links of these kinds. */
export async function cancelPendingTokens(userId: string, ...types: TokenType[]): Promise<void> {
  await db
    .delete(emailTokens)
    .where(and(eq(emailTokens.userId, userId), inArray(emailTokens.type, types), isNull(emailTokens.usedAt)));
}

// ── Email verification ─────────────────────────────────────────────────────

export async function sendVerification(userId: string): Promise<'ok' | 'already_verified' | 'no_email'> {
  const [user] = await db
    .select({ email: users.email, name: users.name, emailVerified: users.emailVerified })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!user?.email) return 'no_email';
  if (user.emailVerified) return 'already_verified';

  const token = await createToken(userId, 'verify_email', 24 * 60 * 60 * 1000);
  await sendVerificationEmail(user.email, user.name, token);
  return 'ok';
}

export async function verifyEmail(token: string, meta?: SessionMeta): Promise<'ok' | 'invalid'> {
  const userId = (await consumeToken(token, 'verify_email'))?.userId;
  if (!userId) return 'invalid';
  await db.update(users).set({ emailVerified: true }).where(eq(users.id, userId));
  await recordAudit('email_verified', { userId, meta });
  return 'ok';
}

// ── Password reset ─────────────────────────────────────────────────────────

export async function sendPasswordReset(email: string, meta?: SessionMeta): Promise<void> {
  const [user] = await db
    .select({ id: users.id, name: users.name, passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  if (!user) return; // silent - no user enumeration
  await recordAudit('password_reset_requested', { userId: user.id, meta });

  if (!user.passwordHash) {
    await sendGoogleOnlyResetEmail(email, user.name);
    return;
  }

  const token = await createToken(user.id, 'password_reset', 60 * 60 * 1000);
  await sendPasswordResetEmail(email, user.name, token);
}

export async function resetPassword(token: string, newPassword: string, meta?: SessionMeta): Promise<'ok' | 'invalid'> {
  const userId = (await consumeToken(token, 'password_reset'))?.userId;
  if (!userId) return 'invalid';

  const passwordHash = await hashPassword(newPassword);
  await db.update(users).set({ passwordHash }).where(eq(users.id, userId));
  // Someone who asked to move the account before the reset must not still be able to.
  await cancelPendingTokens(userId, 'change_email');
  await revokeAllUserSessions(userId);
  await recordAudit('password_reset', { userId, meta });
  return 'ok';
}

// ── Email change ───────────────────────────────────────────────────────────

/** The account that signs in with this address, whatever its case, other than `userId`. */
async function isAddressTaken(email: string, userId: string): Promise<boolean> {
  const [other] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(sql`lower(${users.email}) = lower(${email})`, ne(users.id, userId)))
    .limit(1);
  return other !== undefined;
}

/** Counts this request against the daily limit; false when it is already used up. */
async function reserveEmailChange(userId: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`email-change:${userId}`}, 0))`);
    const [today] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.userId, userId),
          eq(auditLogs.action, 'email_change_requested'),
          gt(auditLogs.createdAt, new Date(Date.now() - 24 * 60 * 60 * 1000)),
        ),
      );
    if ((today?.n ?? 0) >= MAX_EMAIL_CHANGES_PER_DAY) return false;
    await tx.insert(auditLogs).values({ userId, action: 'email_change_requested' });
    return true;
  });
}

/** A notice is a courtesy: failing to send it must not fail the action it reports. */
async function notify(send: Promise<void>, userId: string): Promise<void> {
  await send.catch((err: unknown) => {
    logger.error({ err, userId }, 'email change: notice to the old address failed');
  });
}

export type EmailChangeRequest = 'ok' | 'no_password' | 'wrong_password' | 'same_email' | 'limit';

/**
 * Starts a change of the sign-in address. Nothing changes until the link mailed to the new address is confirmed.
 *
 * A taken address answers `ok` like a free one, after the same work: a link is made either way, and only the mail
 * differs (the owner of a taken address gets no link). The old address is told either way.
 */
export async function requestEmailChange(
  userId: string,
  newEmail: string,
  currentPassword: string,
): Promise<EmailChangeRequest> {
  const [user] = await db
    .select({ email: users.email, name: users.name, passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  // Without a password there is nothing to prove it is still the owner asking.
  if (!user?.passwordHash || !user.email) return 'no_password';
  if (!(await verifyPassword(currentPassword, user.passwordHash))) return 'wrong_password';
  if (user.email.toLowerCase() === newEmail.toLowerCase()) return 'same_email';
  if (!(await reserveEmailChange(userId))) return 'limit';

  const taken = await isAddressTaken(newEmail, userId);
  const token = await createToken(userId, 'change_email', 60 * 60 * 1000, newEmail);
  await Promise.all([
    taken ? sendEmailAlreadyRegisteredEmail(newEmail) : sendEmailChangeConfirmEmail(newEmail, token),
    notify(sendEmailChangeRequestedNotice(user.email, user.name, newEmail), userId),
  ]);
  return 'ok';
}

/**
 * Moves the account to the address whose owner clicked. Every session ends, and links waiting in the old mailbox
 * (reset, verification) stop working.
 */
export async function confirmEmailChange(token: string, meta?: SessionMeta): Promise<'ok' | 'invalid'> {
  const row = await consumeToken(token, 'change_email');
  if (!row?.newEmail) return 'invalid';
  const { userId, newEmail } = row;
  const [user] = await db
    .select({ email: users.email, name: users.name })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user || (await isAddressTaken(newEmail, userId))) return 'invalid';
  try {
    await db.update(users).set({ email: newEmail, emailVerified: true }).where(eq(users.id, userId));
  } catch (err) {
    // Registered between the check and the write: the unique index decides.
    if ((err as { cause?: { code?: string } }).cause?.code === '23505') return 'invalid';
    throw err;
  }
  await cancelPendingTokens(userId, 'password_reset', 'verify_email', 'change_email');
  await revokeAllUserSessions(userId);
  await recordAudit('email_changed', { userId, meta });
  if (user.email) await notify(sendEmailChangedNotice(user.email, user.name, newEmail), userId);
  return 'ok';
}
