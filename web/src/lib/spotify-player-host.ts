/**
 * Runs in the hidden (offscreen) document: relays between the framed player page
 * and the extension. Only `chrome.runtime` is available there, so tokens come
 * from the background worker, which also keeps the resume point.
 */
import {
  SPOTIFY_PLAYER_MESSAGE,
  parseResume,
  type SpotifyPlayerError,
  type SpotifyPlayerStatus,
} from './spotify-player-protocol';

const FATAL: readonly string[] = ['initialization', 'authentication', 'account'] satisfies SpotifyPlayerError[];

export function hostSpotifyPlayer(frame: HTMLIFrameElement, playerOrigin: string): void {
  let status: SpotifyPlayerStatus = { deviceId: null, error: null };
  const post = (message: unknown) => frame.contentWindow?.postMessage(message, playerOrigin);

  async function sendToken() {
    const answer = (await chrome.runtime.sendMessage({ type: SPOTIFY_PLAYER_MESSAGE.token }).catch(() => null)) as {
      token?: string;
    } | null;
    if (answer?.token) post({ type: 'token', token: answer.token });
    else status = { deviceId: null, error: 'authentication' };
  }

  window.addEventListener('message', (event) => {
    if (event.origin !== playerOrigin || event.source !== frame.contentWindow) return;
    const message = (event.data ?? {}) as Record<string, unknown>;
    switch (message.type) {
      case 'hello':
        post({ type: 'init' });
        break;
      case 'token-request':
        void sendToken();
        break;
      case 'ready':
        if (typeof message.deviceId === 'string') status = { deviceId: message.deviceId, error: null };
        break;
      case 'not-ready':
        status = { ...status, deviceId: null };
        break;
      case 'error':
        if (typeof message.kind === 'string' && FATAL.includes(message.kind)) {
          status = { deviceId: null, error: message.kind as SpotifyPlayerError };
        }
        break;
      case 'state': {
        const resume = parseResume(message);
        if (resume) void chrome.runtime.sendMessage({ type: SPOTIFY_PLAYER_MESSAGE.resume, resume }).catch(() => {});
        break;
      }
    }
  });

  chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id) return;
    if ((message as { type?: unknown } | null)?.type === SPOTIFY_PLAYER_MESSAGE.status) sendResponse(status);
  });
}
