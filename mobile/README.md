# Asset Ledger · Field (phone app)

Phone app for site capture. iOS and Android from one Expo codebase.
The Next.js web app in the repo root stays the place for consultant review and approvals.

## What it does

- **Elements** use the same IDs as the web catalogue (e.g. GY-192).
- **Photo set** (every phone): guided overlapping photos, with a tape or scale bar in shot. This is the standard way to record an element; nothing in the workflow needs a 3D scan.
- **Defect records** (every phone).
- Optional, only on phones with LiDAR (iPhone/iPad Pro), listed after the photo options:
  - **3D surface scan**: ARKit mesh of a façade, element or opening. Saved as OBJ, in metres.
  - **3D room layout**: Apple RoomPlan walls, openings, doors and windows. Saved as USDZ.
  - **3D view and measure** (iOS): orbit and zoom the scan, then tap two points for a distance in mm.
- **Scale check**: tape one distance on site, measure it on the scan, and record the difference.
- **Defects**: type, severity 1–5, location, size, photo, proposed repair. Can be linked to a scan.
- **History**: every capture, measurement, scale check and defect is logged. There are no edit or delete functions for the log.
- **Sync**: sends scans, photos and defects to the web app. Files upload straight to Cloudflare R2. Set the web app address and device token in **Settings** (the token is kept in secure storage). Anything not yet sent shows on the **Sync** button, and a failed sync can be repeated safely.

With signal, the phone also takes stage actions under the web app's own Contractor/Consultant rules (the server checks every one). A consultant's phone can approve and release holds, so disconnect a lost phone at once on the website's Phones page. Plan changes stay in the web app. The bell on the Elements screen opens the inbox (same notifications as the website's); tapping one marks it read and opens its element. Only what needs attention is coloured, with the word shown too: red for a Full-Stop or hold point, amber for a question; everything else stays plain. Phones connected before names were recorded must sign out and in again before taking actions, so the history shows the person's name.

## Not built yet

- Showing synced scans and 3D models on the web asset pages.
- Server processing of photo sets into 3D models.
- 3D viewer on Android. Android phones have no LiDAR, so they only capture photo sets.
- PDF condition report export.

## Screens

- **Elements**: a photo card per element (the latest photo taken on this phone), its status from the website on the photo, search, and filters All / Your turn / On hold. Sync runs by itself; one line shows its state.
- **Element page**: swipeable photos, a status card with the stage, Scans / Defects / History behind a tap, and one main button that fits the person and the stage: **Complete and continue** (contractor), **Review** (consultant: approve, hold, accept or raise an issue on evidence) or **Capture**. Comment, Ask a question and Full-Stop are one tap away. Stage actions use the website's own rules and need signal; capturing works offline.

## Accuracy

iPhone LiDAR is typically within 1–2 cm at under 5 m. It's fine for condition records and quantities, not fabrication. Record a scale check on every scan you'll rely on for dimensions.

## Run it

The LiDAR code is native Swift (`modules/lidar-scanner/ios`), so it does not run in Expo Go. You need a development build.

```sh
cd mobile
npm install
npx tsc --noEmit && npx expo lint
```

**Build in the cloud (no Mac needed):**

```sh
npx eas-cli@latest login
npx eas-cli@latest build --profile development --platform ios      # needs an Apple Developer account
npx eas-cli@latest build --profile development --platform android
npx expo start --dev-client
```

Install the build on the phone from the link EAS gives you, then open it while `expo start` is running.

**Or build locally on a Mac with Xcode:** `npx expo run:ios --device`.

To test LiDAR you need an iPhone 12 Pro or newer Pro model, or a LiDAR iPad Pro. The bundle ID `com.barkleyhunt.assetledger` in `app.json` is a placeholder; change it to one you own before your first build.

## Layout

```
src/app/                 screens (Expo Router)
src/lib/db.ts            SQLite store: elements, scans, measurements, defects, events
src/lib/files.ts         scan and photo storage under Documents/
modules/lidar-scanner/   native module
  index.ts               JS API
  ios/MeshScanViewController.swift   ARKit mesh capture → OBJ
  ios/RoomScanViewController.swift   RoomPlan capture → USDZ
  ios/ModelViewerController.swift    SceneKit viewer with tap-to-measure
```
