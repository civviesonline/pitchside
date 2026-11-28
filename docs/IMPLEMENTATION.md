# Pitchside implementation

Scope: written core plus the identical attached add-on. Public registration, knockout generation and forfeits are deferred.
Screenshots guide dark green surfaces, lime controls, large scores and bottom sheets. Native Expo, not a web imitation.

- [ ] Schema, derived views, scoped RLS, idempotent RPC and database checks
- [ ] Six teams / eight players per team / completed and upcoming match seed
- [ ] Expo foundation, magic-link auth and durable offline scorer queue
- [ ] Matches feed, clock, lineup and realtime reconnect
- [ ] Standings, scorers and assist views
- [ ] Player of the Match and editable weekly/tournament formations
- [ ] Corrections/audit, reports, sharing/PDF, haptics and keep awake
- [ ] Type checks, domain/queue tests, native/web export and visual QA
- [ ] Dedicated Supabase connection and physical iPhone/Android acceptance

Data design: public event data, private tournament memberships and queue receipts. The tournament creator is admin; only an admin assigns scorers. Views derive scores; the matches table stores only explicit optional overrides. An RPC applies one operation atomically with a client UUID receipt and match audit. Tombstones make undo/deletion visible over Realtime. Queues are partitioned by signed-in user and local demo never syncs to production.

Clock: duration_minutes is minutes PER PERIOD (25 means two 25-minute halves; single defaults to 60). UTC timestamps plus elapsed milliseconds determine time; no per-second database writes. Clock offset is sampled from the server. Half-time uses its own anchor. Display zero/added time until the referee ends the period; never auto-finish a match.

Formation defaults to 4-3-3 for awards. A saved lineup limits event selectors to its players; skipping uses the squad. Native clock drift and cold-start goals require real-device measurement and are not claimed from browser tests.
