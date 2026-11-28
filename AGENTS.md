# Pitchside

Independent mobile PWA using Expo Router and React Native Web. Android Chrome and iPhone Safari/Home Screen are the deployment targets. Do not require Expo Go or app-store installs. Do not edit or deploy the parent Splash House project.
Never bundle service-role keys. All scorer writes go through the IndexedDB durable queue and authenticated idempotent RPC.
Public viewers are read-only. Never report a pending local operation as server-synced.
The service worker caches only public build assets, never auth sessions, API responses or RPC results. Keep updates explicit while cloud actions are pending.
Run TypeScript, domain/queue tests, production PWA browser tests and SQL RLS checks before release. Keep commits in this repository.
