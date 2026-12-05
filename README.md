# DeepWork

DeepWork is a focus timer and workspace for keeping a planned work session in view. The project provides a browser experience and a Windows desktop app. Both can manage tasks and session history; the Windows app also has native desktop application embedding and switching.

## Live site

- Main site: [https://deepwork-workspace.vercel.app/](https://deepwork-workspace.vercel.app/)
- Windows download page: [https://deepwork-workspace.vercel.app/download](https://deepwork-workspace.vercel.app/download)
- Welcome screen: [https://deepwork-workspace.vercel.app/welcome](https://deepwork-workspace.vercel.app/welcome)

These pages use the same Vercel project and domain. `/download` and `/welcome` are routes within the browser app, not separate deployments.

## Screenshots

<p align="center">
  <img src="docs/screenshots/landing-page.jpg" alt="DeepWork landing page" width="90%" />
</p>
<p align="center">
  <img src="docs/screenshots/workspace-timer.png" alt="DeepWork workspace and timer mode" width="49%" />
  <img src="docs/screenshots/tasks.png" alt="DeepWork task list" width="49%" />
</p>
<p align="center">
  <img src="docs/screenshots/welcome.png" alt="DeepWork welcome screen" width="49%" />
  <img src="docs/screenshots/windows-download.png" alt="DeepWork Windows download page" width="49%" />
</p>

## What it does
- Set a countdown and run a focus session with or without a task.
- Use timer-only mode when no applications are selected. In the Windows app, this mode uses DeepWork's strict focus behavior. In a browser, the timer pauses when the page loses focus; the browser cannot intercept Windows shortcuts or control other desktop applications.
- In the Windows app, select supported applications to bring their windows into the DeepWork workspace and switch between them during a session.
- Keep tasks and session history on the device, and sign in with Supabase to sync that workspace data to the account.
- Open the [Windows download page](https://deepwork-workspace.vercel.app/download). Its button works once the matching installer has been attached to a GitHub Release.

### Browser and desktop capabilities

| Capability | Browser | Windows desktop app |
| --- | --- | --- |
| Countdown timer and tasks | Yes | Yes |
| Sign in and account workspace sync | Yes | Yes |
| Embed selected Windows applications | No | Yes |
| Switch between embedded apps with the workspace switcher | No | Yes |
| Intercept desktop Alt+Tab | No | Yes, during desktop focus sessions |

Browser mode is a timer and planning experience. It cannot move desktop app windows into a browser tab. The native workspace requires the Windows desktop build and may not support apps that do not expose a normal top-level window.

When a Windows session ends, DeepWork restores applications that were already running before the session and requests closure of windows launched for that session.

## Technology

- React 19 and TypeScript
- Vite 8
- Tauri 2 and Rust for the Windows desktop app
- Supabase Auth and Postgres for optional sign-in and workspace sync
- Vercel for the browser site and download page

## Project layout

- **src/App.tsx** — main screens, timer and session flows, browser landing and download pages.
- **src/App.css** — app and landing page styles.
- **src/lib/supabase.ts** — Supabase client configuration.
- **src/lib/workspaceSync.ts** — local account cache and cloud workspace synchronization.
- **src-tauri/src/lib.rs** — native Windows commands for finding, launching, embedding, switching, and restoring application windows.
- **src-tauri/tauri.conf.json** — Tauri app metadata, frontend commands, icons, and installer targets.
- **supabase/migrations/20261130000000_user_workspace_data.sql** — workspace table and row-level security policy.
- **vercel.json** — sends /download and /welcome to the single-page app so it can render those screens on direct visits.

## Requirements

For the browser app:

- Node.js 20.19 or newer, or 22.12 or newer, as required by the installed Vite version.
- npm.

For Windows desktop development and installer builds, also install:

- Rust with the MSVC toolchain.
- Microsoft C++ Build Tools with **Desktop development with C++** selected.
- Microsoft Edge WebView2 Runtime.

See the [Vite setup guide](https://vite.dev/guide/) and [Tauri Windows prerequisites](https://v2.tauri.app/start/prerequisites/) for current installation steps.

## Run locally

Clone the repository and install the locked dependencies:

~~~powershell
git clone https://github.com/chandrasahith/deepwork.git
cd deepwork
npm ci
~~~

The browser app can run without Supabase credentials, but sign-in and cloud sync will be unavailable. To enable authentication and sync, create a .env.local file in the repository root:

~~~dotenv
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_SUPABASE_PUBLISHABLE_KEY
~~~

Use the project's **publishable** key. Do not put a Supabase service-role key in this file or in any frontend environment variable. .env.local is ignored by Git. Restart the dev server after changing environment values.

Start the browser development server:

~~~powershell
npm run dev
~~~

Open http://localhost:1420/. Vite uses port 1420 in this project; it exits with an error if the port is already occupied.

To run the native Windows app during development:

~~~powershell
npm run tauri dev
~~~

## Supabase setup

1. Create a Supabase project.
2. Copy the project URL and publishable key into .env.local using the names shown above.
3. In the Supabase SQL Editor, run the SQL in **supabase/migrations/20261130000000_user_workspace_data.sql**.
4. In **Authentication → URL Configuration**, set the site's production URL and add the local and deployed app origins to the allowed redirect URLs. Sign-up confirmation and password recovery return to the current app origin.
5. Restart the local development server and sign in.

The migration creates **public.user_workspace_data**. Each signed-in account has one row containing tasks, session history, deleted task IDs, and an update timestamp. Row-level security restricts access to the row whose **user_id** matches the authenticated user. The app also keeps a local account-specific cache so workspace data remains available on that device if cloud sync is unavailable.

Session history syncs selected application display names. Executable paths remain on the device.

## Build

Create a browser production build:

~~~powershell
npm run build
~~~

Preview that build locally:

~~~powershell
npm run preview
~~~

Build the Windows app and installers:

~~~powershell
npm run tauri build
~~~

The configured Tauri bundle targets are all. Installer files are written below **src-tauri/target/release/bundle/**, including the NSIS setup executable under **nsis/** and the MSI package under **msi/**.

## Deploy the browser site to Vercel

1. Import this GitHub repository in Vercel. Select the repository root containing **package.json** and **vercel.json**.
2. Use the Vite framework preset, with build command **npm run build** and output directory **dist**.
3. Add **VITE_SUPABASE_URL** and **VITE_SUPABASE_PUBLISHABLE_KEY** as Vercel environment variables for the environments you deploy.
4. Deploy the site.
5. Add the deployed site origin to Supabase's allowed redirect URLs.

The stable public URL is [https://deepwork-workspace.vercel.app/](https://deepwork-workspace.vercel.app/). Vercel may also show generated Git branch and deployment URLs; use the stable project domain when sharing the site.

The `/download` and `/welcome` routes are pages in the same browser app. **vercel.json** rewrites them to the app entry point, which renders the corresponding screen. If Production deployments are staged in Vercel, promote the Ready deployment to Production to assign the stable domain. Deploy the repository revision containing the routes and rewrites before expecting them to work.

Vercel hosts the browser version; it does not build the Windows desktop installer.

## Publish the Windows download

The download button points to this GitHub Releases asset:

https://github.com/chandrasahith/deepwork/releases/latest/download/deepwork-windows-setup.exe

To make that button download an installer:

1. On Windows, run **npm run tauri build**.
2. Find the generated NSIS setup .exe under **src-tauri/target/release/bundle/nsis/**.
3. Make a copy named exactly **deepwork-windows-setup.exe**.
4. Create a GitHub Release for the version and attach that file.

The latest release must contain the asset with that exact filename. If the /download page loads but the button returns a 404, check that the latest GitHub Release has this asset. If /download or /welcome itself returns a 404, check that Vercel deployed the revision containing **vercel.json** and the app routes.

## Data and privacy notes

- Without a signed-in account, browser storage is local to that browser profile.
- When signed in, tasks and session history are associated with the Supabase account and cached locally by account.
- Row-level security is enabled by the supplied migration. Keep it enabled.
- The frontend uses a Supabase publishable key. Publishable keys are intended for client use; database access must be protected by the row-level security policy.
- Never commit .env.local, a service-role key, or other private credentials.
- Selected app executable paths are used locally by the desktop app and are not included in synced session history.

## Troubleshooting

### Sign-in says Supabase is not configured

Check that .env.local is in the repository root and contains both **VITE_SUPABASE_URL** and **VITE_SUPABASE_PUBLISHABLE_KEY**. Restart Vite after editing the file. For Vercel, configure both values in the project's Environment Variables and redeploy.

### Cloud sync reports a missing table or migration

Run the SQL migration in the correct Supabase project's SQL Editor. Confirm that the app's URL and publishable key point to that same project.

### Sign-in or password recovery does not return to DeepWork

Add the local origin (http://localhost:1420) and deployed site origin to Supabase's allowed redirect URLs. The app sends the current origin as the callback URL.

### The browser cannot bring Discord or another desktop app into the workspace

That feature uses Windows APIs in the Tauri desktop app. Use the installed Windows app; a browser tab cannot embed or switch Windows desktop windows.

### A selected app does not appear inside a Windows session

Some applications manage their windows in ways that prevent normal window discovery or embedding. Check that the app is open and displaying a standard window, and review the DeepWork terminal output for the specific application error.

### The installer download fails

Confirm that the latest GitHub Release includes an asset named **deepwork-windows-setup.exe**. The release asset must be uploaded separately from the Vercel deployment.

## License

No license file is currently included in this repository.
