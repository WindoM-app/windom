# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**WindoM** - A Chrome extension new tab dashboard built with React 19, TypeScript, Vite 8, hand-written CSS, and lucide-react icons.

Features: clock, greeting, background images (Unsplash/local), weather widget, quick links + dock bar, daily quotes, focus mode with timer, todo list, calendar events, Gmail inbox, Spotify, a finance dashboard, GitHub pull requests and issues, tab history, and a full settings panel.

## Tech Stack

- **React 19** - Functional components + hooks
- **TypeScript** - Strict mode
- **Vite 8** + `@crxjs/vite-plugin` - Chrome extension builds with HMR
- **Plain CSS** - no framework. `src/styles/globals.css` is an ordered list of `@import`s of one file per area under `src/styles/globals/` (`01-tokens.css` … `22-tile-surface.css`); `src/styles/glass.css` holds the glass material and loads after it. **File order is the cascade** - a later file wins every tie - so add rules to their area's file, and add a new file only at the end or where its rules must sit. Design tokens are CSS custom properties in the one `:root, :host` block in `globals/01-tokens.css` (`:host` so they also reach the content script's shadow root): radius (`--r-pill`, `--r-card`, `--r-control`, `--r-inner`, `--r-xs`), spacing (`--space-1`..`6`), control heights and panel sizes. Use them rather than literals.
- **lucide-react** - SVG icon library

## Development Commands

```bash
npm run dev      # Start Vite dev server with HMR (load dist/ as unpacked extension)
npm run build    # tsc + vite build → dist/ folder
npm run preview  # Preview production build locally
```

### Code health (`web/` and `backend/` each have these)

```bash
npm run audit:dead      # knip: unused files, exports, dependencies (CI fails on any)
npm run audit:dup       # jscpd on src, tests excluded (CI fails above 1%; config .jscpd.json)
npm run audit:mutation  # web only: Stryker on src/{lib,utils,hooks}; report in reports/mutation/
npm run audit:sonar     # full-repo SonarQube scan (Docker + a local SonarQube; see .github/scripts/sonar-scan.sh)
```

Stryker also runs weekly in CI (`.github/workflows/stryker.yml`) and fails below `thresholds.break` in `stryker.config.json`. Hooks are tested directly with `renderHook` against a stubbed `fetch` and storage; component tests mock hooks, so a hook needs its own tests to count. The two Spotify library mappers (`lib/spotify-direct.ts`, `backend/src/services/spotify.service.ts`) are deliberate twins pinned by one fixture, so jscpd runs per package and does not see them.

### Loading the Extension

- **Dev (HMR)**: Run `npm run dev`, then load the project root as unpacked at `chrome://extensions/`
- **Production**: Run `npm run build`, then load the `dist/` folder as unpacked

## Project Structure

```
web/                               (repo root for the extension)
├── manifest.json                  (CRXJS reads this directly - Manifest V3)
├── newtab.html                    (Vite entry: <div id="root">)
├── vite.config.ts
├── tsconfig.json / tsconfig.node.json
├── package.json
├── icons/                         (extension icons: 16, 48, 128)
├── public/data/quotes.json        (local quotes data)
└── src/
    ├── main.tsx                   (ReactDOM.createRoot)
    ├── App.tsx                    (root component + layout, provider tree)
    ├── types/                     (Settings, WeatherData, Quote, CalendarEvent, TodoItem)
    ├── lib/chrome-storage.ts      (typed wrappers for chrome.storage.sync/local)
    ├── contexts/
    │   ├── SettingsContext.tsx    (settings state container; sync lives in hooks/useSettingsCrossTab, hooks/useSettingsBackendSync)
    │   ├── BackgroundContext.tsx  (background image state)
    │   └── FocusTimerContext.tsx  (focus timer + overlay state)
    ├── hooks/                     (one hook per feature: useClock, useWeather, useLinks, useTodos, useCalendar, etc.)
    ├── components/
    │   ├── layout/                (DashboardGrid, TopBar, RightSidebar)
    │   ├── background/            (BackgroundOverlay, PhotographerCredit)
    │   ├── clock/                 (Clock, Greeting, EditableName)
    │   ├── weather/               (WeatherWidget, WeatherIcon)
    │   ├── links/                 (QuickLinks, LinkItem, DockBar, DockItem)
    │   ├── focus/                 (FocusInput, FocusPresets, SearchBar, FocusOverlay)
    │   ├── quotes/                (QuoteDisplay)
    │   ├── sidebar/               (TodoSection, TodoItem, CalendarSection, EventItem)
    │   ├── settings/              (SettingsButton, SettingsPanel, SettingsNav, SettingsMessage)
    │   │   └── sections/          (GeneralSettings, BackgroundSettings, WeatherSettings, QuotesSettings, LinksSettings)
    │   └── ui/                    (GlassPanel, GlassButton, GlassInput)
    ├── utils/                     (weather-icons, temperature, time, url, hash)
    └── styles/globals.css         (imports styles/globals/*.css in cascade order: tokens, base, grid, …)
    └── styles/glass.css           (the liquid glass material)
```

## Architecture

- **State**: React Context wraps the entire app in order: `SettingsProvider → BackgroundProvider → FocusTimerProvider`. Settings sync with `chrome.storage.sync` and propagate across tabs via `chrome.storage.onChanged`.
- **One hook per feature**: Each module (weather, quotes, links, etc.) has a dedicated custom hook encapsulating all logic, API calls, and caching.
- **Liquid glass**: plain classes (`glass-panel`, `glass-sidebar`, `glass-dock`, ...) in `glass.css`. Each pane blurs its backdrop lightly and refracts the wallpaper through a generated displacement field along its rim - `src/lib/liquid-glass.ts` computes the optics, `useLiquidGlass` measures panes (the specular light is static; nothing follows the pointer). The refraction is applied with `filter:` to a copy of the wallpaper, *not* `backdrop-filter`, which silently erases the backdrop when given a displacement map.
- **Chrome APIs**: only `src/lib` (and the background worker) touch `chrome.*`; components, hooks and contexts import wrappers (#250) - `chrome-storage.ts` (sync/local storage), `chrome-runtime.ts` (context detection, `extensionUrl`, runtime messages), `chrome-tabs.ts` (tabs/windows and the content-script-aware tab commands), `oauth-connection.ts` (`chrome.identity`), `history-permission.ts` (`chrome.permissions`, `chrome.history`). ESLint's `no-restricted-syntax` enforces it.
- **Manifest V3**: Extension uses `chrome.storage` (not `localStorage`) and `host_permissions` for external APIs (Unsplash, Open-Meteo, Yahoo Finance, CoinGecko, GitHub).
- **`history` is an optional permission** (#256): requested from the History app's toggle, given back when it is turned off. Gate every `chrome.history` call on `hasHistoryPermission()` (`src/lib/history-permission.ts`), not on `showHistory` (it syncs across devices) or on `chrome.history` existing (Chrome leaves the binding in place after a revoke).
- **Location is opt-in** (#449): a new tab never calls `navigator.geolocation` by itself. The weather widget's passive `useLocation().getLocation()` reads coordinates only when the Permissions API already reports `granted`; the one call that can make Chrome prompt is `requestCurrentLocation()`, from the "Use my current location" button in Settings → Weather. Without a city or a grant, the widget shows "Set your city", always open (not only on hover).

## Key Patterns

- Settings changes trigger re-renders through `SettingsContext` - no manual DOM manipulation
- `SettingsContext` holds the state and the write paths; cross-tab sync (`chrome.storage.onChanged`) is `useSettingsCrossTab`, backend sync is `useSettingsBackendSync`, startup load + legacy migration is `src/lib/settings-load.ts`
- Backend sync (#251) decides conflicts by the server's revision (`updatedAt` on GET/PUT `/settings`), compared for equality, never against `Date.now()`. See `src/lib/settings-sync.ts`; per-device state lives in `chrome.storage.local` (`windom_settings_server_rev`, `windom_settings_dirty`)
- Weather/background data cached in `chrome.storage.local` (larger quota) rather than sync storage
- Focus timer uses `body.focus-active` CSS class to hide all UI except the overlay
- **Dashboard grid** (#591): every widget sits in cells of one CSS grid over the window (`components/layout/DashboardGrid.tsx`). Positions live in settings `layout` and all the rules (grid shape for a window size, defaults, sanitising stored layouts, 36→32 row scaling, swap, RTL mirror) are pure functions in `src/lib/dashboard-grid.ts`, and the grid itself (64 x 36 cells, `GRID`/`SCALE` in `src/lib/grid-engine/spec.ts`; `migrate.ts` converts layouts and saved templates stored before it, `layout.v` 1 -> 2) lives in `src/lib/grid-engine/`. Places in `WIDGETS` and the built-in templates are written in the old coarse cells and expanded by `fine()`; minimums are in the grid's own cells. Sizing is by the grid only: `tileProps` (`grid-engine/tile.ts`) gives every tile `--span-w/--span-h`, `data-size`, and `--u` (one cell) so widget CSS uses `calc(var(--u) * n)` / `--ctl-h`, never fixed pixels. The safe area (#654, `grid-engine/safe.ts`) keeps content off the edge and out of a round corner: `tileProps` sets `--safe-c` (cells), `--safe` (03-grid.css) is that times `--u`, and one rule pads the inner pane of each widget with it - add a new widget's pane to that selector instead of giving it its own padding. An item may float over others (`ov`, `z`: `grid-engine/layers.ts`, the lift shadow) - everything else keeps the no-overlap rule. An item may carry size modes `m` (#647: `grid-engine/modes.ts` `modeRect`/`normaliseModes`, `hooks/useSizeMode.ts`, `SizeModeBox`, `styles/globals/23-size-modes.css`): rest is the tile, hover and open add cells from an anchor and the widget's box grows over its neighbours while the tile (hit area) stays put; drawn for weather, the Spotify pill and the player; edited in `SizeModesEditor`. Core widgets (`CORE_WIDGET_IDS`) are on the grid unless hidden; optional ones (`OPTIONAL_WIDGET_IDS`: search and the sidebar sections) only when listed in `layout.pinned`, and the sidebar hides what the grid actually draws (`useSectionsOnGrid`). A widget with nothing to show (`lib/widget-visibility.ts`: its switch is off, `layout.off`, finance unset, no music for the player, an unconnected section) is off the grid in normal *and* edit mode and waits in Add a widget; its stored place is kept (`keptFor`) so it returns where it was. Each item may carry `a` (content alignment) and `ap` (appearance, #635: `lib/grid-engine/appearance.ts` normalises it and `tileProps` turns it into `data-surface`/`data-fx` and `--ap-*` properties; `styles/globals/22-tile-surface.css` is the one place it is painted; edited in `AppearanceEditor`, opened with A or the palette button; the editor's own controls - one recessed track with one sliding thumb for a choice (`Segmented`, `Tabs track`), a `SwitchChip` for a toggle, a flat button for an action, `Disclosure` for the rarely used parts - are styled in `styles/globals/26-editor-controls.css` with the `--ec-*` tokens, every transition with a reduced-motion branch); a drop near the middle snaps exactly onto it (`snapToCentre`). A new widget = an id, a spec in `WIDGETS`, its content in `components/layout/widget-content.tsx`. Content sizes itself to its tile with container query units, not to the window. Templates (`src/lib/templates.ts`) carry a layout too; the user's own are in the `templates` section (max 6, and saving is refused by `templatesFit` when the section would pass chrome.storage.sync's 8 KB per item; `templates.test.ts` measures the packed worst case). Edit mode is the same grid and the same tile elements as the page (`DashboardGrid.tsx` draws them from the editor's draft, drag included); `LayoutEditor.tsx` only lays a second grid of the same template over them with frames, resize handles (`lib/grid-engine/drag.ts`) and controls. Never give edit mode its own tile size, renderer or scale: the two must measure identically. It is entered from Settings or by pressing and holding a widget (`hooks/useHoldToEdit.ts`) and left with Enter, Escape or Done.
- **Tile glass**: a tile whose effective surface is Glass (`g`) or Tint (`t`) is real Liquid Glass for every widget. `GlassTile` / `useTileGlass` lay a `.tile-glass` pane behind the content (inside `.size-box` when the tile has size modes, so it grows with the box) and register it with `attachGlass`; any other surface has no pane. The body is tuned in one place: `--tile-glass-tint`, `--tile-glass-tint-mix`, `--tile-glass-frost` in `01-tokens.css` (Blur adds frost on top). The widgets' own glass layers stay stripped (22-tile-surface.css).
- `SettingsContext` exposes `get()`, `update()`, `updateMultiple()`, and `reset()` methods

## Publishing

The `.github/workflows/release.yml` workflow publishes to the Chrome Web Store when a git tag matching `v*` is pushed, after the backend has deployed. It uploads the exact ZIP the release gate built and checked; it does not rebuild. Required secrets: `CHROME_EXTENSION_ID`, `CHROME_PUBLISHER_ID`, `CHROME_CLIENT_ID`, `CHROME_CLIENT_SECRET`, `CHROME_REFRESH_TOKEN`, and `VITE_BACKEND_URL`. The workflow also accepts a manual `workflow_dispatch` with a tag and `targets: extension`, for re-publishing an existing release without redeploying the backend.

## Content Script Match Scope (Issue #203 — Resolved as By Design)

The content script declared in `manifest.json` uses `"matches": ["http://*/*", "https://*/*"]`. This is the minimum required scope and cannot be narrowed without breaking the core feature.

The content script renders a full-page shadow DOM overlay (the search overlay, opened with Ctrl+Cmd+H) that must be present on every web page the user visits. The manifest pins `all_frames: false` and `match_about_blank: false` (also the Chrome defaults, written down so a review sees them): the script runs in the top frame of http/https pages only. Narrowing further would need `activeTab`/`scripting` (a new permission) and would lose the Ctrl+Cmd+H hook on pages the user has not clicked the extension on. There is no URL pattern more restrictive than `<all_urls>` that would preserve this behavior. Issue #203 is resolved as "by design" — the broad match is a functional requirement, not an oversight.
