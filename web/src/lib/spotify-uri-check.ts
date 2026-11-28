/** A `spotify:…` URI of any kind, as the Web API and the player report them. */
export function isValidSpotifyUri(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 200 && /^spotify:[a-z-]+(:[A-Za-z0-9._%+-]+)+$/.test(value);
}
