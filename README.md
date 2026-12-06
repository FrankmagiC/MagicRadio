# MagicRadio — browser radio

MagicRadio is an independent browser radio player using the bundled Philippine presets and dial metadata, plus live listings from Radio Browser. It is not an Android emulator or an official Radio Okay app.

## Run on Windows

1. Install PHP CLI and make sure `php` is available on your PATH.
2. Double-click `start.cmd`.
3. The app opens at <http://127.0.0.1:8766>. Keep the PHP server window open; press Ctrl+C there to stop it.

You can also open a terminal in this folder and run `php -S 127.0.0.1:8766 -t .`, then visit the URL above.

## Features

- FM, AM, and online-station tuner with frequency dial, step tuning, and Auto Scan
- Six saved presets for each band, including online stations
- Philippine and worldwide station browsing, search, country and genre filters
- Favorites and recently played stations saved in the browser
- Play, pause, volume, seek when supported by a stream, and a sleep timer
- Desktop always-on-top Picture-in-Picture mini-player in supporting browsers, with an in-page fallback
- `Find stream` searches Radio Browser for an exact Philippine station match when a dial entry has no URL
- Bundled stations appear immediately; Radio Browser results load in the background

Favorites, presets, listening history, and volume stay in the current browser's local storage. Station audio connects directly to each provider and requires internet access. Browser support and stream availability vary; most live radio streams do not support seeking.

The always-on-top mini-player requires a supported browser and a secure context (HTTPS, or localhost during development). It closes when its app tab is closed.

For a station marked `Find stream`, the app checks Radio Browser by station name and call sign, then only accepts a match with compatible country and dial details. Successful matches are saved in this browser. A match is not guaranteed: some metadata-only entries have no known public stream, and a stream URL may later go offline or block browser playback.

## Browser limitations

A webpage cannot run the APK itself or provide Android-only services. Playback may stop when the browser closes or suspends the page. Hardware FM, background alarms/recording, offline recordings, Android widgets, Android Auto, and Android lock-screen or headset integrations are not provided here. Recording is not offered because cross-origin station streams generally cannot be captured safely by a browser page.

Station names, frequencies, and stream links belong to their broadcasters. Live directory listings are sourced from [Radio Browser](https://www.radio-browser.info/). Visit a station's own site for its official player and terms. This app does not proxy or record audio.
