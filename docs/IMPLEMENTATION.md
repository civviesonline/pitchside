# Pitchside implementation

Scope: written core plus the identical attached add-on. Public registration, knockout generation and forfeits are deferred.
Screenshots guide dark green surfaces, lime controls, large scores and bottom sheets. Installable Expo Router / React Native Web PWA for Android Chrome and iPhone Safari.

- [x] Schema, derived views, scoped RLS, idempotent RPC and database checks
- [x] Six teams / eight players per team / completed and upcoming match seed
- [x] PWA foundation, magic-link auth and durable offline scorer queue
- [x] Matches feed, clock, lineup and realtime reconnect
- [x] Standings, scorers and assist views
- [x] Player of the Match and editable weekly/tournament formations
- [x] Corrections/audit, reports, sharing/PDF, haptics and keep awake
- [x] Type checks, domain/queue tests, PWA production build and visual QA
- [x] Build-time public credential validation and precise phone acceptance instructions
- [ ] Dedicated Supabase connection and physical iPhone/Android acceptance

Data design: public event data, private tournament memberships and queue receipts. The tournament creator is admin; only an admin assigns scorers. Views derive scores; the matches table stores only explicit optional overrides. An RPC applies one operation atomically with a client UUID receipt and match audit. Tombstones make undo/deletion visible over Realtime. IndexedDB transaction intents preserve changes from multiple tabs. Service workers cache only public build assets and wait for explicit updates after cloud queues drain. Queues are partitioned by signed-in user and local demo never syncs to production.

Clock: duration_minutes is minutes PER PERIOD (25 means two 25-minute halves; single defaults to 60). UTC timestamps plus elapsed milliseconds determine time; no per-second database writes. Clock offset is sampled from the server. Half-time uses its own anchor. Display zero/added time until the referee ends the period; never auto-finish a match.

Formation defaults to 4-3-3 for awards. A saved lineup limits event selectors to its players; skipping uses the squad. Phone clock drift and cold-start goals require real-device measurement and are not claimed from browser tests.

PWA conversion: home-screen manifest/icons, standalone Safari metadata, offline cold start, IndexedDB legacy migration, native-free sharing/PDF/wake-lock paths, and Vercel SPA/service-worker configuration. Browser checks cover real offline reload, exports, concurrent tabs, cache exclusions and update retention.
