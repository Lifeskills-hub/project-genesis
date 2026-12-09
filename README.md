# Project Genesis

Project Genesis is a portrait-first browser game set in Singapore. Choose an Echoform, establish an isometric refuge, follow the First Signal, and contribute virtual expedition readings to The Verdant Pulse.

## Local playtest

Requires Node.js 22 or newer. In PowerShell:

```powershell
npm.cmd ci
npm.cmd run dev
```

Open [http://127.0.0.1:5173](http://127.0.0.1:5173). The local server saves state in the ignored `.genesis/save.json` file and identifies the refuge through a browser cookie. A second browser profile starts a second Keeper and shares the same regional objective.

Go to **World**, dispatch **First Signal**, and come back after one minute. In **Echoforms**, choose Wind, Root, or Light. Full evolution opens after 20 minutes and costs 25 Insight. **Multiplayer** lets you mark an expedition for the shared objective and claim the reward after the objective fills.

## Firebase emulator

1. Install the Firebase CLI and a Java runtime supported by the Firestore emulator.
2. Run `npm.cmd ci --prefix functions`.
3. Copy `.env.example` to `.env.local`, set `VITE_FIREBASE_PROJECT_ID=demo-project-genesis`, `VITE_FIREBASE_API_KEY=demo-key`, and `VITE_FIREBASE_EMULATOR_HOST=127.0.0.1`.
4. Run `npm.cmd run emulators` in one terminal and `npm.cmd run dev` in another.
5. Use **Keeper → Link this refuge** to attach email/password to an anonymous save. In a second browser, choose **Sign in** and confirm that the colony, Echoform and journal match.

Firestore rules deny direct client reads and writes. The callable function authenticates the caller, selects that user's state, and handles rewards and resource spends inside transactions. The local and Firebase modes use separate data stores.

## Host the Alpha

For a browser-save public solo preview, run the Pages workflow with the **solo** edition. This build uses no Firebase backend and includes the demo map signal. Cross-device saves, real GPS rewards, and shared objectives are available through the cloud edition once its backend is deployed.

### Firebase Spark + Cloudflare Worker

1. Create the default Firestore database in the Genesis Firebase project, apply the repository's Firestore rules and indexes, and enable Anonymous and Email/Password Authentication.
2. Create a dedicated Firebase-project service account with Firestore data access (`roles/datastore.user`). Put its JSON credential in the Worker secret `FIRESTORE_SERVICE_ACCOUNT`. Use a private secret upload, and keep the credential outside Git and the browser.
3. Deploy `worker/wrangler.jsonc` to Cloudflare Workers Free. Use the Firebase project ID and public site origin specified in that configuration. Leave field coordinates unset until the test pin has been selected.
4. Add the Worker HTTPS URL as the `VITE_GAME_API_URL` GitHub Actions variable. Keep the existing Firebase web variables and run the Pages workflow with **worker**.

The Worker verifies Firebase ID tokens and uses Firestore update-time preconditions for atomic writes. It settles resources lazily, commits completed missions once, and skips database writes on routine reads. Browser-only solo saves live separately and aren't imported automatically. Keep the solo edition live until the Worker has passed a cloud sign-in and cross-device save smoke test.

If the `workers.dev` hostname is unavailable to players, the optional `worker/pages/` deployment forwards `/game` through a Cloudflare service binding. It uses the existing Worker and its secret. Set `VITE_GAME_API_URL` to the Pages project URL after verifying it.

### Firebase Cloud Functions edition

1. Create a Firebase web app in a Blaze-plan project. Enable Anonymous and Email/Password under Authentication. Add the GitHub Pages origin's hostname to Firebase Authentication's authorized domains.
2. Create the Firestore database. From the repository root, install both sets of dependencies and deploy `firebase deploy --only functions,firestore:rules,firestore:indexes --project YOUR_PROJECT_ID`.
3. Set `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_API_KEY`, and `VITE_FIREBASE_AUTH_DOMAIN` from the web app config before running `npm run build`. Leave `VITE_FIREBASE_EMULATOR_HOST` empty. Vite uses a relative base so the same build works under `/<repository>/`.
4. In the GitHub repository set **Settings → Pages → Source** to **GitHub Actions**. Add Vite's public Firebase values under **Settings → Secrets and variables → Actions → Variables**. Then choose **Actions → Deploy Genesis to GitHub Pages → Run workflow** and select **cloud**. The included workflow builds and uploads `dist/`.
5. Verify the deployed HTTPS URL and run the mobile checks below. Firebase web config belongs in the client build. Keep Admin credentials outside the repository.

## Android field test at ITE College West

Use a public pedestrian spot near ITE College West, Choa Chu Kang, with a clear view of the sky. Put its latitude and longitude in `functions/.env` using `functions/.env.example`, then deploy the function. The same variables can be supplied to the local Node process. The real marker appears only when both coordinates are present.

On the hosted HTTPS URL, open **World → Use my location**. Verify the accuracy indicator, distance and claim behavior. A field claim requires reported accuracy of 50 m or better and distance of 75 m or less. Deny location in a fresh session and confirm that the demo signal and expeditions remain playable. Client GPS reports are approximate and spoofable. The game does not store the received latitude or longitude in player records.

For a test with an Android phone physically connected to the dev computer, Android Platform Tools can forward the port with `adb reverse tcp:5173 tcp:5173`. Open `http://localhost:5173` in Android Chrome while the local game server is running. Hosting over HTTPS allows field testing without the USB connection.

## Checks

| Check | Command or device |
| --- | --- |
| Economy, missions, genetics, GPS validation | `npm test` |
| Production bundle | `npm run build` |
| Local browser journey at 320 px | `npx playwright install chromium`, then `npm run test:browser` |
| Account recovery and direct Firestore denial | Firebase emulator and two browser profiles |
| Location permission, field claim, reconnect | Android Chrome at the field site |
| Touch layout, offline reload and reconnect | iOS Safari on device |
| Keyboard navigation and reload | Desktop Chromium |

To use an installed Chromium-based browser, set `GENESIS_BROWSER_PATH` to its executable before running the browser test. Browser tests exercise the local backend.

## Files and assets

- `src/` contains the Vite client, colony renderer, map, and Firebase adapter.
- `functions/` contains the shared game rules and Firebase callable function.
- `dev.mjs` runs the local server and Vite.
- `public/sw.js` caches production app assets. The last synced player snapshot is kept in the browser session for read-only offline use.
- `tests/` and `e2e/` cover domain rules and the local browser journey.

The colony tiles, structures, and creature portraits are original CSS assets. The Leaflet basemap displays OpenStreetMap attribution. The standard OSM tile layer is loaded on demand and is excluded from the app's offline cache. Audio and more detailed creature art are future work.

## Alpha limits

The regional event is a single shared objective. The simulator includes three starter archetypes, two regular expedition types, and the one-minute tutorial expedition. Complex anti-spoofing, player jobs and training, map fog, territory, breeding, combat, and the larger story chapters still need implementation. Field coordinates, managed deployment, physical phone QA, and account export/deletion are open before a wider test.
