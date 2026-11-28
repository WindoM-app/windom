/**
 * Builds src/data/spotify-catalog.json (the music library) from a list of
 * playlists that Spotify has confirmed:
 *
 *   node scripts/spotify-catalog.mjs live.tsv        # "<id>\t<name>" per line
 *
 * Names are used here only to sort IDs into kinds. They are not written out:
 * the extension asks Spotify for names and covers when it shows them.
 */
import { readFileSync, writeFileSync } from 'node:fs';

/** In menu order. A playlist joins the first two kinds its name matches, else the last. */
const KINDS = [
  [
    'top',
    'Top hits',
    /top (50|tracks|hits)|hot hits|today'?s top|new music|viral|charts?\b|billions club|mega hit|just hits|novidades|novedades|headliners|éxitos/i,
  ],
  ['focus', 'Focus & study', /focus|study|concentrat|brain|reading|\bwork(day)?\b|deep work|coding|binaural/i],
  [
    'sleep',
    'Sleep & calm',
    /sleep|calm|ambient|nature|relax|peace|lullab|meditat|stress|soothing|\brain|noise|berceuses/i,
  ],
  [
    'chill',
    'Chill',
    /chill|lofi|lo-fi|mellow|coffee|cozy|dreamy|acoustic|unwind|lounge|soft|warm|evening|slow living|easy/i,
  ],
  [
    'workout',
    'Workout',
    /work ?out|cardio|gym|running|power|beast|motivat|pilates|yoga|pumped|zumba|confidence boost|W ?O ?R ?K +O ?U ?T/i,
  ],
  [
    'happy',
    'Happy & party',
    /happy|party|feel[- ]?good|good vibes|mood booster|dance|friday|twerk|turnt|summer|sunny|feelin'? good|good day|sextou|churrasco|esquenta/i,
  ],
  ['hiphop', 'Hip-hop', /hip[- ]?hop|\brap|trap|drill/i],
  ['rnb', 'R&B & soul', /r&b|rnb|\bsoul(ful)?\b|funk|gospel|worship|praise/i],
  ['rock', 'Rock & metal', /rock|metal|punk|grunge|guitar|\bemo\b|road trip/i],
  ['indie', 'Indie & alternative', /indie|alternativ|singer[- ]?songwriter/i],
  [
    'electronic',
    'Electronic',
    /electro|house|techno|trance|edm|hardstyle|generation electronica|dubstep|jazztronica|garage/i,
  ],
  ['jazz', 'Jazz & blues', /jazz|blues|swing|bossa/i],
  [
    'classical',
    'Classical',
    /classical|piano|strings|orchestra|opera|baroque|prokofiev|mozart|\bbach\b|handel|gershwin/i,
  ],
  ['country', 'Country & folk', /country|folk|bluegrass|americana|texas/i],
  [
    'latin',
    'Latin & Brazil',
    /latin|reggaeton|latino|latina|urbano|español|brasil|salsa|bachata|caribbean|cumbia|sertanej|fuego/i,
  ],
  ['pop', 'Pop', /\bpop\b|k-pop|teen beats/i],
  ['decades', 'Throwbacks', /(\b|’|')([4-9]0'?s|00'?s|10'?s)|20[01]\d|all out|rewind|classics|gold\b|retro/i],
  [
    'world',
    'World',
    /india|hindi|punjabi|tamil|kannada|malayalam|bollywood|african|arab|خليجي|yalla|k-ost|japan|norske|pakistan|israel|hindustani|indonesia|thai|hallyu|swahili|hong kong|طرب|نعنع|[֐-׿]/i,
  ],
  ['more', 'More', /(?!)/],
];

/** Show tie-ins, tours, talk and seasonal lists: not music to browse by kind. */
const LEAVE_OUT =
  /official playlist|'s taste|track ids|on tour|world tour|concert|podcast|biograph|audiobook|wellness talk|JRE |christmas|holiday|easter|birthday|karaoke|music videos?|cosplay|deep dive:|GLOW Tapes|navidad|dove awards|mixtape|fiction|biograph|changemaker|creatives|black history|lgbtq|bedtime stories|octavia|klune|levithan|health & wellness|channel/i;

const lines = readFileSync(process.argv[2], 'utf8').trim().split('\n');
const seen = new Map(lines.map((line) => line.split('\t')).filter(([id, name]) => id && name));

const categories = KINDS.map(([id, label]) => ({ id, label, playlists: [] }));
const names = new Map(categories.map((c) => [c.id, []]));
let unsorted = 0;
for (const [playlist, name] of [...seen].sort((a, b) => a[1].localeCompare(b[1]))) {
  if (!/^[A-Za-z0-9]{22}$/.test(playlist) || LEAVE_OUT.test(name)) continue;
  const matches = KINDS.flatMap(([, , pattern], i) => (pattern.test(name) ? [i] : [])).slice(0, 2);
  if (!matches.length) {
    unsorted += 1;
    // Everything that works is kept, in the last kind.
    matches.push(KINDS.length - 1);
  }
  for (const i of matches) {
    categories[i].playlists.push(playlist);
    names.get(categories[i].id).push(name);
  }
}

const filled = categories.filter((c) => c.playlists.length);
writeFileSync(
  new URL('../src/data/spotify-catalog.json', import.meta.url),
  `${JSON.stringify({ categories: filled }, null, 1)}\n`,
);
for (const c of filled) console.log(`${c.playlists.length}\t${c.label}: ${names.get(c.id).join(' | ')}`);
console.log(`${seen.size} read, ${unsorted} matched no kind (listed under More)`);
