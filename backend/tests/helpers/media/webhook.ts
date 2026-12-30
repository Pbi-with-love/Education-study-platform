import { createHash } from 'node:crypto';
import { AccessToken } from 'livekit-server-sdk';
import { url } from '../boot.ts';

export const webhookUrl = url + '/api/media/webhook';

// Signs like the SFU does: a short token whose claim is the hash of the exact body.
export async function signature(body: string, secret = 'secret') {
  const token = new AccessToken('devkey', secret, { ttl: 60 });
  token.sha256 = createHash('sha256').update(body).digest('base64');
  return token.toJwt();
}

export async function deliver(event: object, { sent, secret, auth }: { sent?: string; secret?: string; auth?: string } = {}) {
  const body = JSON.stringify(event);
  return fetch(webhookUrl, {
    method: 'POST', body: sent ?? body,
    headers: { 'Content-Type': 'application/webhook+json', Authorization: auth ?? await signature(body, secret) },
  });
}
