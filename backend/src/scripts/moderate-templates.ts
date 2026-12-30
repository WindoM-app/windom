/**
 * Admin moderation of community templates (no UI by design).
 *
 *   npm run templates:moderate -- hide|remove|restore <template-id> [collection]   (local, DATABASE_URL in .env)
 *   fly ssh console -a windom-api -C "node dist/scripts/moderate-templates.js hide <id>"   (production)
 *
 * hide     status -> hidden (what 5 reports do); the author sees it in GET /me/templates, nobody else does
 * remove   status -> removed (taken down; the author cannot edit it, can still delete it)
 * restore  status -> visible and the report counter back to 0
 */
import { pool } from '../db/client.js';
import { moderateCollection } from '../services/collections.service.js';
import { moderateTemplate, type ModerationAction } from '../services/templates.service.js';

const ACTIONS: readonly ModerationAction[] = ['hide', 'remove', 'restore'];

export async function run(argv: string[]): Promise<number> {
  const [action, id, kind] = argv;
  if (!ACTIONS.includes(action as ModerationAction) || !id || (kind !== undefined && kind !== 'collection')) {
    process.stderr.write('Usage: moderate-templates hide|remove|restore <id> [collection]\n');
    return 2;
  }
  // The same three actions apply to a collection when the third word says so.
  const noun = kind === 'collection' ? 'Collection' : 'Template';
  const status =
    kind === 'collection'
      ? await moderateCollection(id, action as ModerationAction)
      : await moderateTemplate(id, action as ModerationAction);
  if (status === null) {
    process.stderr.write(`No ${noun.toLowerCase()} with id ${id}\n`);
    return 1;
  }
  process.stdout.write(`${noun} ${id} is now ${status}\n`);
  return 0;
}

// Only when run as a script, so a test can import `run` without touching argv or the pool.
if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const code = await run(process.argv.slice(2)).finally(() => pool.end());
  process.exit(code);
}
