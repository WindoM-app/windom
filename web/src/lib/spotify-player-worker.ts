/** The background worker's side of the player: tokens and the resume point. */
import { localStore } from './chrome-storage';
import { deviceTokenSource, loadDeviceConnection } from './spotify-device';
import {
  SPOTIFY_OFFSCREEN_PATH,
  SPOTIFY_PLAYER_MESSAGE,
  SPOTIFY_RESUME_KEY,
  parseResume,
} from './spotify-player-protocol';

/** Only the player document may ask: not content scripts, not other extension pages. */
function isPlayerDocument(sender: chrome.runtime.MessageSender): boolean {
  return sender.id === chrome.runtime.id && sender.url === chrome.runtime.getURL(SPOTIFY_OFFSCREEN_PATH);
}

async function answerToken(): Promise<{ token: string | null }> {
  if (!(await loadDeviceConnection())?.player) return { token: null };
  const result = await deviceTokenSource.getAccessToken();
  return { token: result.ok ? result.data : null };
}

async function keepResume(value: unknown): Promise<void> {
  const resume = parseResume(value);
  // A late report must not outlive a disconnect.
  if (resume && (await loadDeviceConnection())) await localStore.set(SPOTIFY_RESUME_KEY, resume);
}

export function onPlayerDocumentMessage(
  payload: unknown,
  sender: chrome.runtime.MessageSender,
  sendResponse: (answer: unknown) => void,
): true | undefined {
  if (!isPlayerDocument(sender)) return;
  const message = payload as { type?: unknown; resume?: unknown } | null;
  if (message?.type === SPOTIFY_PLAYER_MESSAGE.token) {
    answerToken()
      .catch(() => ({ token: null }))
      .then(sendResponse);
    return true;
  }
  if (message?.type === SPOTIFY_PLAYER_MESSAGE.resume) void keepResume(message.resume);
}
