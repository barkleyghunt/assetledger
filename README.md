# Asset Ledger

A mobile-first field workspace for tracking building and heritage assets, built with Next.js (App Router), React, TypeScript and Tailwind. Sign-in and the shared workflow record use Neon (Postgres and Neon Auth).

## Run locally

1. Install packages:

   ```sh
   cd ~/Projects/asset-ledger
   npm install
   ```

2. Copy `.env.example` to `.env.local` and fill in `DATABASE_URL`, `NEON_AUTH_BASE_URL`, `NEON_AUTH_COOKIE_SECRET` and `ALLOWED_SIGNUP_EMAILS`.
3. Create or update the database tables (safe to run again after pulling changes):

   ```sh
   npm run migrate
   ```

4. Start the app and open http://localhost:3000 (or the URL Next.js prints):

   ```sh
   npm run dev -- --hostname 127.0.0.1
   ```

5. Create an account on the sign-up page, then give it a role (see [Sign-in and roles](#sign-in-and-roles)). Without a role you can sign in but cannot use the workflow.

## Explore

- Project Dashboard: live session totals, Full-Stop blockers, review progress and asset shortcuts.
- Asset Catalogue: search by name, reference, location or discipline; filter by status; open any record.
- Asset detail: observations, metadata, evidence placeholder, review comments and editable demo status.
- Consultant Review: outstanding records only. Changing a record to Reviewed removes it from the queue when you return.

All records, names, observations and comments are synthetic. The main workspace (dashboard, catalogue and review queue) still keeps changes in browser memory only; they reset on refresh and are not tied to roles. The workflow screen is the part that is saved and role-controlled (see below). There is no upload or actual scan. Nothing is sent to consultants. Reviewed indicates demonstration completeness only, not engineering or safety approval. Full-Stop is a clearly labelled review hold, not an operational safety mechanism. No public deployment is configured by this change.

## Checks

```sh
npm test            # workflow rules, saved-operation handling and SQL splitting
npm run typecheck
npm run lint
npm run build       # needs the values in .env.local
```

GitHub runs the tests, type check and lint on every pull request and push to `main` (`.github/workflows/checks.yml`).

After a build, preview with `npm run start -- --hostname 127.0.0.1`. System fonts are used so builds do not need to fetch web fonts.

## One application: heritage conservation roadmap

Asset Ledger is the sole product and existing codebase. The supplied Heritage Ledger discussion is incorporated as heritage-conservation scope within Asset Ledger, not a separate app, starter or deployment. No downloaded starter was available or imported.

The Development Roadmap screen records seven design references: Sortly (inventory / QR), Fieldwire (drawings), OpenSpace (site documentation), Arches (heritage archive), ShareMyToolbox (movement), Kojo (costs), and Coeli Enterprise (conservation history). These are inspiration only; no integrations or product comparisons have been implemented or independently verified.

The catalogue retains the six building assets and adds four synthetic heritage elements with original identifiers GY-192, JW-582, UB-038 and HY-142. Heritage details include material, demo dimensions, original location, storage location, conservation phase and a significance note. Search also covers heritage materials and locations. Existing dashboard totals and review workflows include both kinds of record.

Planned order: persistent Element Catalogue v1 using the existing Next.js application, PostgreSQL and dedicated file storage; authentication and permissions; real evidence uploads and recorded consultant decisions; drawing-linked identification and actual QR labels; timestamped movement history; costs and long-term conservation records. Offline operation and reliable synchronization remain planned.

Full-Stop production target: hold dependent work until an authorized consultant reviews the evidence and records approval or rejection with a reason and timestamp; rejection retains the hold. The workflow screen now enforces this using the signed-in account's role and keeps a saved, append-only history. The main workspace's Full-Stop status is still in-memory and can be changed by any signed-in user. Evaluate licensing before incorporating any third-party source, including Arches.

## Drawing and stage-check workflow lab

Open `/workflow` or choose **Drawing & stage checks** in the main workspace. The existing catalogue is preserved; the workflow's synthetic stage scenarios are separate from catalogue snapshots. No third-party code was incorporated.

### Separate responsibilities

- Contractor: records evidence, submits checks, passes internal quality checks, records next working locations, and proposes oversight changes.
- Consultant: controls the asset oversight plan on the client's behalf within the assumed demo delegation. Reviews contractor requests, authorizes or rejects plan changes, and approves/releases consultant-controlled holds after internal verification.
- A hold-point stage requires both checks. Contractor passes and comments never release consultant holds. Consultant approval cannot replace the internal check. A consultant question also requires consultant resolution even where routine consultant approval was not originally required.
- A Full-Stop from either party reopens evidence, invalidates previous passes and requires repeat checks. Consultant holds remain until consultant release. A new stage needs its own evidence/checks.
- Current controls are read-only in the contractor view. Contractors can draft change requests, which do not change the active plan. Consultants can approve or reject with reasons. Requests based on superseded plan versions cannot be approved.
- Consultants can publish revised oversight requirements with reasons. New versions affect subsequent stage starts only. Current holds and checks retain their snapshots. The contractor receives a session notice of published changes and request decisions.

### Try it

You need two accounts: one with the Contractor role and one with the Consultant role (for example, two browsers or a private window).

1. As the contractor, select GY-192. Its internal check is already complete, but the consultant hold is still red. The contractor cannot release it.
2. As the consultant, add a decision reason and select **Approve / release consultant hold**. The stage turns green and the contractor gets an inbox notice. Routine work then uses the checklist and Complete and continue action.
3. As the contractor, record the next working location and start the next stage. It requires its own check.
4. In Project controls, submit a contractor change request. As the consultant, inspect and approve/reject it. A request or plan relaxation cannot clear an existing hold.

The schematic pins and evidence summaries are illustrative. No actual drawings/photos are uploaded, and no messages, emails or push notifications leave the app. Real consultant authority and owner-reserved decisions must follow project agreements; the demo does not implement those agreements. Crate references are text, not linked manifests.

Every workflow change is saved on the server (`workflow_ops` table) with the person's account, name, role and time, and all signed-in users see the same state. Each saved change also stores the workflow state that resulted, and the server reads the current state from the latest one, so later changes to the rules or the starting data cannot make existing history unreadable. The server checks each new change against the rules using the role from the signed-in account, never a role sent by the browser. If two people save at once, the second is told to check the updated state and try again. The screen reloads when you return to its tab; it does not push live updates. Response targets use elapsed hours; Today evaluates overdue state when you select Refresh. No working-calendar scheduler, automatic reminder, or escalation service runs. No public deployment is configured.

### Verification

With Node.js 24 (or another runtime supporting TypeScript type stripping):

```sh
npm test
npm run lint
npm run build
```

Tests cover separate authority, preservation of consultant holds, evidence changes invalidating passes, plan request decisions/version conflicts, the complete eight-stage journey, checking of saved operations (unknown actions, browser-supplied roles, who-did-it recording, replay), and the database script's statement splitting.

## Streamlined field workflow and readability

Routine stages now use a checklist, evidence/verification note and next location with **Complete and continue**. The operation records evidence, submission and the contractor check in the event history before starting the next activity. Empty evidence, unchecked checklists, unresolved questions and holds cannot be bypassed. Explicit consultant hold points still require release. Unfinished hold-point stages stay amber until submitted; active Full-Stops stay red.

**Consultant review** is non-blocking after contractor verification. A frozen evidence snapshot remains in the consultant review panel after advancement. Accepting an earlier review does not approve the current stage; raising an issue places a consultant Full-Stop on current work. **Require consultant approval at this stage** adds a current-stage hold and a reason, preserving existing contractor verification.

The visual design uses navy navigation, blue primary actions, darker text, clearer borders and labelled traffic lights. Main instructions and labels are approximately 15–16px; headings, controls and touch targets are larger. Both the existing workspace and workflow screens use the higher-contrast theme. This is not a full accessibility certification.

The workflow tests cover the streamlined operations and background-review snapshots as well as the separate consultant/contractor authority rules. No cloud storage or actual uploads have been added.

## Sign-in and roles

Pages and API routes require a signed-in account, provided by Neon Auth (email and password). The sign-in and sign-up pages are public. Copy `.env.example` to `.env.local` and fill in the values. `npm run build` needs the `NEON_AUTH_*` values present, so set them before building.

Our sign-up page accepts only emails in `ALLOWED_SIGNUP_EMAILS`, and the proxy blocks direct calls to the sign-up API. The Neon Auth service may still accept other sign-ups unless public sign-up is turned off in the Neon console. Before turning that setting off, confirm the invited sign-up still works. If it doesn't, leave the setting on and rely on the proxy block.

Each account needs a row in `user_roles` (role `Contractor` or `Consultant`). The owner adds these rows by hand, for example in the Neon SQL editor:

```sql
-- Find the account's id in the Neon console (Auth → Users), then:
INSERT INTO user_roles (user_id, role) VALUES ('<user id>', 'Consultant');
```

The workflow screen and the events API use the signed-in account's role; there is no role switcher. An account with no role can sign in but cannot read or change the workflow. Consultant decisions are recorded only by a consultant account.

### History cannot be edited

`audit_events` and `workflow_ops` record who acted (account id and name). Database triggers refuse any UPDATE, DELETE or TRUNCATE on them, so a mistaken or deliberate change to history fails. The database owner can still remove those triggers. For a stronger guarantee, give the app its own database role that can only read and insert, and use that role's connection string as `DATABASE_URL`:

```sql
CREATE ROLE asset_ledger_app WITH LOGIN PASSWORD '<strong password>';
GRANT SELECT, INSERT ON audit_events, workflow_ops, project_documents, element_document_links, element_document_link_removals TO asset_ledger_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON project_areas, project_settings, element_positions TO asset_ledger_app;
GRANT SELECT, INSERT ON ai_usage TO asset_ledger_app;
GRANT USAGE ON SEQUENCE ai_usage_id_seq TO asset_ledger_app;
GRANT SELECT ON user_roles TO asset_ledger_app;
GRANT USAGE ON SEQUENCE audit_events_id_seq TO asset_ledger_app;
```

Keep the owner connection for `npm run migrate` and for adding roles.

This is a control for a small invited group. It is not a certified audit or compliance system.

## Drawings and specifications

**Drawings & specs** (top of the workflow page) holds the project set: drawings, specifications, reports and other files (PDF, JPG, PNG, Word, Excel; up to 200 MB each). Files go straight from the browser to file storage; the register records who uploaded what and when. Nothing is ever deleted: a new revision with the same sheet or section number becomes current and the older one is marked superseded. Only the consultant issues drawings and specifications (and their revisions): they are the contract documents that bind the scope. The contractor can read and link them, and uploads reports and other files (submittals, test results, photos). Only the person who asked for an upload link can register that file. On each element, link the sheets and spec sections that apply (with a detail, e.g. "detail 5" or "§3.4"); only current revisions can be linked, and a link that later becomes superseded is flagged. Links are append-only: removing one records who removed it and when (a contractor can't remove a link the consultant added). Links show in the condition report. A file whose upload is abandoned, or that is over 200 MB, stays in storage unregistered; an R2 lifecycle rule on the `documents/` prefix can clear these if needed.

**Uploads need PUT in the bucket's CORS rule.** Update the rule in Cloudflare (R2 › `assetledger-scans` › Settings › CORS Policy) to:

```json
[{ "AllowedOrigins": ["https://assetledger-six.vercel.app", "http://localhost:3000"], "AllowedMethods": ["GET", "PUT"], "AllowedHeaders": ["*"], "MaxAgeSeconds": 3600 }]
```

**Run `npm run migrate` before deploying** (new tables `project_documents`, `element_document_links` and `element_document_link_removals`, all append-only).

### Project map

**Project map** (top of the workflow page) is set up once per project: choose the key plan (a drawing and page), then drag on it to draw a box for each elevation, roof, floor or zone, give it a code (the first part of element numbers, e.g. `S`, `RF`, `L2`) and say which drawing shows it. PDF pages and images are shown in the browser. Areas and the key plan are layout settings, so they can be changed, but a contractor can't change or remove what the consultant set up, and a new area can't replace one with the same code. Click an area's name to open its drawing: every element on it shows as a dot in red, amber or green. In **Tag elements**, choose the type (and bay and course for stone, brick, terracotta, cast stone and roofing), then click on the drawing: the element is registered in the workflow with the next number (e.g. `S-WN-04`) and placed there. Existing elements can be placed or moved the same way; missing and duplicate numbers are pointed out. Positions are layout and can be moved, but a contractor can't move what the consultant placed; an area with elements on it can't be removed. Element registrations are part of the permanent workflow history. **Run `npm run migrate` before deploying** (table `element_positions`). **Run `npm run migrate` before deploying** (tables `project_areas` and `project_settings`).

**Crop views.** A big sheet often holds several elevations (e.g. HS-5: south, east, southwest). When setting up an area, open **Part of the sheet**, drag a box around the part that shows it, and **Turn 90°** if it's drawn sideways. The sheet itself is never changed. Element dots and flags are kept on the whole sheet, so changing a crop later never moves them. **Run `npm run migrate` before deploying** (columns `crop` and `rotate` on `project_areas`).

**Choosing pages.** For a PDF set, every page shows as a small picture in a strip, labelled with its sheet number from the title block (HS-1, HS-5…); click to pick.

**Primary drawing.** A set often shows the same elevation on several sheets. The consultant confirms which drawing, page and crop is the primary one for documenting each area (**Confirm as primary drawing** on the Project map; a consultant's own save confirms it). Until then the area and live view say it isn't confirmed. Changing the area's drawing, page, crop or turn clears the confirmation (renaming doesn't).

**Drawing revisions.** On Drawings & specs, **Upload new revision** on a document uploads its replacement; the old one stays on record, marked superseded (only the consultant can revise a drawing or spec). Areas still on the old revision show **Switch to new revision** (or **Switch all**) on the Project map, keeping page and crop; element links show **Switch**. Tags stay where they were on the sheet; check them if the layout changed. A contractor's switch needs the consultant to confirm the primary drawing again. **Run `npm run migrate` before deploying** (columns `primary_by`, `primary_at` on `project_areas`; `replaces` on `project_documents`).

**Read labels from drawing.** Where the drawings already number each piece (e.g. Facet's panels S08, W310, N201, each with its cage detail such as 2/HS-8), open the area, choose **Tag elements**, then **Read labels from drawing**. The app reads the labels printed in that crop with their exact positions and detail references, shows them for review (already-registered ones are only placed; repeats elsewhere on the sheet are ignored), then registers the new ones in one change and places them all. This works on PDFs with real text; scanned drawings need tagging by hand.

### Element numbering

For any kind of element, read off the drawings (`lib/numbering.ts`):

- `Location-Type-Number`, e.g. `S-WN-03`: south elevation, window 3.
- With a grid for masonry, cladding or slate: `S-ST-B04-C12-03`: stone in bay 4, course 12, third from the left.
- Location can have two parts: `L2-R204-DR-01`: level 2, room 204, door 1.
- Types: ST stone, BR brick, TC terracotta, CS cast stone, WN window, DR door, RF roofing, MT metalwork, WD woodwork/millwork, PL plaster, GL glass/stained glass, FX fixture/fitting, OT other.
- Order: on an elevation, left to right facing it from outside, courses bottom up; inside, clockwise from the room's entry door; on a roof, by slope, then eaves up. Numbers are never reused; a broken piece becomes `…03A`, `…03B`.

Tagging uses these rules on each area's drawing (see Project map).

## Live project view

**Live view** (top of the workflow page) shows the whole project at a glance and updates every 15 seconds while open. The key plan comes first: each area is shaded by its worst open issue (red: stopped or flagged; amber: in progress or waiting; green: clear; grey: no elements yet) with counts. Tap an area to open its drawing with every element as a dot; zoom in to read numbers. Scroll or pinch to zoom, drag to move, **Fit** to see it all. Filters: **Only problems** and **Waiting on you** (a blue ring marks elements waiting on you).

**⚑ Flag an area** marks a general area of concern on the key plan or an area's drawing (e.g. "cracking in this zone, check before rigging"). The flag shows red at every level and goes to the other side's inbox (website and phone). It stays open until someone closes it with a note; the person who raised it is told. A flag the consultant raised can only be closed by the consultant. A flag can only be placed on the key plan or an area on the project map. The counts at the top include every element, even one not yet placed on a drawing, so a stopped element is never hidden. Flags are part of the permanent workflow history.

## Scope cards and AI scope checks

Each element has an **Approved scope** card on its page: short lines saying what may be done to it (method, materials, tolerances, where the work happens, hold points), each pointing to its sheet/detail or spec clause. Anyone can write or edit the card; it counts only once the **consultant confirms** it. Changing a confirmed card makes it a draft again and asks the consultant to confirm. Cards and confirmations are part of the permanent workflow history.

With AI on, **Draft with AI** reads the sheets and spec sections linked to the element and drafts the card, citing where each line comes from; people check and edit it before saving. **Check work against the scope** compares a proposed or recorded piece of work with the confirmed card and says within / outside / unclear, with the lines it relates to. It's advice only: nothing is blocked, and a contractor can send an off-scope result to the consultant as a question in one tap.

**Copy to similar elements** puts the same card on other elements: ones linked to the same detail (e.g. 2/HS-8) or sheet, placed on the same area, or numbered as the same type in the same place, or numbers you type. Write one card per panel type and copy it. Copies are drafts until the consultant confirms them (**Confirm N copies** on the original card does them all at once). When the consultant copies a confirmed card, the copies are confirmed. A contractor can't overwrite a confirmed card. The consultant is notified once per copy, not once per element.

**AI is off for each project until someone turns it on** under Drawings & specs › AI scope help, because the text of linked documents is sent to the AI provider (Anthropic). Get the client's agreement first. Set a monthly budget (US$); requests stop when it's reached. Every request is recorded (who, what for, tokens, cost) in `ai_usage`.

Setup: add `ANTHROPIC_API_KEY` in Vercel (Settings › Environment Variables, Production and Preview), from an Anthropic API account. Optional: `AI_MODEL` (default `claude-sonnet-5-5`) and `AI_PRICE_IN_PER_MTOK` / `AI_PRICE_OUT_PER_MTOK` (default 2 and 10, US$ per million tokens) if the model changes. **Run `npm run migrate` before deploying** (table `ai_usage`).

## Condition reports (PDF)

Each element has **Condition report (PDF)** beside its working location. It opens a page laid out for letter paper: current stage and status in plain words, the stage requirement, contractor check and consultant approval, up to six photos from photo sets, defects (with photos and proposed repairs), scans and scale checks, and every sign-off and progress entry from the permanent history. Use **Print or save as PDF**, then choose *Save as PDF* in the print dialog. Comments and questions stay in the full history online.

## Phone app and site capture

`mobile/` holds the phone app (Expo, iOS and Android) for site capture: photo sets and defect records on every phone, plus optional LiDAR surface and room scans on iPhone/iPad Pro, with scale checks and tap-to-measure. Nothing in the workflow requires a 3D scan. Surface scans can be turned and measured in 3D on the element page (**View in 3D**); room layouts open in AR on an iPhone or iPad. It records evidence and, with signal, stage actions under the same rules as this web app: a contractor completes stages; a consultant approves, holds and decides evidence reviews. A phone acts with the authority of the person who signed it in, so a lost phone should be disconnected straight away on the Phones page. Changing the oversight plan stays in this web app. See `mobile/README.md` for build steps. The web app's lint and type-check skip `mobile/`.

### Phone sync and file storage (Cloudflare R2)

Scans, photos and defects sync from the phone to this app. Files go straight from the phone to a private Cloudflare R2 bucket using 1-hour signed upload links; they never pass through the web server. Each scan and defect also adds an `Evidence` event to `audit_events` (stage 0 unless the phone sends one).

Setup:

1. In Cloudflare, create an R2 bucket (e.g. `assetledger-scans`) and an API token with Object Read & Write on that bucket only.
2. Add `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` and `R2_BUCKET` to `.env.local` (see `.env.example`) and to the hosting environment. Never commit them.
3. Run `node --env-file=.env.local scripts/migrate.mjs` to add the `device_tokens`, `device_pairings`, `device_login_failures`, `scans` and `defects` tables. Check R2 with `node --env-file=.env.local scripts/check-r2.mjs` (prints no keys).
4. For each phone: open the app's **Settings** and sign in with the same email and password as the website. Or sign in on the live site, open **Workflow › Phones › Connect a phone**, and scan the QR code with the phone's camera (or in the app: Settings › Scan QR code). The phone asks before connecting. Each code works once, for 10 minutes, and only its hash is stored; the phone then gets its own token. The account must already have a `user_roles` row. `scripts/create-device-token.mjs` still works for setting up a phone by hand. QR scanning uses `expo-camera`, a native module: rebuild the phone app once (`npx expo run:ios` in `mobile/`) after updating.
5. To block a phone, choose **Disconnect** on the Phones page (or set `revoked_at` on its `device_tokens` row).

Routes:

**Deploy order:** run `npm run migrate` first, then deploy. The phone routes read the `user_name` columns and fail without them; adding the columns is safe for the version already running.

- `GET`/`POST`/`DELETE /api/phones`: signed-in web users list their own phones, make a one-time connect code (and check or cancel it), or disconnect one of their own phones. Phones are identified by a separate id, never by their token or its hash.
- `POST /api/device/login`: the phone signs in with the same email and password as the website. Neon Auth checks the password (the request names the app's own address, which must be in Neon's trusted domains); only accounts with a `user_roles` row get a token. The password is never stored by this server or on the phone, which keeps only its own token. Signing in again on the same phone replaces its old token. After 5 wrong passwords for an email in 15 minutes, further tries are refused here, before reaching Neon Auth.
- `GET`/`POST /api/device/inbox`: the notifications for the phone owner's role (shared by everyone in that role, as on the website), and marking them read. Only the role's own notifications can be marked.
- `GET`/`POST /api/device/workflow`: one element's workflow as the phone shows it (status, what this person can do and why not, history), and stage actions from the phone: complete, comment, question, Full-Stop, consultant approval and evidence reviews. Every action goes through the same `saveOp` as the website (`lib/workflow-store.ts`), with the role and name from the phone's token; changing the oversight plan stays website-only. Stale changes are refused (409) with the latest version.
- `POST /api/device/logout`: the phone's own token stops working (used by Sign out on the phone).
- `POST /api/device/pair`: the phone swaps a one-time code for its own token. Marking the code used and creating the token happen in one statement, so a code can't be used twice.
- `GET /api/device/elements`: the shared element list for the phone, with each element's stage and one plain status ("Your turn", "On hold · consultant", "Question · your action", "Complete"). Whose turn it is comes from the workflow's own rules. The phone loads it when its list opens and after every sync.
- `GET /api/device/whoami`, `POST /api/device/uploads`, `POST /api/device/scans`, `POST /api/device/defects`: phone only, `Authorization: Bearer <device token>`. The proxy lets `/api/device/*` through and each route checks the token.
- `GET /api/scans?elementId=...`: signed-in web users. Returns scans and defects with 15-minute download links, and `filesAvailable`. Before R2 is set up, records still load and file links are `null`. Each workflow element shows these under **From the phone**.

Repeat syncs are safe. A scan's files and capture details are fixed once received; only its scale check, measurements and notes can be updated, and each update is logged. A defect already received is not changed. Uploads never record consultant decisions; those come only through `/api/device/workflow`, under the signed-in person's role.

Not built yet: photo-set processing into 3D models, and checking that uploaded files exist before a scan is recorded.

`npm test` includes checks that storage paths are built only from safe IDs and file names, that phone statuses follow the workflow's turn rules, and that phone connect codes are stored only as hashes, are only accepted while unused and unexpired (checked on the query; there is no database-backed test yet), and reach only your own phones; that phone sign-in checks the password only with Neon Auth, slows down repeated wrong passwords, and stores only token hashes; that documents are registered only once the file is in storage, drawings and specs only by the consultant, the newest revision is current and links are kept on record when removed; that element numbers are read, sorted and checked for duplicates and gaps; that area flags notify the other side and close only with a note; that areas roll up to their worst status, with open flags counting as red; that a new element is registered once with a number that is never reused, and placed only inside the drawing; that scope cards are confirmed only by the consultant and go back to draft when changed; that a copied card never overwrites a confirmed one for a contractor and similar elements are grouped by detail, sheet, area and type; that AI is refused with no key, when off or over budget, and every request's cost is recorded; that scope checks need a confirmed card and drafts are never saved on their own; that crops and turns convert between the sheet and the view and back exactly; that labels and their detail references are read only from inside the crop, with repeats ignored; that several elements register all or nothing and are placed together; that map areas have valid codes and boxes, a new area never replaces an existing one, and a contractor can't change the consultant's areas or key plan; that error replies are shown readably on the phone; that the phone's stage actions follow the workflow's own rules and are saved as the token's owner; that a scan's size in the 3D viewer is worked out in mm, with the scale check applied; and that the condition report states an element's status in plain words and lists only sign-offs and progress.

## Set or reset an account password

Open `/auth/forgot-password` (also linked from sign-in). Existing accounts, including users created in the Neon console without a password, can request a password email. The email returns to `/auth/reset-password`; a valid, unexpired token and matching passwords are required. The request page gives the same success message whether or not an account exists. Neon handles token validation and email delivery; the app does not store reset tokens or passwords.

Allow the app origin in Neon Auth trusted domains (Allow Localhost for local development). Keep the app running when opening the email link. Reset pages are public; invited sign-up restrictions and account roles are unchanged. Verify email delivery, setting a password and subsequent sign-in against the configured Neon project before deployment.

**3D viewer needs a CORS rule on the bucket.** The browser fetches the scan file straight from R2, so the bucket must allow this site. In Cloudflare: R2 › `assetledger-scans` › Settings › CORS Policy › Add, and paste:

```json
[{ "AllowedOrigins": ["https://assetledger-six.vercel.app", "http://localhost:3000"], "AllowedMethods": ["GET"], "AllowedHeaders": ["*"], "MaxAgeSeconds": 3600 }]
```

Without it, **View in 3D** says the browser could not fetch the scan; the download links still work.
