// Render the installed Lucide CircleDot (same mark as Matches), not a new icon glyph.
const fs = require("node:fs/promises");
const { chromium } = require("playwright");
(async () => {
  const source = await fs.readFile(
    "node_modules/lucide-react-native/dist/esm/icons/circle-dot.mjs",
    "utf8",
  );
  const raw = source.match(
    /const __iconData = ([\s\S]*?);\nconst __iconNode/,
  )[1];
  const data = require("node:vm").runInNewContext("(" + raw + ")");
  const nodes = data.node
    .map(
      ([tag, attrs]) =>
        "<" +
        tag +
        " " +
        Object.entries(attrs)
          .filter(([k]) => k !== "key")
          .map(([k, v]) => k + '="' + v + '"')
          .join(" ") +
        " />",
    )
    .join("");
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#0B1210"/><g transform="translate(112 112) scale(12)" fill="none" stroke="#C8F25A" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
    nodes +
    "</g></svg>";
  await fs.writeFile("public/icons/pitchside.svg", svg);
  const browser = await chromium.launch({
    executablePath:
      process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  for (const [name, size] of [
    ["icon-192", 192],
    ["icon-512", 512],
    ["icon-maskable-512", 512],
    ["apple-touch-icon", 180],
  ]) {
    const page = await browser.newPage({
      viewport: { width: size, height: size },
      deviceScaleFactor: 1,
    });
    await page.goto("data:image/svg+xml," + encodeURIComponent(svg));
    await page.screenshot({ path: "public/icons/" + name + ".png" });
    await page.close();
  }
  await browser.close();
  console.log(
    "Generated four Pitchside home-screen icons from Lucide CircleDot.",
  );
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
