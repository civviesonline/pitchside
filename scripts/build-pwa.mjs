import { readdir, readFile, writeFile, stat } from "node:fs/promises";
import { join, relative } from "node:path";
import { createHash } from "node:crypto";
const root = join(process.cwd(), "dist");
async function walk(dir) {
  const result = [];
  for (const name of await readdir(dir)) {
    const path = join(dir, name);
    if ((await stat(path)).isDirectory()) result.push(...(await walk(path)));
    else result.push(path);
  }
  return result;
}
const files = (await walk(root))
  .filter(
    (path) =>
      /\.(html|js|css|png|webp|svg|ico|ttf|woff2?|webmanifest)$/.test(path) &&
      !path.endsWith("/sw.js"),
  )
  .sort();
const hash = createHash("sha256");
for (const path of files) {
  hash.update(relative(root, path));
  hash.update(await readFile(path));
}
const version = hash.digest("hex").slice(0, 20),
  assets = files.map(
    (path) => "/" + relative(root, path).split("\\").join("/"),
  );
const sw = (await readFile("scripts/service-worker.js", "utf8"))
  .replace("__PITCHSIDE_VERSION__", JSON.stringify(version))
  .replace("__PITCHSIDE_ASSETS__", JSON.stringify(assets));
await writeFile(join(root, "sw.js"), sw);
await writeFile(
  join(root, "pwa-build.json"),
  JSON.stringify({ version, assets: assets.length }),
);
console.log(
  `Pitchside PWA ${version}: ${assets.length} public assets precached; no API data cached.`,
);
