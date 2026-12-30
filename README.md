# <img src="assets/icons/icon-128.png" alt="YouTube Music for AOTY icon" width="36" align="center" /> YouTube Music for AOTY

[![Firefox Add-ons](https://img.shields.io/amo/v/aoty-ytpill?label=Firefox%20Add-ons&logo=firefox-browser&color=FF7139)](https://addons.mozilla.org/en-US/firefox/addon/aoty-ytpill/)
[![Firefox for Android](https://img.shields.io/badge/Android-Firefox%20142%2B-3DDC84?logo=android&logoColor=white)](https://addons.mozilla.org/en-US/firefox/addon/aoty-ytpill/)
[![GitHub release](https://img.shields.io/github/v/release/tanaybhomia/YtPill?color=blue)](https://github.com/tanaybhomia/YtPill/releases/latest)

A lightweight **Firefox (Desktop & Android)** extension that adds a native-styled **YouTube Music** button to [Album of the Year](https://www.albumoftheyear.org/) album pages and opens the matched album directly.

## Install

**[Install from Firefox Add-ons (Desktop & Android)](https://addons.mozilla.org/en-US/firefox/addon/aoty-ytpill/)**

> **Note:** After installing on Firefox (Desktop or Android), make sure **`music.youtube.com`** is enabled under the extension's **Permissions** in `about:addons` so direct album opening and the Android fallback work automatically.

## Preview

<table>
  <tr>
    <th align="left">Desktop</th>
    <th align="left">Mobile (Android)</th>
  </tr>
  <tr>
    <td valign="top">
      <img src="docs/preview-desktop.jpg" alt="Desktop preview showing the native YT Music pill on Album of the Year" width="600" />
    </td>
    <td valign="top">
      <img src="docs/preview-mobile.png" alt="Mobile phone preview showing the compact YTM pill on Album of the Year" width="260" />
    </td>
  </tr>
</table>

## Features

- **Native AOTY look & feel:** Uses AOTY's own `.albumLinksFlex`, `.albumButton`, and `.svgIcon` styles with a `currentColor` inline vector icon—matching native light/dark mode, sizing, and dynamic responsive flex behavior.
- **Direct album resolution:** Resolves the album on YouTube Music (`/playlist?list=...` or `/browse/...`) in the background using release metadata (artist, title, year, and format) with an instant album search URL fallback.
- **Firefox for Android support:**
  - Compact `YTM` label when 5+ pills share a narrow mobile row so text never truncates.
  - Touch-friendly `:active` styling without sticky `:hover` states, plus clean app handoff (omits `target="_blank"` on Android).
  - Bypasses YouTube Music's mobile Firefox `"Your browser is deprecated"` block via a scoped `User-Agent` rule on `music.youtube.com` when opened in-browser.
- **Works even without Spotify:** Places the button next to the first available streaming link (Spotify, Apple Music, Tidal, Deezer, Qobuz, Bandcamp, SoundCloud, etc.).
- **Zero tracking:** Sends `credentials: "omit"` on background lookups and collects no user data.

## Development / Load from Source

```bash
git clone https://github.com/tanaybhomia/YtPill.git
cd YtPill
web-ext run --ignore-files ytm.html aoty-yt-music-pill.zip docs README.md .gitignore
```

Or open `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** → select `manifest.json`.

### Package & Lint

```bash
zip -r aoty-yt-music-pill.zip manifest.json background.js content.js assets/
web-ext lint --source-dir . --ignore-files ytm.html aoty-yt-music-pill.zip docs README.md .gitignore
```
