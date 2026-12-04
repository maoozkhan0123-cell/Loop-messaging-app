# Loop Desktop

The desktop application is a secure Electron shell for the production Loop web app.

## Development

Run `npm run desktop`. It opens `https://loop-messaging-app-silk.vercel.app` by default.

To point the shell at a different deployment, set `LOOP_APP_URL` before starting Electron.

## Windows installer

Run `npm run desktop:build`. Installers are written to `desktop-dist/`.

The app requires an internet connection because authentication, messages, files, projects, and realtime data are provided by Supabase and the deployed Next.js application.

## Refreshing web updates

Use Loop > Refresh app (Ctrl+R) to reload the current page, or Loop > Refresh with latest version (Ctrl+Shift+R) to bypass the HTTP cache. Launching a second shortcut only focuses the already running window. Startup revalidates the entry document; login cookies and saved drafts are preserved.

Versions before 1.1.0 need a one-time installation of the latest desktop release. Version 1.1.0 and later check GitHub Releases on startup and every four hours, download newer stable releases, and install them when Loop exits. Loop > Check for updates checks manually and offers a restart once the download is ready. It never forces a restart while someone is working. Web features are served by the production website and appear after refreshing the app.

Share https://github.com/maoozkhan0123-cell/Loop-messaging-app/releases/latest/download/Loop-Setup.exe with all Windows users. Each release must contain Loop-Setup.exe, its blockmap, and latest.yml generated together by electron-builder. Publish all three assets before making a release public. To build future releases, run `npm ci --prefix desktop` before `npm run desktop:build`; increment desktop/package.json and its lockfile version for each release.

## Voice notes

Desktop 1.0.2 allows audio-only microphone requests from the configured Loop origin. Camera, screen capture, and requests from other origins remain blocked. Windows must also allow microphone access for desktop apps. Click the microphone to record, stop to review the audio, and send it with the message composer. Cancel or leaving the conversation releases the microphone and discards the recording.
