# Community templates API

The public template gallery behind windom.app (issue #674, phase 1 of the windom.app area; the site and the
extension follow in later PRs). Backend code: `backend/src/routes/templates.ts`,
`controllers/templates.controller.ts`, `services/templates.service.ts`. Interactive docs: `/docs` in development.

Everything is JSON. Browsing needs no account. Publishing, liking and reporting need a signed-in account whose
email is **verified** (checked against the database, not the token claim): otherwise `403` with
`code: "EMAIL_NOT_VERIFIED"`. Errors look like `{ statusCode, error, message, code? }`.

## Public (no auth, `Cache-Control: public, max-age=60`)

| Request | Notes |
|---|---|
| `GET /templates?q=&tag=&author=&sort=new\|top\|trending&cursor=&limit=` | Visible templates only. `q` matches name, description and tags by word prefix (`dar lay` finds "Dark layout"). `sort=top` is most liked, `sort=trending` is most liked in the last 7 days (counted from the like's own date; ties and templates without recent likes by newest). `author=<handle>` lists one creator's templates, and only when their profile is public (otherwise an empty page, the same as an unknown handle). `limit` 1-50, default 20. Keyset pagination: pass the previous `nextCursor` back; it is only valid for the same `sort`. 60 requests/min/IP. |
| `GET /templates/:id` | Summary plus `pinned` and `off` (the widgets it turns on or off). 404 for unknown, hidden or removed. 120/min/IP. |
| `GET /templates/:id/data` | The `SavedTemplate` the extension applies: `{ v, id, name, items, pinned, off, settings }`, `id` being the gallery id. 120/min/IP. |
| `GET /creators/:handle?cursor=&limit=` | A creator profile, only when the user opted in: `{ handle, name, bio, joined: "YYYY-MM", totals: { templates, likes, collections }, templates: { items, nextCursor } }`. `404` for an unknown handle **and** for a private profile (the same body). The handle is matched case-insensitively after NFKC folding. 60/min/IP. |
| `GET /tags` | `{ tags: [{ tag, count }] }`, the 30 most used tags of visible templates. Cached in memory for 5 minutes (`max-age=300`). 60/min/IP. |
| `GET /collections?sort=new\|top&cursor=&limit=` | Public, visible collections that hold at least one template. `top` is the largest. Keyset pagination like `/templates`. 60/min/IP. |
| `GET /collections/:id` | A public collection with its visible templates in the order they were added (`items`, at most 50). `404` for unknown, private, hidden or removed. 120/min/IP. |

A summary is `{ id, name, description, tags, v, minApp, likes, author: { name }, preview: [{ i, x, y, w, h }], createdAt, updatedAt }`.
`preview` is the tiles' places only, enough to draw a thumbnail. The author is a display name; an account whose name is
empty or contains `@` shows as `Anonymous`. **No email address is ever returned.**

## Signed in (Bearer access token, verified email)

| Request | Notes |
|---|---|
| `POST /templates` | Publish. Visible at once. `201 { id }`. |
| `PUT /templates/:id` | Replace, author only (`403` otherwise). `409 TEMPLATE_LOCKED` once moderation hid it. |
| `DELETE /templates/:id` | Author only, any status. |
| `PUT /templates/:id/like`, `DELETE /templates/:id/like` | Idempotent. `{ liked, likes }`. A like needs the template visible; withdrawing one does not. |
| `POST /templates/:id/report` | Body `{ reason?: "spam"\|"offensive"\|"broken"\|"other" }`. One report per user (`201`, repeat `200 { alreadyReported: true }`). The **5th report from distinct users hides** the template. |
| `GET /me/templates` | Your templates, newest first, each with `status` (`visible`, `hidden`, `removed`). |
| `GET /me/likes` | Visible templates you liked. |
| `PATCH /me` | Besides `name` and the password: `{ handle?, bio?, profilePublic? }`, see below. |
| `GET /me/collections`, `GET /me/collections/:id` | Your collections (public and private) with `status`; the detail includes the templates. |
| `POST /collections` | `{ name, description?, visibility?: "public"\|"private" }`, verified email, `201 { id }`. 20 per account (`409 COLLECTION_LIMIT`), 20/hour per IP. |
| `PATCH /collections/:id`, `DELETE /collections/:id` | Owner only (`403` otherwise). A hidden or removed collection cannot be edited (`409 COLLECTION_LOCKED`) but can be deleted. |
| `PUT /collections/:id/items/:templateId`, `DELETE ...` | Add or remove a template; both idempotent, `{ inCollection, itemsCount }`. Adding needs a visible template and room: `409 COLLECTION_FULL` at 50. Removing always works for the owner. |
| `POST /collections/:id/report` | Same body and rules as a template report, on a public visible collection. The **5th report from distinct users hides** it. |

All lists page with `cursor` and `limit` like the public one.

### Handles, bio, public profile

`PATCH /me` accepts `handle`, `bio` and `profilePublic` (together with `name` if wished). A new account has no handle, an empty bio and a private profile; `GET /me` returns all three.

- `handle`: 3-24 characters, `a-z 0-9 -`, starting and ending with a letter or digit, no `--`. The input is **NFKC-normalised and lowercased** first (full-width `ａｄａ` becomes `ada`); whatever is still outside ASCII after that (Cyrillic or Greek lookalikes, bidi marks) is `400 INVALID_HANDLE`. Reserved words (`admin`, `api`, `windom`, `support`, route names, ...), also with hyphens inserted or digits for letters (`adm1n`), are `400 RESERVED_HANDLE`. Unique: `409 HANDLE_TAKEN` (a unique index decides a race, so exactly one of two simultaneous claims wins). The first claim is free; a **change** is allowed once per 30 days (`429 HANDLE_COOLDOWN` with `Retry-After`; the clock is an audit row `handle_changed`, hidden from the activity list).
- `bio`: plain text up to 160 characters (tags, control, zero-width and bidi-override characters stripped, then measured).
- `profilePublic`: needs a handle (`400 HANDLE_REQUIRED`). Claiming a handle or going public needs a verified email (`403 EMAIL_NOT_VERIFIED`); a bio does not.
- A collection shows its owner's handle only while that owner's profile is public.

Report design: collections have their own `collection_reports` table (same shape and threshold as `template_reports`) rather than a `report_kind` column on the template table, so each table's primary key and foreign keys stay simple. Reporting a profile is not part of this change.

### Publish body

```json
{
  "name": "Calm focus",
  "description": "Clock and todo, nothing else",
  "tags": ["minimal", "focus"],
  "minApp": "1.13.0",
  "template": { "v": 2, "items": [{ "i": "clock", "x": 0, "y": 0, "w": 8, "h": 6 }], "off": ["gmail"], "settings": {} }
}
```

Validation (`400 INVALID_TEMPLATE` unless noted):

- `name` 1-40 characters, `description` up to 200, plain text: HTML tags and angle brackets are removed, control,
  zero-width and bidi-override characters are stripped, then the length is checked.
- `tags`: up to 5, lowercase slugs 2-24 characters (`dark-mode`), de-duplicated.
- `template.v` is required. A version newer than 2 is `400 TEMPLATE_VERSION_NEWER`.
- Reuses the settings validators (`savedTemplateSchema`, `gridItemSchema`): widget id from the known list, **unknown ids
  are dropped**, a template left with none is refused, at most 40 tiles, every tile inside the 64x36 grid, appearance
  keys checked. `settings` keeps only the allowed layout keys (clock look, weather/links/focus/quotes visibility, greeting);
  anything else, such as a token or API key, is stripped and never stored.
- The stored envelope may be at most 8192 bytes: `413 TEMPLATE_TOO_LARGE`.

### Limits

- Publish: 5 per account per rolling 24 hours (`429 PUBLISH_LIMIT`), 20 published at once (`409 TEMPLATE_LIMIT`), 20/day per IP.
- Likes 60/min, reports 10/hour, edits and deletes 30/hour (per IP; the global limiter is 100/min).

## Moderation

No UI. `npm run templates:moderate -- hide|remove|restore <id>` locally, or in production:

```
fly ssh console -a windom-api -C "node dist/scripts/moderate-templates.js hide <id>"
```

`hide`, `remove` and `restore` take a collection as the third word: `npm run templates:moderate -- hide <id> collection`.

`hide` and `remove` take a template out of every public list (the author still sees it in `/me/templates`); `restore`
makes it visible and zeroes its report counter (earlier reporters cannot report it again).

The 5th report logs `event.name=templates.auto_hidden` (warn) and every new report logs `templates.reported` and counts
`windom.templates.reports{templates.hidden}`, in `backend/src/telemetry/events.ts`. Wiring an alert on it to the OCI
receiver is not part of this change.

## Data rights

`GET /me/export` includes `communityTemplates`, `templateLikes` and `templateReports`, and (migration 0012) the profile's `handle`, `bio` and `profilePublic`, plus `collections`, `collectionItems` and `collectionReports`. Deleting the account deletes its
templates (and their likes and reports), its collections (with their items and reports), the handle (free for anyone again) and its own likes and reports (foreign keys cascade), after taking its likes off the
counters of other people's templates; a template that disappears leaves other people's collections. The migrations `0010_community_templates.sql` and `0012_creator_profiles_collections.sql` are purely additive
(three new tables, their indexes and keys), safe for the Fly `release_command` and for a rolling deploy: the previous
release ignores the new tables.

## Owner-side steps (not done by the PR)

1. DNS: `CNAME api.windom.app -> windom-api.fly.dev` (or the A/AAAA records `fly certs add` prints).
2. `fly certs add api.windom.app -a windom-api`, then `fly certs show api.windom.app` until it is issued.
3. CORS: add the site to the allowlist, comma separated, keeping what is there:
   `fly secrets set CORS_ALLOWED_ORIGINS="<existing>,https://windom.app" -a windom-api`. (`PATCH` is already allowed
   by this change. The refresh cookie is `path=/auth`; with the API on `api.windom.app` it is same-site to `windom.app`.)
4. `APP_URL` stays as it is. The extension keeps using `windom-api.fly.dev`; both names serve the same app.
5. Merge, release (the release command runs the migration), then smoke test:
   `curl https://api.windom.app/templates` returns `{"items":[],"nextCursor":null}`.
