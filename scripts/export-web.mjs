import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";

const require = createRequire(import.meta.url);
const cli = join(dirname(require.resolve("expo/package.json")), "bin/cli");
const result = spawnSync(
  process.execPath,
  [
    cli,
    "export",
    "--platform",
    "web",
    "--max-workers",
    "2",
    ...process.argv.slice(2),
  ],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      EXPO_PUBLIC_PITCHSIDE_TEST_FIXTURES:
        process.env.EXPO_PUBLIC_PITCHSIDE_TEST_FIXTURES ?? "0",
    },
  },
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
