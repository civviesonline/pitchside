# Pitchside

Native Expo / React Native tournament scorer for iPhone and Android, with a read-only live view, durable offline scoring and Supabase authorization. Dark green and lime layouts follow the supplied touchline designs. This repository is independent of Splash House.

## Run on your phone

Requires Node.js 22.13+ or a supported newer LTS (Node 24 recommended and used for local checks), npm, and Expo Go compatible with **Expo SDK 58**.

```sh
npm ci
npm start
```

Open Expo Go on Android and scan the terminal QR. On iPhone, scan with Camera and open Expo Go. Put computer and phone on the same Wi-Fi; permit local-network access. For networks that block LAN, use `npx expo start --tunnel` (requires a reachable tunnel and its optional dependency). An installed development build is preferable for stable email deep links.

For the browser preview: `npm run web`. Without credentials, a clearly labelled **local demo** loads with six teams, 48 players, three finished matches, a live match and two fixtures. Open Settings → Try scorer controls. Demo changes stay on this device and never sync to a live database. Reload resets demo editing permission, while preserving saved actions.

## Connect a dedicated Supabase project

1. Create a new **pitchside** project at [Supabase](https://supabase.com/dashboard/new/project). Do not use the Splash House database. In its SQL Editor, run all of [supabase/setup.sql](supabase/setup.sql) **once**. This generated setup combines the versioned migrations in filename order. For an existing Pitchside installation, apply only unapplied migrations in order using Supabase CLI instead.
2. Copy `.env.example` to `.env.local`. Fill in the new Project URL and **publishable key** (legacy anon key also works). Restart Expo.

   ```dotenv
   EXPO_PUBLIC_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
   EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=YOUR-PUBLISHABLE-KEY
   ```

   These two values are public client configuration. Never put a service-role key or database password in the app or GitHub.
3. In Supabase Authentication → URL Configuration, allow your actual sign-in redirect URLs: `pitchside://auth/callback` for a development/production build, your Expo Go URL ending `/--/auth/callback` (shown by Expo), and your browser origin plus `/auth/callback` when testing web. Email auth must be enabled. Supabase's built-in email sender is intended for testing and has limits; configure your own SMTP before inviting scorers at scale. Sign in on the same device that requested the email link, so PKCE verification can finish.

Open Settings → Email me a sign-in link. After sign-in, create a tournament. Its creator becomes admin. Add teams and players, then create fixtures. Another scorer signs in and shares their user ID from Settings; the admin enters that ID under Grant scorer access. Viewers need no login. Public competition data includes player names and match reports; do not enter private contact details into player names.

### Optional seed data in Supabase

Create/sign in the intended owner first. Get their UUID from Authentication → Users. In SQL Editor run:

```sql
set pitchside.seed_owner = 'YOUR-EXISTING-AUTH-USER-UUID';
-- Paste the complete contents of supabase/seed.sql below this line.
```

The seed creates a separate demo tournament and does not select an arbitrary owner. Re-running it does not duplicate or overwrite existing scores. Both two-halves and full-stretch finished matches include lineups and generated SQL reports. Regenerate seed files with `python3 scripts/make_seed.py`; regenerate the one-file setup with `python3 scripts/make_setup.py` after migration changes.

## Touchline flows

- Matches → Open live scorer. Kick off, pause/resume, end first half and start second half each take one tap. Countdown runs locally from UTC anchors and accumulated milliseconds. At zero, added time appears; the referee explicitly ends the match. Defaults are two 25-minute halves / five-minute break, or a 60-minute full stretch; match settings override tournament defaults.
- Tap **+ Goal**, then the scorer: two taps. An assist is the third tap. The score changes after the action is durably saved locally, without waiting for the network. Player/assist chips auto-save. Closing the sheet leaves an unassigned goal counted. An Undo toast lasts eight seconds.
- Add a card or substitution, or edit a goal’s scorer/assist/minute/team. Own goals credit the opposing team. Manual score overrides are labelled and excluded from individual goal/assist totals. Clear the override before adding tracked goals. Last-write server application and immutable audit entries preserve corrections.
- Teams → squad: add/edit/reorder players, shirt number, position, captain, or paste one name per line. Before kickoff, set starters/subs/captain/formation. Skip uses the full squad. Saved lineups limit selectors to their players; substitutions update on-pitch roles. Once an event exists, the lineup is locked. Undo substitutions newest first for the affected team to restore the prior roles/played flags.
- Full time → choose Player of the Match or choose later → match report. Reports show scorers/assists, event timeline, cards/subs, lineups, stats, current table impact and an editable 280-character note. Share the 1080 × 1350 result image through the phone’s share sheet (choose WhatsApp), share text, or export PDF. These open the system sharing UI; they never send messages automatically.
- Table derives results from finished matches: 3 points for a win, 1 for a draw, then GD and goals scored. SQL views are canonical; pending actions use equivalent local calculations for immediate UI.
- Awards → weekly or tournament selection. Default 4-3-3; suggestions use goals 3, assists 2, POTM 3, GK/DF clean sheet 2. Scorers can swap players and publish. Unpublished suggestions are labelled. A missing position leaves an empty slot rather than inventing a player.

## Offline, reconnect and conflicts

Every scorer action first writes an AsyncStorage operation with a client UUID. The UI projects pending operations over the last snapshot. One serial replay worker calls `apply_operation`; server receipts enforce idempotency, including a lost acknowledgement after a database commit. A UUID reused with different content is rejected. Snapshot replacement is revision-guarded so a stale read cannot erase an in-flight local action.

Pending actions belong to the original authenticated user and tournament; another account cannot replay them. Do not clear app storage or uninstall while actions are waiting. Settings exposes failed operations for retry/discard. An offline role hint enables local queueing after restart, while the server rechecks actual membership on every RPC; the hint grants no database privileges. Initial sign-in, tournament creation and scorer assignment require connectivity.

All public tables have RLS and read-only grants for viewers. Direct client writes are denied. Only the authenticated, tournament-scoped mutation RPC writes. Realtime changes invalidate the TanStack Query snapshot; reconnect and app resume flush the queue and fetch current data. No per-second clock writes. Conflicts use server receipt/application order. Two scorers logging the **same real goal with different UUIDs** still creates two events; assign one scorer to a match and use undo/corrections if needed.

## Checks

```sh
npm run typecheck
npm test
npm run test:browser     # start Expo web on localhost:8083 first; Chromium required
npm run export:web
npx expo export --platform ios --max-workers 2
npx expo export --platform android --max-workers 2
```

`tests/domain.test.ts` covers standings, scoring/own goals/deletion/manual overrides, award weights/position rules, countdown pause/resume/added time/background/half-time, substitution undo, queue persistence failure, actor isolation and lost-ack retries.

Database checks: `python3 scripts/test_db.py` runs only against the isolated local PostgreSQL cluster at `/tmp/pitchside-pg`, socket `/tmp/pitchside-db-socket`, port 55435. It refuses another cluster, creates a disposable database, emulates Supabase auth roles, applies migrations and tests RLS/cross-tournament rejection, receipts/audit, snapshots, controls and repeatable seed. It never connects to the live Supabase project. Set up that disposable PG17 cluster before running it; see `docs/VERIFICATION.md`.

The browser runner uses `/usr/bin/chromium` locally; override `PLAYWRIGHT_CHROMIUM_EXECUTABLE` if needed or run `npx playwright install chromium` for the managed browser. Screenshots/traces go to ignored `artifacts/`.

## Release checks still required

Connecting the new Supabase project, testing email links, two-device Realtime/offline replay and physical iPhone/Android behaviour require that project's configuration and devices. A JS bundle export is not an App Store/Play Store build. Measure the <2-second cold-start, about-one-second live updates and <1-second clock-drift targets on real phones/venue data before relying on them; browser tests do not establish those timings.

Keep-awake and goal/undo haptics are included. Goal/full-time push notifications and optional clock sounds/haptics are deferred; there are no inactive controls for them. Public team registration/approval, knockout brackets and automatic forfeits are outside the selected first release.

One moderate advisory remains in the SDK's build dependency chain: `expo → @expo/fingerprint → minimatch@10.2.6` ([GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249)). npm's suggested force fix downgrades Expo across major SDK versions. No forced downgrade or unverified major override was applied. Recheck an upstream compatible update before a production release; see verification notes.
