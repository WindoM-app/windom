/** An account younger than this gets the tighter community limits (#709). */
export const NEW_ACCOUNT_HOURS = 24;

export function isNewAccount(createdAt: Date, now = Date.now()): boolean {
  return now - createdAt.getTime() < NEW_ACCOUNT_HOURS * 3_600_000;
}
