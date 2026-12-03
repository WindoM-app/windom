import { z } from 'zod';
import type { FastifyReply, FastifyRequest } from 'fastify';
import * as oauthService from '../services/oauth.service.js';

/** The body of every OAuth code exchange: sign-in and account linking alike. */
export const exchangeSchema = z.object({
  code: z.string(),
  state: z.string(),
  redirectUri: z.url(),
  codeVerifier: z.string().optional(),
});

type ExchangeBody = z.infer<typeof exchangeSchema>;

/**
 * The checks every "link an account" exchange passes before its code is
 * traded for tokens: a well-formed body, a redirect URI this server allows
 * (`redirectAllowed`), and a state that this provider issued for linking to
 * the same account that is finishing it - only that account may finish it.
 * On any failure it replies 400 and returns null.
 */
export async function acceptLinkExchange(
  req: FastifyRequest,
  reply: FastifyReply,
  provider: 'google' | 'spotify',
  redirectAllowed: (body: ExchangeBody) => boolean,
): Promise<{ body: ExchangeBody; clientId?: string } | null> {
  const parsed = exchangeSchema.safeParse(req.body);
  if (!parsed.success) {
    void reply.status(400).send({ error: 'Bad Request', message: parsed.error.issues[0]?.message });
    return null;
  }
  if (!redirectAllowed(parsed.data)) {
    void reply.status(400).send({ error: 'Redirect URI not allowed' });
    return null;
  }
  const stateResult = await oauthService.verifyAndConsumeOAuthState(parsed.data.state, provider, 'link');
  if (!stateResult.ok || stateResult.data.userId !== req.user.sub) {
    void reply.status(400).send({ error: 'Invalid or expired state' });
    return null;
  }
  return { body: parsed.data, clientId: stateResult.data.clientId ?? undefined };
}
