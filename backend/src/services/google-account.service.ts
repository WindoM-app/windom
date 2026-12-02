import { and, eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { oauthAccounts } from '../db/schema.js';
import { config } from '../config.js';
import { getValidAccessToken } from './token-refresh.service.js';
import { googleRefreshStrategy } from './token-refresh.strategies.js';

type OAuthAccountRow = typeof oauthAccounts.$inferSelect;

/** The user's linked Google account (calendar and Gmail share it), if there is one. */
export async function googleAccount(userId: string): Promise<OAuthAccountRow | undefined> {
  const [account] = await db
    .select()
    .from(oauthAccounts)
    .where(and(eq(oauthAccounts.userId, userId), eq(oauthAccounts.provider, 'google')))
    .limit(1);
  return account;
}

/** A Google access token for `account`, refreshed first if it is about to expire. */
export function googleAccessToken(account: OAuthAccountRow): ReturnType<typeof getValidAccessToken> {
  return getValidAccessToken(
    account,
    googleRefreshStrategy({ clientId: config.GOOGLE_CLIENT_ID ?? '', clientSecret: config.GOOGLE_CLIENT_SECRET ?? '' }),
  );
}
