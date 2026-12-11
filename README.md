# Pitchside PWA

A **mobile-first Progressive Web App for Android and iPhone**. Open a web link, add it to the Home Screen, and score from the touchline. No Expo Go, app-store download, or native build is required.

Expo Router + React Native Web + TypeScript provide the existing dark green/lime interface. Supabase provides Postgres, Realtime, email sign-in and Row Level Security. Zustand/TanStack Query handle client state and server cache. IndexedDB durably stores scorer actions before the UI changes.

## Install on a phone

Live app: **https://pitchside-matchday.vercel.app/**. Sign-in and installation help: **https://pitchside-matchday.vercel.app/settings**.

Use the published **HTTPS** link. One complete online visit is required to download the offline app shell.

- **Android / Chrome:** open the browser menu → Install app (or Add to Home screen) → Install. The Install Pitchside button in Settings opens the browser prompt when available.
- **iPhone / Safari:** Share → Add to Home Screen → keep Open as Web App enabled if shown → Add. Open Pitchside from its new icon.
- Settings shows **Offline ready** after the app shell is cached. After that, it can reopen from the icon or a saved match link without data. Initial installation, sign-in and access changes require connectivity.
- Pitchside shows a short launch screen while loading. Home visits offer a four-slide intro once per browser. Skip it at any time or replay it in Settings. Shared match, captain and sign-in links open directly.

The installed app uses a standalone viewport, safe areas, 48px+ controls, a viewport that follows the mobile keyboard, and 72px+ goal buttons. Optional vibration and screen wake lock use browser capabilities; iOS/OS power policy may decline them without affecting scoring.

## Run locally

Use Node 24 LTS (22.13+ and the other supported SDK Node ranges also work).

```sh
npm ci
npm start                # browser development, no service worker
npm run build            # production web output + versioned PWA cache in dist/
npm run preview          # http://localhost:4173, real PWA/offline behaviour
```

Localhost is a secure context for testing on the computer. For **phone installation**, use the published HTTPS address; plain HTTP to a LAN IP does not enable service workers. Do not use the Metro/Expo Go QR workflow.

Normal builds require the dedicated Pitchside Supabase URL and publishable key. Local automated tests can opt into test fixtures without touching the live tournament.

## Connect the separate Supabase project

1. Create **pitchside** at [Supabase](https://supabase.com/dashboard/new/project), separate from Splash House. Run [supabase/setup.sql](supabase/setup.sql) **once in the new project's SQL Editor**. It combines the versioned migrations in order. Existing Pitchside databases should apply only unapplied migrations.
2. Copy `.env.example` to `.env.local` and fill in the public values. Restart development or rebuild production.

   ```dotenv
   EXPO_PUBLIC_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
   EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=YOUR-PUBLISHABLE-KEY
   ```

   A legacy anon key also works in the publishable-key field. Never bundle a service-role key or database password.
3. In Supabase Authentication → URL Configuration, set the production Site URL to `https://pitchside-matchday.vercel.app` and add `https://pitchside-matchday.vercel.app/auth/callback` to Redirect URLs. Allow `http://localhost:4173/auth/callback` only for local production-preview testing.

Request a sign-in email from Settings on the browser or installed app that will score. Use the newest link in that same browser because the link needs its PKCE verifier. If the link expires, request a fresh email. Pitchside also accepts an email code when the template includes one. For code-based sign-in, configure custom SMTP and include `{{ .Token }}` in the Confirm sign up and Magic link or OTP templates. Codes work in the installed app even if the email opens in a different browser.

After sign-in, Settings → Create tournament makes its creator admin. Other scorers sign in and share their user ID from Settings; the admin grants scorer access for that tournament. Viewers need no login.

Tournament admins can use Settings → Rename tournament during a competition. Viewers can use Matchday → Follow a tournament to find it by name. Publishing a new name updates the Matchday, live match and report headings while keeping the same fixtures and results.

Open **Tournament → Share fan hub** to copy the tournament’s permanent link or share it on WhatsApp. Anyone can open it without signing in. The fan hub shows live scores and match events, fixtures, results, standings, and goals and assists charts. It displays published scores and keeps the viewer’s active tournament separate.

Public competition data includes names and reports. Do not put private contact details in player names. Initial sign-in, hosting and scorer assignment require a connection. Server authorization always remains authoritative; offline role hints only enable local queueing.

### Optional live seed

Create/sign in the intended owner first. In SQL Editor, run `set pitchside.seed_owner = 'EXISTING-AUTH-USER-UUID';` followed by all of [supabase/seed.sql](supabase/seed.sql). It creates a separate sample tournament, with both two-halves/full-stretch finished reports and lineups. Re-running does not duplicate or overwrite scores. Regenerate with `python3 scripts/make_seed.py`; regenerate the combined setup with `python3 scripts/make_setup.py` after schema changes.

## Touchline flow

- Matches → Open live scorer. Kick off, pause/resume, end half and start second half each take one tap. Device timestamps plus elapsed milliseconds keep the countdown correct after resume. Zero shows added time; only the referee ends the match. Defaults: two 25-minute halves / five-minute break, or a 60-minute full stretch, overridable per fixture.
- **+ Goal → scorer = two taps; assist = third tap.** Each action commits locally before the score/selection changes. Closing the sheet keeps an unassigned goal counted. Undo lasts eight seconds.
- Correct scorer, assist, minute, team or delete an event. Own goals credit the opponent. Manual totals are labelled and excluded from individual goal/assist totals. Clear manual override before logging tracked goals. Synced corrections have an immutable audit trail.
- Teams → add/edit/reorder players, positions, shirt numbers, captain or paste one name per line. Set starters/subs/formation/captain before kickoff, or skip to use the squad. Saved lineups limit pickers. Substitutions update roles; undo newest substitutions first to restore previous roles.
- New lineups offer an unnamed **Goalkeeper** slot. Select five outfield starters for a six-player side, or select a registered GK as a starter to use their name. The unnamed slot appears on the pitch and in the match report without a squad profile. Apply [the goalkeeper migration](supabase/migrations/202612070001_unnamed_goalkeeper.sql) before deploying this feature.
- From a team page, open **View match lineups** and choose a fixture. In pitch view, drag a substitute onto a starter or tap both players. Confirm edited lineups before kick-off. During live play the same action records a timed substitution.
- The lineup opens on the pitch. **Show lineup list** lets you pick the squad. Choose a formation preset to move the starting players into shape. In **Customize formation**, drag any outfield starter to place them, or move a focused card with the arrow keys. A named goalkeeper stays inside the marked penalty box. Suggest a name and playing style from the positions, edit either field, then confirm the lineup. Apply [the custom formations migration](supabase/migrations/202612070004_custom_formations.sql) for saved formations and positions.
- Use **Record result** for a fixture played without the clock, or **Referee whistle** during a live match. Enter the final score and optionally name goalscorers. Goals entered at full time carry an FT label until a scorer supplies a minute. Apply [the matchday migration](supabase/migrations/202612070002_matchday_lineups_and_results.sql) after the goalkeeper migration.
- End match → report → optionally pick Player of the Match. Share the result text, **prepare a 1080 × 1350 image then Share/Save**, or Export PDF then Download/Share. Preparation is separate from sharing so Safari receives a fresh user gesture for its system share sheet. Sharing never sends a message automatically.
- Matchday → **Exhibition match**. Search a tournament roster and drag a player onto a side or tap Home or Away. You can also enter walk-ins or draw two sides from a list of names. Choose Sunday League (five outfield players and one goalkeeper), 11-a-side, another standard size, or a custom side size. Empty slots appear as unnamed starters on the pitch and in the report. Exhibition appearances and results are recorded separately from the source tournament. Sign in and connect to create a match.
- Matchday → **Exhibition match** → **Sunday League players and dues**. Register regular players once and select them from **Sunday League roster** in Exhibition setup. The managing account can add or edit names, shirt numbers, positions and WhatsApp numbers from the player profile. Nigerian local numbers are stored with +234. Exhibition match sheets copy the name, shirt number, and position.
- In **Monthly dues**, select a month and confirm the amount and date received. New payments default to NGN 1,500. One active payment per player and month can have a receipt. After confirming a payment, open WhatsApp from the receipt preview, or tap the paid player's name in the ledger. The message greets the player by name, confirms receipt by Empire Community FA, and includes the amount, date and reference. **View receipt** opens the receipt preview. **Download PDF receipt** saves a formatted Empire Community FA receipt with the player, period, receipt reference, and total paid. Void an incorrect receipt to keep its history and record a replacement.
- Matchday → **Tournament** → **Host a tournament**. Set the name, season, organizer, venue, dates, rules, team target, side size and match clock. Owners can edit the profile and manage teams. Planned team count and side size appear on the tournament profile. A fixture inherits the tournament side size when picking formation presets and starters. Organizers create fixtures from Matchday.
- Confirming full time opens the match summary immediately. Pick Player of the Match there, share the result, or export a PDF. Tournament admins can upload photos during play or after full time. The same photos appear in the match report gallery and can be included with **Export photo book PDF**.
- Standings use finished matches: win 3, draw 1, then GD and goals scored. SQL views are canonical; pending local operations use equivalent projections.
- The table shows goals scored (GF), goals conceded (GA), and goal difference (GD). Use the share icon to prepare a WhatsApp update for fixtures, results, standings, scoring leaders, published awards, or a team squad. Text opens a prefilled message. Share or save the Pitchside image separately. Captain registration links also have a dedicated WhatsApp button.
- Awards suggest 4-3-3 weekly/tournament teams using goal 3, assist 2, POTM 3 and GK/DF clean sheet 2. Scorers can swap players and publish. Unpublished suggestions are clearly labelled.

Register a squad from its team page. The form has 15 name slots, and the paste option accepts up to 50 names per submission. Team slogans appear below the team name. Tournament admins can upload a crest from the team page, a portrait from a saved player's profile, and up to 12 photos at a time in the live scorer or match report. Viewers can swipe through the published photos or use Previous and Next. Media uploads require a connection and appear on public profiles and reports. The app resizes images before uploading.

Select **Add portrait** on a saved player profile to publish the picture on that profile and on the pitch and bench cards. A player icon appears until a portrait is added. Apply [the team portraits migration](supabase/migrations/202612070003_team_portraits.sql) so lineup boards can load a team's published portraits together.

Existing Pitchside projects need [the squad and media migration](supabase/migrations/202612020001_squad_media.sql) before deploying this app version. For new projects, the combined setup includes this migration.

Apply [the Sunday match migration](supabase/migrations/202612030001_sunday_match.sql) before deploying the standalone match flow. For the current screens, also apply [tournament profiles](supabase/migrations/202612070005_tournament_profiles.sql) and then [exhibition squads](supabase/migrations/202612070006_exhibition_squads.sql) in migration order.

Apply [Sunday League roster and dues](supabase/migrations/202612070007_sunday_league_dues.sql) after exhibition squads. Roster contact details and payment history are available only to the managing account.

Apply [the tournament rename migration](supabase/migrations/202612030002_rename_tournament.sql) before deploying in-progress tournament naming.

Tournament admins can create or close one-use captain links from **Teams → Team registrations**. Captains submit a squad, slogan and optional crest from the private link. Admins can edit link labels and expiry, correct submissions, and approve or reject them. Approved teams are published together with their roster and crest. Existing projects need [the team registration migration](supabase/migrations/202612020002_team_registration.sql).

The live scoreboard shows a countdown and progress bar, including half-time and added time. **Goal alerts** lets the scorer turn vibration on or off and enable a short flashlight pulse on browsers that can control the rear camera torch. The scoreboard highlights a goal even when hardware feedback is unavailable.

## Matchday assistant

Open **Voice scoring** from a live match. Tap to start a short recording, speak close to the phone, then stop and review the team, player and minute. Pitchside requests the phone's microphone noise suppression and echo cancellation and filters low-frequency rumble where Web Audio is available. You can type the same command if the microphone or connection is unavailable. A confirmed goal uses the ordinary offline scorer queue.

Draft a match recap from a confirmed result or a date-based roundup from Matchday. Review and share the draft with a report or fan hub link. From a squad form, extract player names from pasted text or a roster photo and review the names before saving. The match report also offers a photo-book cover and caption editor. In Monthly dues, open a private WhatsApp reminder draft from an unpaid player's row.

Apply [the matchday assistant migration](supabase/migrations/202612110003_matchday_assist.sql) before deploying the server endpoint. Hosted AI uses [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai/get-started/rest-api/) directly. Set `CLOUDFLARE_ACCOUNT_ID` and the server-only `CLOUDFLARE_API_TOKEN` in the relevant Vercel environment. Use a Workers AI token scoped to the Cloudflare account. The endpoint checks scorer access and limits each account to 180 requests per UTC day. Online requests include only the selected clip, roster material or report facts. The dues drafts are generated locally.

## Offline and update guarantees

The production build precaches only public HTML, scripts, styles, icons and fonts. **No Supabase API, RPC response, sign-in URL or authentication session is stored in the service-worker cache.** Cached HTML cannot approve a server mutation. Without a connection, actions remain pending until an authenticated idempotent RPC receipt confirms them.

The queue, last snapshot and auth storage use IndexedDB. Legacy browser data is migrated from the previous localStorage-backed adapter. Mutation intents merge inside IndexedDB transactions so two tabs cannot overwrite each other's pending operations. Duplicate acknowledgements apply once. Queues belong to the original user/tournament; another account cannot replay them. Failed operations remain reviewable in Settings.

A new service worker waits. Update app checks both visible and durable pending **cloud** actions and refuses to reload until they sync. The preceding public cache is retained for older lazy chunks. Browser/OS storage can still be cleared or evicted: do not clear website data while actions wait to sync, and confirm pending count reaches zero before closing out matchday. Scoring continues while the app is open; background sync after the OS closes it is not promised.

Two scorers independently logging the same real goal create two different UUIDs/events; assign one scorer to each match and correct accidental duplicates. Browser storage on an installed iPhone app can be separate from Safari, so use the same installed app for a scorer's offline work.

## Hosting on Vercel

This repo's [vercel.json](vercel.json) sets `npm run build`, `dist`, SPA rewrites for match/team/report/auth links, manifest MIME type and non-stale service-worker headers. The existing Vercel **pitchside** project connects to `civviesonline/pitchside` on `main`; it is separate from Splash House. Set the two `EXPO_PUBLIC_` values in that project's build environment when the dedicated database is ready, then redeploy. Production uses HTTPS.

`npm run check:config` loads Expo's environment files and checks the public configuration without printing values. A normal build requires both values, and Vercel rejects the local test fixture flag. The build also rejects secret and service-role keys.

For the remaining real-device checks, follow [the phone acceptance steps](docs/PHONE-ACCEPTANCE.md).

## Checks

```sh
npm run typecheck
npm test                 # football, clock, durable queue and cross-tab merge/update tests
EXPO_PUBLIC_PITCHSIDE_TEST_FIXTURES=1 npm run build  # with Supabase values unset for browser fixture tests
npm run test:pwa         # real production worker/offline/browser tests on isolated port 4174
npm run test:browser     # start dev on localhost:8083 with EXPO_PUBLIC_PITCHSIDE_TEST_FIXTURES=1 first
```

Browser tests use system Chromium at `/usr/bin/chromium`; override `PLAYWRIGHT_CHROMIUM_EXECUTABLE` for another executable. Production tests copy `dist` into ignored `artifacts/pwa-host` to test service-worker updates without modifying the real build. Screenshots and generated image/PDF artifacts are ignored by Git.

`python3 scripts/test_db.py` tests schema/RLS/receipts/seed only on the isolated PostgreSQL 17 cluster described in [docs/VERIFICATION.md](docs/VERIFICATION.md). It refuses another cluster and never touches the live database.

## Remaining acceptance

The separate Supabase connection, email delivery and real two-device Realtime still require that project/configuration. Measure the <2-second cached start, about-one-second live update and <1-second clock drift targets on actual Android/iPhone devices and venue data. Automated browser tests do not establish those timings or an OS-level installation.

Push notifications, optional clock sounds, public registration/approval, knockout generation and forfeits are deferred, with no inactive controls. A moderate advisory in Expo's build dependency chain remains open: [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249). No forced SDK downgrade or unverified dependency override was applied.
