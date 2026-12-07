import { createHmac } from 'node:crypto';
import { isIPv6 } from 'node:net';
import { config } from '../config.js';

/** An IPv4 address as it is; an IPv6 address as its /64, which one household or one attacker holds whole. */
function networkOf(ip: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return mapped[1];
  if (!isIPv6(ip)) return ip;
  const [head = '', tail] = ip.toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const zeros = tail === undefined ? [] : Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0');
  return [...left, ...zeros, ...right]
    .slice(0, 4)
    .map((group) => Number.parseInt(group, 16).toString(16))
    .join(':');
}

/** HMAC-SHA-256 under a key derived for this use only, so it cannot be matched against session digests. */
export function networkDigest(ip: string): string {
  const key = createHmac('sha256', config.REFRESH_TOKEN_SECRET).update('windom:like-network:v1').digest();
  return createHmac('sha256', key).update(networkOf(ip)).digest('hex');
}
