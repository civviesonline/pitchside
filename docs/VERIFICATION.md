# Pitchside PWA verification

## Scope

Mobile-first, installable PWA for Android Chrome and iPhone Safari/Home Screen. The existing Expo Router / React Native Web interface, tournament schema and security model are preserved. The parent Splash House app/database/deployment were not changed.

## Passed checks

- Strict TypeScript check and production PWA build.
- Three public-configuration tests: demo versus partial setup, refusal of privileged keys without logging values, and rejection of dashboard/database URLs. Build, formatting, all 16 unit tests, five production PWA tests and isolated database checks passed again after adding this guard.
- **13 domain/queue/persistence tests**: scoring/own goals/deletion/manual overrides, standings/tiebreaks, awards, countdown across pause/resume/half-time/background, substitution undo, storage failure/lost or mismatched acknowledgements, stale snapshots, cross-tab queue merging and update refusal while cloud actions remain durable.
- **Five production PWA browser tests**: manifest and icons; controlled offline cold reload; three-tap attribution and retained score after reload; offline 1080 × 1350 PNG and downloadable PDF generation; two tabs preserving both offline actions; API/auth-URL cache exclusions; iPhone installation guidance; real waiting-worker activation retaining the durable queue.
- **Three regression browser tests** against the production PWA: viewer/scorer controls, goal/undo/reload, full-time/POTM/report, table/awards and 320px squad/formation layouts. No captured page errors in the main scoring/export flows.
- Real isolated PostgreSQL 17 tests: RLS/read-only grants, scoped scorer/admin mutations, cross-team/tournament rejection, receipts/audit, snapshots, defaults, reversible substitutions, skipped-lineup POTM and repeatable seed. The test cluster was stopped afterward. No live database was contacted.
- PNG export measured at **1080 × 1350**; PDF has a valid `%PDF-1.3` header. The app icon exports are 192px, 512px, maskable 512px and Apple touch 180px, with an SVG source. CircleDot artwork is from the installed Lucide library; its license accompanies the public icons.

The production service worker contains a content hash and a complete list of public build assets. It never caches API data or sessions. IndexedDB transactions merge individual mutation intents across tabs. Authentication uses browser-managed Supabase locking, PKCE magic links, and an optional email-code path for iPhone installed-app/browser storage separation.

Browser artifacts are in ignored `artifacts/`: PWA install guidance, offline report, result PNG/PDF, and mobile scorer/table/squad/formation screenshots. Tests use real Chromium service workers and simulated network loss, not only a navigator-online flag.

## Acceptance still required

Automated iPhone viewport/user-agent checks do **not** equal a physical iPhone or Safari-engine acceptance test. WebKit 27.2 was downloaded, but this host lacks libicu74, libxml2 and libjpeg-turbo8 required to launch it; no system packages were installed. Check Safari/Home Screen installation, keyboard, system sharing and wake-lock behaviour on an actual iPhone, plus Android Home Screen installation.

The dedicated Supabase project/credentials are still missing. Live email delivery, authenticated cloud replay, two-device Realtime, clock drift and venue-data timings remain unverified. No cloud migrations or real-match mutations were simulated as successful. Offline startup requires a prior complete online visit; browsers can evict or clear stored data, and background sync after OS termination is not promised.

Configuration follow-up: the public app displayed LOCAL DEMO and Vercel's Pitchside project returned an empty environment-variable list. The user reports having connected Supabase; its public Project URL and publishable key still need to reach the build environment before cloud acceptance can proceed. Follow [phone acceptance](PHONE-ACCEPTANCE.md) once the configured build is live.

## Reproduce

```sh
npm ci
npm run typecheck
npm test
npm run build
npm run test:pwa
npm run preview
# In another terminal:
PLAYWRIGHT_BASE_URL=http://localhost:4173 npm run test:browser
```

Production tests copy the build to `artifacts/pwa-host` and run on isolated port 4174, so update tests do not mutate `dist`. Chromium executable defaults to `/usr/bin/chromium`; set PLAYWRIGHT_CHROMIUM_EXECUTABLE if needed. The normal production preview is port 4173.

For SQL tests only, create the disposable PG17 cluster if the following paths are unused, as an unprivileged user:

```sh
mkdir -p /tmp/pitchside-db-socket
/usr/lib/postgresql/17/bin/initdb -D /tmp/pitchside-pg --auth=trust --no-locale
/usr/lib/postgresql/17/bin/pg_ctl -D /tmp/pitchside-pg -l /tmp/pitchside-pg.log -o "-k /tmp/pitchside-db-socket -p 55435 -c listen_addresses=''" start
python3 scripts/test_db.py
/usr/lib/postgresql/17/bin/pg_ctl -D /tmp/pitchside-pg stop -m fast
```

The harness refuses any other data_directory, creates/drops only a fresh disposable UTF-8 database and never uses live credentials.

## Open dependency advisory

npm's report identifies [GHSA-g3hv-75wg-m249 / CVE-2026-118764](https://github.com/advisories/GHSA-g3hv-75wg-m249) in `expo@58.1.0 → @expo/fingerprint@0.22.0 → minimatch@10.2.6`. It affects >=7.0.0,<11.0.1 and concerns attacker-controlled glob amplification. The observed copy is in the build/fingerprint tooling path; no app feature intentionally accepts a glob. That scope is an inference, not a verified patch or dismissal.

Three moderate npm entries describe this one chain. npm's force fix would downgrade Expo to SDK52. No forced downgrade, unverified major override, dismissal or risk acceptance was applied. Recheck a compatible upstream update before a live-tournament release.

Final package-lock.json SHA256: `ae2c06388af6c002d11b57c95b15290e938fd1e5ae7f05320eb6ed03e4dbc715`.
