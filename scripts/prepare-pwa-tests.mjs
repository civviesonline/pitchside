import { cp, mkdir } from "node:fs/promises";
await mkdir("artifacts/pwa-host", { recursive: true });
await cp("dist", "artifacts/pwa-host", { recursive: true, force: true });
