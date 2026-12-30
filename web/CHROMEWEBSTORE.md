# Chrome Web Store submission notes

What to paste into the Developer Dashboard. Update this file whenever
`manifest.json` changes, and keep it in step with the permission table in the
[privacy policy](https://windom.app/privacy) (source in
[WindoM-app/website](https://github.com/WindoM-app/website), English and Hebrew).

## Store listing

The short description is `description` in `manifest.json` (132 characters at
most), so it changes with a release. The detailed description is pasted into the
Developer Dashboard. Why these words: [positioning](../docs/marketing/positioning.md).

### Detailed description

```text
A new tab worth opening. Arrange it yourself, put your music on it, and keep your day in view.

MAKE IT YOURS
• Drag, swap and resize glass widgets on a grid
• Start from a built-in template, save your own, or apply one other people shared
• Rotating Unsplash photography, or your own wallpaper
• Turn off anything you do not want

MUSIC ON THE TAB
• Ready-made Spotify playlists and pasted links, no account needed (your Spotify plan decides how much plays)
• Sign in to Spotify for your Liked Songs, playlists and albums
• With Spotify Premium, music plays inside WindoM and keeps going after you close the tab

YOUR DAY
• Clock, greeting and weather
• Tasks and a quick links dock
• Stocks and crypto
• Focus mode with a countdown
• Search with Google, Bing, DuckDuckGo or Brave
• With a free WindoM account: Google Calendar (read-only), Gmail, GitHub and settings sync

YOURS TO TRUST
• Free and open source (MIT)
• No ads and no analytics
• No account needed to start
• Privacy policy, with what each feature sends: https://windom.app/privacy

Spotify is a trademark of Spotify AB. WindoM is not affiliated with Spotify.
```

### Screenshots (5, at 1280x800)

| #   | Shows                                | Caption                  |
| --- | ------------------------------------ | ------------------------ |
| 1   | Full dashboard with the Spotify card | A new tab worth opening  |
| 2   | Layout editor                        | Put it where you want it |
| 3   | Templates window, Community tab      | Start from a template    |
| 4   | Music library                        | Your music on the tab    |
| 5   | Sidebar with tasks and calendar      | Your day in one panel    |

Use a demo profile: no real name, mail, calendar entries or watchlist.

### Baseline before the change (2026-12-10)

46 users, 5.0 from 5 ratings, version 1.14.2, category Tools. Impressions and
install conversion are only visible in the Developer Dashboard: note them here
before pasting the new text.

## Single purpose

WindoM replaces the new tab page with a personal dashboard: clock, weather,
tasks, quick links, search, and optional calendar, music, code review and market
widgets.

## Permission justifications

| Permission           | Justification                                                                                                                                                                                                             |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `storage`            | Saves the user's settings, tasks and quick links, and syncs settings between the user's browsers.                                                                                                                         |
| `unlimitedStorage`   | Stores wallpapers the user uploads and cached images, which can exceed the default quota.                                                                                                                                 |
| `tabs`               | Lists open tabs in the tab sidebar and in search, switches to the chosen tab, runs the search overlay's tab commands, opens or switches to the Spotify web player from the player, and closes a duplicate WindoM new tab. |
| `favicon`            | Shows each quick link's and history entry's icon from the icons the browser has already saved. Read on the device only; nothing is sent. Adds no install warning.                                                         |
| `identity`           | Runs the sign-in and account-connection windows for Google, Google Calendar and Spotify.                                                                                                                                  |
| `offscreen`          | Keeps Spotify music playing after the new tab is closed: a hidden document, created only when a user who turned on playback inside WindoM presses play (reason `AUDIO_PLAYBACK`). Chrome closes it after silence.         |
| `history` (optional) | Shows recently visited sites and history matches in search. Requested only when the user turns the History app on, and given back when it is turned off.                                                                  |

## Content script (`http://*/*`, `https://*/*`)

The search overlay opens with Ctrl+Cmd+H on whatever page the user is viewing,
so the shortcut listener has to be present on every page. Until the shortcut is
pressed the script only listens for it. It runs in the top frame only. The one
thing it reads from the page is the text direction; it does not read, store or
send page content.

## Host permissions

| Host                           | Justification                                                                       |
| ------------------------------ | ----------------------------------------------------------------------------------- |
| `api.unsplash.com`             | Fetches background photographs.                                                     |
| `api.open-meteo.com`           | Fetches the weather forecast.                                                       |
| `geocoding-api.open-meteo.com` | Turns the city the user types into coordinates.                                     |
| `nominatim.openstreetmap.org`  | Turns coordinates into a place name, after the user allows location.                |
| `ipapi.co`                     | Rough location when the user has allowed location but the browser cannot get a fix. |
| `duckduckgo.com`               | Search suggestions as the user types in the search box.                             |
| `windom-api.fly.dev`           | The WindoM server: optional account, settings sync and connected services.          |
| `query1.finance.yahoo.com`     | Stock search and quotes for the user's watchlist.                                   |
| `api.coingecko.com`            | Cryptocurrency prices for the user's watchlist.                                     |

## Data use disclosures

- No analytics, advertising or tracking. Data is not sold, and is used only for
  the features the user turns on.
- An account is optional. Google Calendar access is read-only.
- Open tabs and history are read in the browser to show them to the user and are
  not sent to the WindoM server.
- Text typed into the search box is sent to DuckDuckGo for suggestions.
- The music library holds playlist IDs only. While it is open, the browser asks
  `open.spotify.com` (without cookies) for the name of each playlist shown and
  loads its cover from Spotify's image servers.
- If the user picks a playlist without playback inside WindoM, the new tab shows
  Spotify's own embedded player (an `open.spotify.com` frame). Spotify then
  receives the requests that frame makes, under its own privacy policy. No
  Spotify code runs in extension pages, and nothing goes to Spotify before the
  user opens the library or connects. No permission is needed.
- A user may sign in to their own Spotify app on the device. The tokens and the
  place playback reached are stored in the browser only, are sent to Spotify
  only, and are removed on sign-out or settings reset.
- Playback inside WindoM is off until the user turns it on. Spotify's player
  needs the account-type and email permissions; WindoM does not request, read or
  store the email.

## Remote code

None runs in the extension. Spotify's Web Playback SDK runs on a web page,
`player.windom.app` (source in [`player/`](../player)), which the hidden
document frames from another origin. It has no access to extension APIs. The two
exchange messages only (`postMessage`, origin and window checked): the page asks
for a short-lived Spotify token and reports the player's state.

The privacy policy is the full statement: <https://windom.app/privacy>.

## Before submitting

- [ ] Every entry in `manifest.json` has a row above, and no row is left over.
- [ ] The privacy policy's permission table matches.
- [ ] Screenshots show the current interface.
