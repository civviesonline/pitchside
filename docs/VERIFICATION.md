# Pitchside verification

## Scope

Native Expo app in this repository only. The parent Splash House application and its live database/deployment were not changed. Version 1 is the written core plus the attached add-on. No public registration/approval, knockout generator or forfeits.

## Evidence

- TypeScript strict check passed.
- Nine domain/queue tests passed: derived scores/standings and tiebreaks; award weights/positions; clock pause/resume/background/half-time/added time; own-goal and delete/override corrections; reversible substitutions; failed storage, lost/wrong acknowledgements, actor isolation and stale snapshots; unused goalkeeper exclusion.
- Real local PostgreSQL 17 checks passed against a disposable database: public read-only grants/RLS, scoped scorer/admin writes, cross-team player rejection, idempotent receipts and immutable audit, snapshot/derived views, defaults and substitution restoration, skipped-lineup POTM and repeatable seed.
- Three mobile-width browser flows passed with no captured page errors: viewer/scorer separation, unassigned goal plus undo and reload, goal → scorer → assist in three taps, saved queued edits, full time/POTM/report, PNG download, table/awards and 320px squad/pitch layouts.
- PNG was inspected and measured at **1080 × 1350**. Browser screenshots cover Matches, scorer, goal sheet, table, awards, squad and formation. Artifacts are local and ignored by Git.
- Web and iOS exports passed. Combined all-platform export was terminated by the local environment; separate exports with limited workers avoid that resource spike. Optimized Android and iOS bundles are approximately 3.7 MB each, and only the three used font files are included. Final checks also covered restoring attributed goals after reload.

## Boundaries not yet verified

No dedicated cloud Supabase project has been supplied. No live remote migrations were applied, emails sent, cloud scorer sessions established or two-device Realtime/queue replay measured. Local database tests are not a live-project test. Physical Expo Go camera/deep-link/share-sheet behaviour, native cold start and clock drift still require iPhone/Android acceptance. There is no App Store/Play Store submission or production release.

## Disposable SQL test cluster

Only create this cluster if those paths are unused. PostgreSQL 17 tools must be installed. Run as an unprivileged user, never as root:

```sh
mkdir -p /tmp/pitchside-db-socket
/usr/lib/postgresql/17/bin/initdb -D /tmp/pitchside-pg --auth=trust --no-locale
/usr/lib/postgresql/17/bin/pg_ctl -D /tmp/pitchside-pg -l /tmp/pitchside-pg.log -o "-k /tmp/pitchside-db-socket -p 55435 -c listen_addresses=''" start
python3 scripts/test_db.py
/usr/lib/postgresql/17/bin/pg_ctl -D /tmp/pitchside-pg stop -m fast
```

Tests refuse any other data_directory, create a fresh UTF-8 database, and drop only that database afterward. The cluster listens on its local socket only, with no TCP interface. Never point this test harness at a live project.

## Dependency advisory (open)

Source: npm audit; [GHSA-g3hv-75wg-m249 / CVE-2026-118764](https://github.com/advisories/GHSA-g3hv-75wg-m249). Resolved path in package-lock.json: Expo 58.1.0 → @expo/fingerprint 0.22.0 → minimatch 10.2.6. The advisory affects >=7.0.0,<11.0.1 and identifies amplification of attacker-controlled glob patterns at optimizationLevel >=2. This copy is pulled in by Expo's build/fingerprint tooling; no user-supplied glob is intentionally accepted in Pitchside. That scope is an inference from the dependency path and app source, not a claim the package is patched.

npm reports three moderate entries for this one chain (including the parents). The suggested force fix downgrades Expo to SDK52; a major minimatch override needs compatibility checks. No fix, dismissal or risk acceptance is claimed. Recheck a compatible upstream update before production release. Inventory: uncommitted/new package-lock.json during construction; its final content digest is recorded below.

package-lock.json SHA256: `20c6f0cc524bc7a7494bfae2bbbd2619beaf947274baccda1a6b6d05c704fc79`.

Local stage commits were kept per delivery step. Source publication does not activate a database or submit a native store build.
