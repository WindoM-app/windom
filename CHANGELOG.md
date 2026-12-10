# Changelog

All notable changes to WindoM will be documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).
Versions follow [Semantic Versioning](https://semver.org/).

---

## [Unreleased]

## [1.14.3] - 2026-12-10

Signing in works on a device whose clock is wrong, and arranging widgets happens on the page itself. No permission or database changes.

### Added

- Press and hold a widget to start arranging.
- Resize from any side or corner.
- Enter finishes arranging.

### Changed

- **Arranging no longer redraws the page.** Widgets keep their size and content when edit mode opens and closes, and follow a drag as it happens. The toolbar floats over the grid and can be moved to the other edge.
- A new, shorter description in the Chrome Web Store.

### Fixed

- **Signing in failed with "Missing Bearer token"** on a computer whose clock was more than about 15 minutes ahead.

## [1.14.2] - 2026-12-07

When two layouts disagree, you now see both and choose. No permission or database changes. The server accepts a new template field, so deploy the backend before or with the extension.

### Added

- **A window to choose between two layouts.** Signing in to an account that has a different layout, a change from another device meeting unsent changes here, or a second tab saving while you are arranging: a large window shows both side by side, lists what differs, and lets you keep either one, optionally saving the other as a template. Closing it decides nothing; neither layout is overwritten and the question comes back.

### Changed

- **Saved templates from this device and your account are combined** when you sign in or sync, instead of one list replacing the other. If that makes more than six, all are kept and saving a new one waits until you are back under six.

### Fixed

- **Saved templates keep the narrow-window arrangement** as well as the wide one. Templates without one leave yours as it is.
- **Applying a template gives what its preview shows.** A clock colour or style from an earlier template no longer carries over, and Undo puts the previous values back.
- **An editor left open in another tab no longer overwrites newer changes.**

## [1.14.1] - 2026-12-07

Saved layouts and templates come back as you saved them, and templates get their own window. No permission or database changes.

### Changed

- **Templates have their own window.** Settings > Layout > Browse templates opens a large window like the music library's: Built-in, My templates, Community and Publish. Every template is a picture of the page it would make, opens large before you apply it, and applying can still be undone. Saved templates can now be renamed, and publishing shows what will be posted and gives you the link.

### Fixed

- **A saved layout no longer changes after a refresh.** 1.14.0 doubled every widget's place and size when a saved layout or applied template was read back. Layouts saved before that refresh come back as you left them; one saved again while it looked wrong needs Reset layout or a template.
- A change made just before a reload or closing the tab was lost.
- Saving a layout in a narrow window could remove widgets from the wide one; saving in a short window nudged every tile.
- Undo after applying a template left widgets hidden.
- Profiles from the first version were reset to defaults, and their tasks deleted, on upgrade.
- With an account: a change made while the server copy was loading, or just before applying a template, could be overwritten.
- A change that storage refused (write limit, size limit) was dropped silently; it is now retried and the page says so.
- A template name cut through an emoji stopped every later account sync.

## [1.14.0] - 2026-12-07

Quick link icons are back, a synced-layout bug between old and new versions is fixed, and the backend gains creator profiles, collections and email change. Two additive database migrations. One new permission (`favicon`), which adds no new warning.

### Added

- Backend: opt-in public creator profiles with handles, template collections, trending and popular tags.
- Backend: change the account email, with the current password and a confirmation link to the new address (#708).
- Community tab: a link to the community on windom.app, and creator names that link to their page when the creator's
  profile is public. Template responses carry that handle (`author.handle`, null otherwise).

### Security

- Community: daily limits on likes, publishes and collections (tighter for accounts under a day old), at most 5 likes
  on a template from one network, and trending ignores new-account and self likes (#709).

### Fixed

- **A layout edited on 1.12.1 no longer shifts or shrinks widgets** on a synced profile that has the finer grid.
- **Quick link and History icons are back** after 1.13.0 replaced them with letters. They now come from the icons your browser has already saved, so nothing is sent to Google. A site you have not visited yet keeps its letter. Uses the `favicon` permission, which adds no new warning.

## [1.13.0] - 2026-12-07

A community template gallery, true liquid glass on every widget, a redesigned layout editor, and a round of privacy and bug fixes. No new extension permissions. One additive database migration (community templates).

### Added

- **Community templates**: browse, search and apply layouts shared by other WindoM users from Settings > Layout > Community, without an account. Signed in with a verified email you can publish your own layout, like and report templates. Reports from five different people hide a template until it is reviewed.
- **Account area on windom.app**: your sessions, activity, data export and account deletion, and your published and liked templates.
- **Layout editor**: one sliding selector for choices, collapsible Effects, Layer and Size sections, live corner preview while dragging, a real toolbar on each tile, and a bar grouped into Arrange, History and Exit. Undo now also restores hidden widgets.
- **Quick links**: reorder, undo a delete, import and export, a clear error for a bad address, and `localhost:3000` style addresses.
- **Templates**: they carry which widgets they hide, so Minimal and Night Owl really are minimal; Reset clears the template badge; saved templates keep their version when synced.

### Changed

- **Glass and Tint tiles are real liquid glass** for every widget, with a refracted rim, instead of a flat blur. The cursor-following light is gone.
- **Settings are readable** over any wallpaper, Reset moved to a Danger zone with a confirmation, and template Apply and Delete can be undone.
- **The pasted-link Spotify player** shows a loading state, never grows over other widgets, and uses Spotify's own height so no empty area shows.
- **Site icons**: links show a letter instead of a Google icon unless you turn on "Load site icons (sends hostnames to Google)" in Settings > Links. The History sidebar follows the same rule.

### Fixed

- A forged pagination cursor, a control character in a template colour, a duplicate widget and twelve simultaneous publishes could get past the new API's checks; all are refused now.
- Saving two templates in a row lost the first; "Load more" could list a template twice; a malformed pasted link threw an error.
- Resizing the window across the narrow breakpoint while arranging no longer saves coordinates into the wrong layout.
- Applying a template says when it replaced your locks and groups, and Undo brings them back.

## [1.12.1] - 2026-12-03

Undoes three visual changes from 1.12.0.

### Reverted

- The dark glass on Settings, the sidebar, the guide and the layout editor: they are light liquid glass again.
- Panes no longer bend toward the mouse pointer; the glass is lit and moves as it did before 1.12, and the weather pill opens with its liquid motion again.
- The top-bar Spotify player opens on hover again instead of staying open in a wide tile.

## [1.12.0] - 2026-12-03

Your own Spotify music in the library, a now-playing card, sidebar tabs, a Settings → Layout section, liquid glass, and a code-health pass (security fixes, accessibility, far stronger tests). No new extension permissions. Spotify sign-ins ask to read your playlists and saved music, so an existing Spotify connection is asked to reconnect once. No database migrations.

### Security

- **Long input can no longer stall the server**: the telemetry scrubber's email pattern and the device-name User-Agent parser backtracked quadratically, so a 16 KB header blocked the server for about 150 ms. Both are linear now, User-Agent and client-hint headers are read to 512 characters, and scrubbed telemetry text is capped at 16 KB (after scrubbing, so no secret is ever cut in half). The extension's own email check, Gmail sender parsing and rem conversion got the same treatment.
- **Disconnecting Google forgets your inbox at once**: the server cleared cached calendar events on disconnect but kept the Gmail summary for up to 45 seconds.
- **One tab can no longer release another tab's sign-in refresh lock**: the lock now records which attempt took it, and only that attempt releases it.

### Added

- **Your music** in the music library: signed in to Spotify, switch from
  Browse to Your music to see your Liked Songs, your playlists and your saved
  albums in the same layout, and play them - inside WindoM when that is on,
  otherwise on the Spotify device you are using (Premium). Spotify sign-ins
  now also ask to read your playlists and saved music; nothing read is
  stored. An existing sign-in is asked to reconnect once.
- A Spotify player card on the grid. Signed in to Spotify, the corner player
  is WindoM's own card: cover art, track and artist, a progress bar with
  times, and previous / play-pause / next, browse music and play in WindoM.
  It works for music playing on any device, and fits its tile: a row in the
  default size, a large cover on top in a tall tile, the three playback
  buttons in a small one. A pasted link without playback in WindoM keeps
  Spotify's own embedded player.

### Changed

- **Settings → Layout**: one place for what the new tab shows and where: Arrange widgets, a switch for every widget (the same on/off as the grid, with the reason when one is hidden for want of setup), and templates. It replaces General → Widget Visibility and the Templates section. "Center Bar" is now "Main focus", and "Tab Sidebar" is "Open tabs panel", with a line on what it is.
- **Apps tiles name their app** and say On or Off, instead of icons that needed a hover to tell apart.
- **Settings and the sidebar are on dark glass when open**, readable on any wallpaper; inside a sidebar tab the section no longer repeats its own heading.
- Arranging widgets: drop a widget near the middle and it snaps exactly to
  the centre, with a centre line shown while you drag (C does the same from
  the keyboard). Each widget has a small left / centre / right control for
  where its content sits in its space.
- Edit mode shows only what the page shows. A widget that is turned off or
  has nothing to show yet (finance before it is set up, the player before
  music is picked, an unconnected account) is off the grid and waits in Add
  a widget under "Hidden", saying why; adding it switches it on or opens its
  setup, and it returns to where it was. Every widget but the clock can be
  removed.
- The arranging toolbar sits in its own strip under the grid, so it no
  longer covers widgets, and its help is behind an info button. The Add a
  widget list is on dark glass.
- **Empty states say what they are for**: without a location the weather pill reads "Set your city" without hovering, and signed out of Spotify the controls show "Music" beside the library button, with the Spotify logo as the way to connect.
- The glass no longer lights up under the pointer. Instead it gives a little,
  like liquid: a pane near the pointer stretches toward it by a few pixels
  and settles back with a small wobble (not with reduced motion).
- The help button (top right) is the same dark glass button as the settings
  and sidebar buttons, and its guide opens on dark glass.
- The Spotify controls in the top bar take their tile's width: in a wide
  tile the track, cover and progress show all the time instead of on hover.
  The top-bar controls and the card share one connection to Spotify.
- The music library opens and closes with a short slide and fade (a plain
  fade with reduced motion) on the dark glass of WindoM's other panes. Escape,
  the backdrop and × all close it the same way, and focus returns to what
  opened it.
- The sidebar has tabs: History, Tasks, Calendar, Top tracks, Gmail and
  GitHub each get one, and only the chosen section shows instead of one long
  scroll. A section that is pinned to the grid, switched off or not connected
  gets no tab; with one section left there are no tabs at all. Arrow keys,
  Home and End move between tabs, opening the sidebar focuses the current
  one, and each device remembers the last tab picked.

### Fixed

- **Search suggestions keep up with your typing**: a slow answer for what you typed earlier could replace the suggestions for what is in the box now. A late answer is now dropped.
- **A failed weather refresh keeps the last reading**: when a periodic refresh failed (no network, a 503), the widget sat on "loading" until a later one succeeded. It now keeps showing the last reading.
- **Keyboard and screen readers**: every setting's visible label is tied to its control, labels are no longer nested inside labels, the name field and the link menu can take focus, and plain buttons can no longer submit a form by accident.
- **Readable count badges**: the Gmail and GitHub unread counts now reach 4.5:1 contrast (white on a deeper red), and a few dim control labels were raised to the design's lowest text tone.
- Connecting Spotify from Settings now says "Connecting…" while it waits.

## [1.11.0] - 2026-12-02

The dashboard grid: arrange widgets, real templates, sidebar sections on the
grid, and a new quick-links dock. No new permissions. The server accepts the
new `layout.pinned` and `templates` settings; it deploys before the extension.

### Added

- Arrange your widgets: Settings → Templates → Arrange widgets. Drag a widget
  to move it, drop it on another to swap the two, drag its corner to resize.
  With the keyboard, arrows move the focused widget and Shift+arrows resize
  it. Undo, Reset and Done (or Escape). Narrow windows keep their own
  arrangement. The drag-and-drop code (react-grid-layout, MIT) loads only
  while arranging (#591).
- Templates are real layouts now: each built-in template places the widgets
  on the grid as well as choosing which show and how the clock looks, and its
  card shows a picture of that layout. Save your own arrangement as a
  template (up to 8, synced with your settings) and apply or delete it later.
- Sidebar sections on the dashboard: while arranging, **Add a widget** puts
  Tasks, Calendar, Recently visited, Spotify top tracks, Gmail or GitHub on the
  grid as a card of its own; remove it (× or Delete) and it goes back to the
  sidebar. A window too small for a pinned section shows it in the sidebar.
- Quick links: a ⋯ button on each icon (in place of the ×) opens Edit, Move
  left, Move right, Rearrange links and Delete. A deleted link can be put back
  with Undo for a few seconds. **Hold an icon** to rearrange: the dock opens to
  show every row and you drag icons into place (or move the focused icon with
  the arrow keys) until you press Done or Escape, or click elsewhere. The + now
  sits beside the dock.
- A search box widget: type an address to open it, or anything else to search
  with your chosen engine. Off until you add it.

### Changed

- The new tab is laid out on a grid that fills the window: 32 columns, 18 rows
  (16 on short windows), and a 16-column version for narrow windows. Every
  widget, including Spotify's corner player, has its own cells, so nothing is
  drawn over anything else any more (#580). The page looks as it did (#591).
- Settings gain a `layout` section (where each widget sits), synced and
  included in the data export. The server must be deployed before the
  extension that sends it.

### Fixed

- On short windows the focus presets were drawn behind the daily quote (#580).

## [1.10.0] - 2026-12-02

Spotify for everyone, and music inside WindoM with Premium. Adds the
`offscreen` permission (no install warning). The server code is unchanged
apart from the version; no schema changes.

### Added

- A music library: ready-made Spotify playlists by kind of music, behind the
  music note in the Spotify dock. No account needed. It replaces pasting a
  Spotify link. (#577)
- A step-by-step setup for Premium, ending in one "Connect and play" approval.
- Sign in to Spotify on the device, with your own Spotify app and no WindoM
  account: now playing, playback controls and top tracks. (#575)
- Play music inside WindoM (Spotify Premium): turn it on in Settings → Apps →
  Spotify. Music keeps playing after the tab is closed, and playing again after
  a long pause returns to the same place. (#576)

## [1.9.0] - 2026-11-28

A new extension feature. No permission or schema changes; the server code is
unchanged apart from the version.

### Added

- Play a Spotify link without any account: paste a song, album, playlist or
  podcast link in Settings → Apps → Spotify and Spotify's own player appears on
  the new tab. The link stays on the device. Only one WindoM tab plays at a time.
  (#574)

## [1.8.3] - 2026-11-28

Spotify and settings-sync fixes. The server and the extension both change; no
schema migrations. No permission changes. Deploying the server alone restores
"now playing" for installed extensions.

### Fixed

- **Now playing was always empty.** The server removed the track from its own
  reply, so the player showed "Nothing playing" whatever was playing.
- Play and pause no longer need a second click. One command runs at a time, an
  older reply cannot undo it, and the player re-reads until Spotify reports the
  change. The player also checks every 10 seconds, and when a track ends.
- With Spotify closed everywhere, play opens the web player in a background tab
  and starts there; an idle device is woken. If that does not start, an "Open
  Spotify" button brings the tab forward.
- Expired Spotify access now says so and offers **Reconnect**. A replacement
  token sent by Spotify is kept, and linking a second Spotify account uses the
  newest one.
- Podcasts show their title and show. Adverts and local files no longer break
  the player. Premium, rate-limit and device restrictions each have their own
  message, and pausing what is already paused is not an error.
- The player shows the artist and links to the track.
- The player works again in a tab left open for a long time.
- A sign-in that reaches its time limit now says that, instead of signing out
  without a reason.
- **Some settings never synced.** The History and Tasks switches, top tracks,
  market watchlists and the GitHub widget switch were dropped by the server, and
  a download could turn top tracks off again.

### Changed

- Spotify cover art is shown square, still and uncovered, beside the Spotify
  logo, as Spotify's design rules require. The spinning disc and the bars over
  it are gone, and play and pause have their own button.

---

## [1.8.2] - 2026-11-28

A security and bug-fix release for the extension and the server. No schema
migrations. No permission changes.

### Security

- **Sign-in and accounts.** Google sign-in requires a verified address, and
  signing in to an address that was registered but never verified starts that
  account afresh: password, sessions, connections and settings are removed. A
  replaced session token that comes back now ends every session. Connecting
  Google or Spotify can only be finished by the account that started it, and
  the unused `GET /…/callback` routes are removed. Changing the password signs
  out other sessions. Names are escaped in emails. (#562)
- Saved session tokens and keys can no longer be read by the script that runs
  on web pages. (#560)

### Fixed

- **Settings are no longer overwritten** by the server copy when a new tab
  opens, and edits made after the session token expired are uploaded. (#561)
- Reset no longer deletes tasks and events. A task that cannot be saved stays
  in the input, with a message. (#561)
- Editing a link address no longer loses focus on every keystroke, and rapid
  edits stay within Chrome's storage limits. (#561)
- A server or network error while renewing the session no longer signs you
  out. (#561)
- The password reset form works again. (#562)
- **Search overlay on web pages:** suggestions and open-tab search work, and
  the overlay loads only when it is first used. (#560)
- The add-link form in the dock no longer clips and is readable. (#557, #560)

### Changed

- Selects, segmented controls and stock search are named for screen readers.
  (#560)
- Hidden tabs stop polling. The wallpaper loads first. (#560, #561)
- Scrolling panels fade at their edges, and collapsed guide sections can be
  found with the browser's page search. (#561)

---

## [1.8.1] - 2026-11-18

An extension and website release. The server is unchanged apart from its
version number. No schema migrations. The extension asks for three host
permissions fewer.

### Fixed

- **The extension no longer tells websites about your other tabs.** The
  background worker sent the title and address of every open tab to the
  content script on every web page you had open, on every tab change. Nothing
  used it; it is gone, along with the copy it kept in local storage. (#542)
- **A web page could close WindoM tabs.** The duplicate-new-tab check matched
  any address containing `newtab.html`; it now matches only WindoM's own page.
  (#542)
- **Help & Guide panel** takes focus when opened, closes on Escape or a click
  outside, and returns focus to the `?` button. (#543)
- **Search overlay:** Tab reaches the search-engine picker and the clear
  button, Enter and Space choose an engine, Escape closes the picker before
  the overlay, and Arrow Down no longer skips a suggestion. (#543)
- The focus-mode wallpaper zoom respects the reduced-motion setting. (#543)

### Removed

- Host permissions the code never used: Google's favicon service, Yahoo
  Finance `query2` and `api.github.com`. (#542)

### Website

- The Privacy Policy's permission table matches the code again (English and
  Hebrew). (#542)
- The sitemap dates every page from its git history. (#540)
- The home page fetches one hero image at high priority instead of two, and
  its screenshots no longer shift the text below them. (#544)
- Docs: animated sidebar tree and phone drawer, search improvements, copy
  buttons, reading rail, and screenshots on the Clock and Tab Sidebar pages.
  (#505, #516-#532)

---

## [1.8.0] - 2026-11-09

The extension and the server both change. No schema migrations. The extension
asks for one permission fewer.

### Added

- **Keyboard and screen-reader accessibility in the extension.** The settings
  gear, sidebar toggle and add-link control are real buttons; closed panels no
  longer take keyboard focus; dialogs trap focus, close on Escape and return
  focus; inputs have accessible names; motion respects the reduced-motion
  setting. Contrast over photo backgrounds and screen-reader behaviour are not
  yet verified; see `web/ACCESSIBILITY.md`. (#493)
- **Attribution** for Open-Meteo (CC BY 4.0) and a link to CoinGecko in
  settings. (#498)
- **Server hardening.** In production the server refuses to start on
  placeholder secrets; expired and revoked sessions are deleted after 30
  days; stored IP and browser digests are keyed (HMAC-SHA-256, so older
  digests no longer match); disconnecting Google or deleting an account asks
  Google to revoke the grant. (#497)

### Changed

- **The Unsplash key stays on your device.** It moves out of synced settings
  and is no longer sent to the WindoM server; an existing key is migrated.
  The unused weather key setting is gone. (#502)
- **Clicking the quote** shows a different quote from the bundled collection
  instead of re-showing the day's. (#499)
- **Privacy Policy and Terms** rewritten to match what the code does, with a
  new Accessibility Statement. (#494)

### Removed

- **API Quotes.** Its service no longer exists, so the option, its network
  request and the `api.quotable.io` permission are gone. A saved "API Quotes"
  choice becomes the bundled collection. (#499)

### Fixed

- The backend typechecked and linted again after an OpenTelemetry upgrade
  dropped the namespaces it imported from `sdk-node`. (#497)

### Website

- The guide is one page per feature in English and Hebrew, plus keyboard
  shortcuts, About and a Hebrew home page; the docs sidebar groups fold; the
  site's own accessibility was audited and fixed. (#489-#496)

---

## [1.7.0] - 2026-11-04

A server-side release. The extension is unchanged apart from its version number.
No schema migrations.

### Added

- **Monitoring built on OpenTelemetry**, the open standard. The server can send
  its logs, request traces and metrics to any OpenTelemetry-compatible service,
  so security events (a reused sign-in token), error spikes and database
  exhaustion raise an alert. It is off unless configured, and personal data
  (emails, IP addresses, tokens, cookies, query values) is removed before
  anything leaves the server. See `docs/monitoring.md`. (#476)

### Changed

- **Deploys no longer cut requests off.** On shutdown the server now finishes
  the requests already in progress, closes its database connections and only
  then exits, instead of being killed mid-request on every deploy. (#478)

### Removed

- The dormant Sentry integration. It was never switched on and is replaced by
  OpenTelemetry. (#476)

## [1.6.0] - 2026-11-04

A privacy and reliability release. WindoM now asks for your location and your
browsing history only when you choose a feature that needs them, settings stop
overwriting each other between devices, and your account gains a sessions
table, a data export and a security log.

Carries two additive schema migrations (`0008`, `0009`): a device label on
sessions and the new `audit_logs` table. Both are backward-compatible with
1.5.1, so an automatic rollback leaves the database usable.

### Added

- **Active sessions as a table.** Every signed-in device on one row: browser
  and system (for example "Chrome · Windows", never a version), with a mark on
  the device you are using. Sign out one device, or every device but this one.
- **Download your data.** `GET /me/export` returns a JSON copy of everything
  stored about your account, with passwords, tokens and API keys left out.
- **A security log.** Sign-ins, failed sign-ins, password and email changes,
  session sign-outs, connected and disconnected apps, and data exports are
  recorded with the time and device only - never an IP address, an email or a
  token. Entries expire after 180 days and are deleted with the account.

### Changed

- **Location is asked for only when you ask.** A new tab never prompts for
  location and never looks up your position from your IP address. Weather
  shows "Set location" until you type a city or press **Use my current
  location** in Settings → Weather.
- **History access is opt-in.** WindoM no longer requests your browsing
  history on install; the switch in Settings asks for it when you turn it on,
  and gives it back to Chrome when you turn it off.
- **The privacy policy says what deletion covers.** Deleting your account
  removes your data from the database at once; copies in server logs and
  database backups expire within 30 days.
- **Animations respect reduced motion** as short fades instead of no
  transition at all.

### Fixed

- **Settings from one device overwrote another's.** Every new tab on a device
  that had ever changed a setting replaced the copy on your account, because
  the server's timestamp never reached the extension. Settings now sync by a
  revision number the server assigns, so a device with a wrong clock can no
  longer win, and two devices saving at the same moment no longer lose one
  save.
- **A failed save looked like it worked.** Settings that could not be written
  now say so.
- **Disconnecting Calendar left Gmail showing "Connected"** until the next
  sync, although both were already disconnected on the server.
- **The search overlay on web pages** picked up the page's font and colours,
  and lost its rounded glass look. It now looks the same on every site.
- **Panels that failed to load** show an error instead of a blank space, and
  empty lists say they are empty.
- **Accessibility:** every icon button has a name, every form field a label,
  and the focus ring is visible on light wallpapers as well as dark ones.

### Security

- **Request logs no longer contain one-time links.** Password-reset and
  email-verification tokens, and OAuth codes, were written to the server logs
  in full. Every query-string value is now logged as `[redacted]`.
- **Error monitoring** (Sentry) is available for the server: errors, reused
  sign-in tokens and database-pool exhaustion, with request bodies, cookies,
  headers, query strings and emails stripped before anything is sent. It is
  off until a DSN is configured.
- **A failed server deploy rolls back by itself** to the previous release and
  stops the extension from publishing.
- **Dependencies:** the five open advisories (minimatch, glob, esbuild) are
  resolved; `npm audit` reports none in any workspace.

## [1.5.1] - 2026-10-26

A fix release. Signing in with Google succeeded and then immediately undid
itself, which also took Spotify and Calendar with it - one fault, several
symptoms.

### Fixed

- **Signing in logged you straight back out.** The sign-in itself always
  worked; what followed did not. Calendar, Spotify and Gmail each return 401
  when their own provider grant is stale, every one of those was treated as
  an expired session and drove a token refresh, and five of them exhausted
  the refresh endpoint's budget of five per fifteen minutes within seconds.
  The resulting 429 was then read as a dead session and logged the user out,
  so the more integrations someone had connected, the faster it happened. A
  401 from a provider route is now that provider's to report, and being
  throttled is no longer mistaken for being signed out.
- **Connecting an app closed the settings panel.** The app centre is drawn
  above the settings panel but lives outside it, so clicking Connect counted
  as a click away from the panel and dismissed it - along with the component
  that was in the middle of talking to Google or Spotify. Escape now closes
  the app centre first rather than the panel underneath it.
- **Spotify ignored the first press of a button.** Play, pause, next and
  previous all took effect at Spotify and then reported the state from
  before the command for up to fifteen seconds, because the cached answer
  was left in place. Next showed the previous track, pause came back
  playing, and the progress bar kept advancing over it - so the control
  looked ignored rather than slow, and pressing again appeared to fix it.
- **Focus mode had one way out, and the guide named two that did not exist.**
  Clicking anywhere and pressing Escape both leave focus mode now, as the
  guide has always said they would. Neither interrupts the exit animation
  once it has started.
- The Gmail widget stopped polling a service the server no longer offers.
  It had been asking once every forty-five seconds, forever, on the strength
  of a setting saved before the widget was withdrawn.

### Changed

- A release now confirms what the Chrome Web Store did with it. The upload
  step reports success without saying anything, which is how 1.5.0 reached
  the store and sat there as an unsubmitted draft while CI showed green. The
  submission is made explicitly and its answer is read, and a release fails
  if the store rejected the package.
- Dependency majors: `@crxjs/vite-plugin` 3, `@fastify/rate-limit` 11,
  `dotenv` 18, `jsdom` 30, and the GitHub Pages actions. The first of those
  closes a real gap - the plugin was a major behind the bundler it hooks
  into.

---

## [1.5.0] - 2026-10-26

The glass is computed optics now rather than a stack of CSS tricks, the Gmail
widget is removed, and the site is rebuilt. The Gmail removal is a licensing
decision rather than a product one: reading mail required a Google scope that
would have cost $500-4,500 a year, every year, to keep publishable.

### Removed

- **The Gmail widget.** It needed `gmail.readonly`, which Google classes as a
  restricted scope: publishing an extension that requests it requires a
  third-party CASA security assessment, priced per tier and recurring annually,
  because the mail passes through our server rather than staying in the browser.
  The consent screen now asks only for Calendar and sign-in, which verify for
  free. Nothing was deleted - the feature is behind `GMAIL_ENABLED`, off by
  default - so it can return if the reading is ever moved into the extension,
  where the assessment requirement may not apply.
- The close buttons on the settings panel and the right sidebar, and the
  full-page dimming behind them. Both panels are anchored to a corner and
  opened by a visible button, so a scrim and an X were saying something the
  panel's own position already said. Dismissal is now click-outside, Escape, or
  the same button that opened it.
- The scrollbar inside the settings panel. A card clipped by the panel edge
  already reads as "more below".

### Added

- **Real refraction.** The rim of every pane bends the wallpaper behind it
  through Snell's law, across a quartic squircle profile, with the direction
  taken from a rounded-rectangle distance field and incidence capped at 65
  degrees - past that, Fresnel reflectance means a real surface reflects rather
  than transmits. Each distinct pane geometry gets its own displacement field,
  generated once and cached.
- **A light source with mass.** The specular highlight tracks the pointer
  through a stiff spring while the material gathers behind it through a softer
  one. A highlight pinned exactly to the cursor reads as a texture painted on
  the surface; one that lags and settles reads as light moving across an object.
- windom.app is a working new tab rather than a page about one: the visitor's
  own clock and greeting, the four bundled wallpapers crossfading through a day
  as you scroll, and each hour foregrounding the part of the product you would
  reach for then
- The site's content is built from the extension's own screenshots and
  wallpapers instead of a feature grid

### Changed

- **The glass is a light material.** Legibility comes from grounds underneath
  the text rather than from dimming the pane: chrome is glass, content is paper.
  Earlier attempts to rescue the look by tinting and darkening were
  compensating for a backdrop that was already being discarded, which is how it
  spent two rounds looking like a brown slab.
- One motion system across every pane, with durations sized by how much
  material is moving and exits quicker than entries
- 25 distinct radius expressions collapsed to 5 tokens - pills for compact
  chrome, squircles for content
- The extension stops offering Gmail when the server does not provide it,
  rather than showing a Connect button that could never finish
- `/integrations` reports which features the server actually offers
- The privacy policy lists exactly the scopes requested and carries the Limited
  Use statement the Google API Services User Data Policy requires

### Fixed

- **The refraction was erasing the backdrop instead of bending it.** A
  `feDisplacementMap` fed by `feImage` returns nothing when referenced from
  `backdrop-filter`, so the pane went flat and everything behind it vanished.
  This one fault explains every symptom the work started from: the blur looked
  wrong because there was no backdrop left to blur, and nothing curved because
  nothing was being displaced. The rim now displaces its own aligned copy of
  the wallpaper with `filter:`, which does work.
- **The effect was missing from every build.** Blink treats
  `-webkit-backdrop-filter` as a true alias, so the minifier kept the prefixed
  copy and discarded the real declaration.
- 519ms of script on every panel open, from rasterising a full displacement
  field on each frame of the opening animation
- Layout thrashing: `getBoundingClientRect` read per pane per frame and
  interleaved with style writes
- Panels animated open but snapped shut, because `transition` is a single
  property and the material stylesheet was replacing the panel's own
- The right sidebar closed itself on the click that opened it
- The weather widget had no glass at all - it renders a different element while
  loading, and the hook had already registered the first one
- Focus mode on the site replaced the clock instead of drawing over it
- The backend test suite and the Docker Compose files run on a clean checkout,
  where before both needed a hand-made `.env` that is not in the repository

---

## [1.4.1] - 2026-10-20

A hardening and reliability release following a production incident where a
read-only database silently crash-looped the API for months. No new
end-user features beyond a GitHub integration; everything else is about
not breaking again.

### Security

- Refresh tokens moved out of response bodies into HttpOnly cookies, and
  refresh-session rotation made transactional to close a race window
- Email-verification and password-reset tokens are now hashed at rest
  (bcrypt + a SHA-256 lookup index) instead of stored as plaintext
- Hardened extension token and OAuth flows: token-expiry validation with
  an extended refresh lock, OAuth callback state validation, quick-link
  URLs validated against an allowlist before being persisted, and
  `chrome.runtime.onMessage` now checks `sender.id` and the message type
  before acting on it
- Backend request baseline hardened across every response: a
  Permissions-Policy header, a request timeout, SameSite/Secure cookie
  assertions, and request correlation IDs for tracing
- All outbound external API calls now time out instead of hanging
  indefinitely
- CI no longer hardcodes JWT/encryption test secrets: every run now derives
  throwaway values of its own, so no real secret is referenced and
  contributor forks can run the full suite. The flyctl deploy action is
  also pinned to a commit rather than tracking `@master`

### Fixed

- A read-only Postgres database can no longer crash-loop the API:
  migrations are decoupled from server startup and run once per deploy via
  `release_command`; a new `/health/ready` readiness endpoint and a
  database-aware `/health` give monitoring a real signal instead of a
  false "healthy"
- Calendar events response schema corrected so every event carries its
  `date` field, fixing events showing as "No upcoming events" despite
  valid backend data
- Keyboard accessibility: restored keyboard navigation on `GlassSelect`,
  and replaced clickable `<div>`s with accessible `<button>` elements

### Changed

- `npm` removed from the production runtime container image, shrinking
  the attack surface and clearing two unreachable CVEs the image scanner
  was blocking on
- Large dependency upgrade sweep across both workspaces, notably
  `lucide-react` 0.468 → 1.56 and `jose` 5 → 6
- Declared Fly VM memory reconciled with the size of the machine actually
  running in production

### Added

- A shared release gate that every tag-triggered workflow (backend
  deploy, Chrome Web Store publish) must pass before anything ships,
  runnable as a manual dry run before tagging; a scheduled job also
  detects when the deployed backend has drifted too far from `main`
- Trivy container-image scanning and `npm audit` gates added to CI, with
  Dependabot configured to group related dependency upgrades
- Active session management: `GET`/`DELETE /me/sessions` endpoints and an
  Account settings UI to list and revoke sessions
- GitHub integration: PAT-based connection, a settings panel, and a
  sidebar widget showing notifications, review requests, and assigned
  issues
- Terms of Use page, and an updated Privacy Policy reflecting the
  extension's current third-party integrations

---

## [1.4.0] - 2026-04-25

### Added

- Gmail inbox widget showing unread count and recent messages, authorized
  through an expanded Calendar+Gmail OAuth consent
- Finance dashboard with separate scrollable Stocks and Crypto cards
  (Yahoo Finance + CoinGecko), ticker autocomplete search, and per-card
  show/hide toggles
- Apps Hub: Calendar, Spotify, Finance, Gmail, History, and Tasks
  consolidated into icon-only cards that open a shared App Center panel
- Settings templates gallery with 6 curated presets for first-time setup
- First-run onboarding walkthrough, a one-time Spotify connect banner for
  existing users, and a persistent in-app Help & Guide panel; the full
  guide is also published at windom.app/guide with a Hebrew/English
  toggle
- OpenAPI docs served at `/docs` in development (Fastify Swagger)
- Pre-deploy Postgres backup and post-deploy health check in the backend
  deploy workflow

### Changed

- Google Calendar connect/disconnect moved from Account settings into its
  own Apps Hub panel
- Weather widget collapses to icon + temperature, expanding to show city
  and condition on hover
- Settings backend updated to the sectioned schema with deep-merge
  upserts on save; device-local focus-timer state moved out of synced
  storage into `chrome.storage.local`
- Magic timeout values and repeated inline styles consolidated into named
  constants and shared CSS utility classes

### Fixed

- Settings deep-merge on load, so schema fields added after a user's last
  save no longer come back `undefined`
- Finance price fetching stabilized after several Yahoo Finance/Stooq
  reliability issues (symbol encoding, session-crumb requirement, retry
  fallback)
- Calendar events no longer dropped when the `calendarConnected` flag
  drifted out of sync with a still-valid backend token
- Missing migrations registered in the Drizzle journal, fixing a Postgres
  type error on registration
- Double-submit race in settings forms; spurious background reloads on
  API-key edits; service-worker crashes on post-suspend tab events; a
  `MutationObserver` leak on page unload
- Accessibility: `aria-label`s added to icon-only buttons, and a focus
  trap added to the search overlay

### Security

- Session IP address and user-agent hashed before storage instead of
  kept as plaintext PII
- Refresh-token bcrypt rounds reduced and the refresh path parallelized;
  OAuth provider responses (Google, Spotify) validated with Zod instead
  of unsafe type casts
- `/auth/refresh` rate limit tightened, CORS restricted to a configured
  extension ID, and generic error messages returned for 4xx responses in
  production
- Narrowed the `google.com` host permission in the manifest to only what
  the extension actually uses

### Performance

- Debounced calendar refetch on settings changes; new
  `useSettingsSection` hook limits component re-renders to the section
  that actually changed
- Reduced database connection pool size with exhaustion logging to catch
  leaks before they cause 503s

---

## [1.3.5] - 2026-04-19

### Added

- Scroll-driven corner images to hero section of landing page
- Responsive sizing for corner images

### Changed

- Sectioned `Settings` types replacing flat structure; `LegacySettings` kept for migration
- Migration function from flat `LegacySettings` to sectioned shape
- All settings consumers migrated to the new sectioned API
- Updated README and landing page branding with banner image and slogans

### Fixed

- Settings sync conflict resolved with per-key timestamps (last-write-wins eliminated)
- Navigation links normalised to root path for consistency

---

## [1.3.3] - 2026-04-16

### Added

- Email verification and password reset backend (token-based)
- Profile management and email verification UI in extension
- Google Workspace SMTP email service (replaces Resend)
- Redesigned email templates and auth browser pages
- Inline validation on auth login form
- Spotify BYOA (Bring Your Own App) three-state UI
- PKCE support for Spotify OAuth (code verifier, challenge, exchange)
- PKCE columns in OAuth database schema
- PKCE params wired into Spotify OAuth controller
- Spotify token refresh routed by provider client ID
- Wheel scroll control on multi-row dock bar
- **Weather switched to Open-Meteo - no API key required**
- PKCE support added to Google OAuth flows
- Comprehensive end-to-end journey tests (10 groups, 50 assertions)
- Trigger backend deploy on version tag push
- `CNAME` file for custom domain on docs site
- Scroll-driven animations and SVG icons across all docs pages

### Fixed

- Anchor Spotify player to right of dock, preventing layout shift
- Prevent favicon 404 for invalid dock link URLs
- Validate and cap local background image in settings
- Tighten rate limits on brute-force endpoints
- Handle DB pool exhaustion with 503 response
- Remove origin from CORS rejection error message
- Replace non-null assertions with safe type narrowing in OAuth service
- HTML-escape tokens in password reset HTML form
- Add missing return in auth middleware catch block
- Register `@fastify/formbody` for reset-password form submission
- Allow `APP_URL` origin in CORS for reset-password redirect
- Spotify optimistic pause/play state; surface errors in widget and dock
- Lock redirect URI to configured extension ID
- Always set `Secure` flag on refresh token cookie
- Add issuer and audience validation to JWT sign/verify
- Add missing indexes on `oauth_accounts` and `refresh_sessions`
- Replace `console.*` with Fastify structured logger
- Replace unsafe Spotify type cast with Zod-parsed data
- Add ESLint and strict `tsconfig` to extension; lint wired into CI

### Performance

- Cache-Control headers added to stable API endpoints
- Spotify now-playing poll interval increased to 60 s

---

## [1.2.2] - 2026-04-12

### Added

- Danger zone UI for account deletion in settings
- `DELETE /me` account deletion endpoint
- `hasPassword` flag exposed on user record
- `loginWithTokens` helper and improved token persistence

### Fixed

- Filter null items before processing Google Calendar response
- Push only changed setting keys to avoid overwriting unrelated values
- Log integration sync and disconnect errors properly
- Return clear error when no Spotify device is active
- Stop Spotify ticker when track ends naturally
- Register background service worker and content script in manifest
- Quick-link dot visibility and same-tab navigation
- Replace single wait with polling in refresh token lock
- Pin `chrome-extension-upload` action to a stable version

---

## [1.1.0] - 2026-04-04

### Added

- Backend settings sync - extension preferences persisted to user account
- Rolling session window with renewal cap
- Automated Docker migrations on container startup
- Spotify dock widget placed beside the quick-links bar
- Liquid spring expansion animations for all UI elements
- Lazy loading: app loader, code splitting, lazy image loading
- TypeScript types for calendar events, todos, photos, quotes, settings, weather
- Circle upload button and local photo delete
- `GlassSelect` component replacing all native `<select>` elements
- Bundled images support and enhanced clock styles with liquid glass effect
- Command palette mode in search overlay with command suggestions
- Tab management commands via MV3 content scripts
- Auto-populate username from authenticated account name
- TTL cache with concurrency cap for Google Calendar service
- TTL cache for Spotify now-playing service
- Auth loading state and session-limit UX feedback
- Landing page with preview screenshot and feature cards
- Privacy policy page for Chrome Web Store listing
- Full backend: ESLint/Prettier, Vitest, types, services, controllers, routes, tests (phases 1–6)
- O(1) session lookup via SHA-256 index on `refresh_sessions`

### Fixed

- Prevent cross-user Spotify OAuth account hijacking
- Inject production backend URL into extension build
- Persist refresh token reliably across browser restarts
- Dispatch login event on silent auth restore
- Prevent users being randomly disconnected from account
- Harden OAuth cookie and redirect URI security
- Prevent local settings loss on sign-in
- Backend settings always win on sign-in (conflict resolution)
- Isolate local background image per user account
- Preserve user name on Google account merge
- Invalidate service caches on provider disconnect
- Filter unknown keys on backend settings merge
- Validate and sanitize settings `PUT` request body
- Rate limit Google OAuth callback
- OAuth and network error UX improved in extension
- Validate redirect URI early with readable error messages
- Remove broad host permissions and unused manifest entries
- Overhaul all GitHub Actions workflows
- Fix CI PostgreSQL port mismatch
- Strip CRLF from entrypoint.sh; enforce LF via `.gitattributes`

---

## [1.0.0] - 2026-03-19

### Added

- New tab dashboard with glassmorphism design
- Clock and personalized greeting
- Real-time weather widget (OpenWeatherMap)
- Dynamic backgrounds from Unsplash or local images
- Todo list with local persistence
- Calendar section with Google Calendar sync (optional)
- Spotify now-playing widget (optional)
- Quick links and dock bar
- Daily quotes
- Focus mode with countdown timer
- Search bar (Google / DuckDuckGo)
- Full settings panel with per-section controls
- Optional account system with JWT auth and refresh token rotation
- Google Sign-in support
- OAuth token encryption at rest (AES-GCM)
- Backend deployed on Fly.io with PostgreSQL
- GitHub Actions for auto-deploy (backend) and auto-publish (extension)
