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

The native shell does not install new desktop releases automatically. Install a newer Loop installer to receive changes to the desktop menus, shortcuts, or icon. Web features are served by the production website and appear after refreshing the app.
