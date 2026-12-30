/** Plain-text sanitising shared by everything users type that strangers read (templates, bios, collections). */

// Zero-width, word-joiner, BOM and bidi embedding/override/isolate characters. Built from a string so the escapes stay visible.
// eslint-disable-next-line no-misleading-character-class
const INVISIBLE = new RegExp('[\\u200B\\u200C\\u200D\\u2060\\uFEFF\\u202A-\\u202E\\u2066-\\u2069]', 'g');

/** Drops everything from a `<` to the next `>` (or the end) and every stray `>`: no angle bracket survives. */
function stripTags(input: string): string {
  let out = '';
  let inTag = false;
  for (const ch of input) {
    if (ch === '<') inTag = true;
    else if (ch === '>') inTag = false;
    else if (!inTag) out += ch;
  }
  return out;
}

/**
 * Plain text only. Removes HTML tags and any stray angle bracket, control characters (newline and tab
 * survive only when `multiline`), zero-width and bidi-override characters (an LRM or RLM is kept: Hebrew needs them),
 * then trims.
 */
export function sanitiseText(input: string, multiline: boolean): string {
  let s = stripTags(input.normalize('NFC'));
  // eslint-disable-next-line no-control-regex
  s = s.replace(multiline ? /[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/g : /[\u0000-\u001F\u007F-\u009F]/g, ' ');
  s = s.replace(INVISIBLE, '');
  s = multiline ? s.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n') : s.replace(/\s+/g, ' ');
  return s.trim();
}
