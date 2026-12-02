import { expect, test } from "@playwright/test";
import seed from "../../src/data/seed.json";

const backend = "https://pitchside-browser-fixture.supabase.co";
const owner = {
  id: "097a4201-2963-458a-bf6e-41efd7b1491b",
  aud: "authenticated",
  email: "organizer@example.invalid",
};
const sample = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j2XkAAAAASUVORK5CYII=",
  "base64",
);
const image = (index: number) => ({
  name: `photo-${index}.png`,
  mimeType: "image/png",
  buffer: sample,
});

test("uploads crests, portraits and seven match slides, and displays them to viewers", async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  const uploaded = new Map<string, { path: string; updated_at: string }>();
  const uploadRequests: { path: string; bytes: number }[] = [];
  const snapshot = {
    ...seed,
    audit: [],
    server_time: new Date().toISOString(),
  };
  const team = seed.teams[0];
  const player = seed.players.find((entry) => entry.team_id === team.id)!;
  const match = seed.matches.find((entry) => entry.status === "finished")!;

  async function routeBackend(session: typeof context) {
    await session.routeWebSocket(
      "wss://pitchside-browser-fixture.supabase.co/**",
      (socket) => socket.close(),
    );
    await session.route(`${backend}/**`, async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const headers = {
        "access-control-allow-origin": "*",
        "access-control-allow-headers": "*",
        "access-control-allow-methods": "GET,POST,DELETE,OPTIONS",
      };
      const json = (data: unknown) => route.fulfill({ headers, json: data });
      if (request.method() === "OPTIONS")
        return route.fulfill({ status: 204, headers });
      if (path === "/rest/v1/tournaments") return json([seed.tournament]);
      if (path === "/rest/v1/tournament_members")
        return json({ role: "admin" });
      if (path === "/rest/v1/rpc/read_tournament") return json(snapshot);
      if (path === "/rest/v1/rpc/read_pitchside_media") {
        const args = request.postDataJSON();
        const folder = `${args.p_tournament}/${args.p_kind}/${args.p_entity ? args.p_entity + "/" : ""}`;
        return json(
          [...uploaded.values()].filter((entry) =>
            entry.path.startsWith(folder),
          ),
        );
      }
      if (path === "/auth/v1/user") return json(owner);
      if (path.startsWith("/storage/v1/object/public/pitchside-media/"))
        return route.fulfill({
          headers,
          body: sample,
          contentType: "image/png",
        });
      const storage = "/storage/v1/object/pitchside-media";
      if (path.startsWith(storage + "/") && request.method() === "POST") {
        const object = path.slice(storage.length + 1);
        uploadRequests.push({
          path: object,
          bytes: request.postDataBuffer()?.length ?? 0,
        });
        uploaded.set(object, {
          path: object,
          updated_at: new Date().toISOString(),
        });
        return json({ Key: `pitchside-media/${object}`, Id: object });
      }
      if (path === storage && request.method() === "DELETE") {
        const { prefixes } = request.postDataJSON();
        for (const object of prefixes) uploaded.delete(object);
        return json(prefixes.map((name: string) => ({ name })));
      }
      return route.fulfill({
        status: 404,
        headers,
        json: { message: "Unexpected fixture route" },
      });
    });
  }

  await routeBackend(context);
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const token = [
    Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString(
      "base64url",
    ),
    Buffer.from(
      JSON.stringify({ sub: owner.id, role: "authenticated", exp: expires }),
    ).toString("base64url"),
    "fixture-only",
  ].join(".");
  await page.addInitScript(
    (value) =>
      localStorage.setItem("sb-pitchside-browser-fixture-auth-token", value),
    JSON.stringify({
      access_token: token,
      refresh_token: "browser-fixture",
      user: owner,
      expires_at: expires,
      expires_in: 3600,
      token_type: "bearer",
    }),
  );
  await page.goto(`/team/${team.id}`);
  await expect(
    page.getByRole("button", { name: "Upload crest" }),
  ).toBeEnabled();
  await page.locator('input[type="file"]').setInputFiles(image(1));
  await expect(page.getByText("Crest saved.", { exact: true })).toBeVisible();
  await expect(
    page.getByLabel(`${team.name} crest`, { exact: true }),
  ).toBeVisible();

  await page.goto(`/player/${player.id}`);
  await expect(
    page.getByRole("button", { name: "Upload photo", exact: true }),
  ).toBeEnabled();
  await page.locator('input[type="file"]').setInputFiles(image(2));
  await expect(page.getByText("Photo saved.", { exact: true })).toBeVisible();
  await expect(
    page.getByLabel(`${player.name} portrait`, { exact: true }),
  ).toBeVisible();

  await page.goto(`/report/${match.id}`);
  await expect(
    page.getByRole("button", { name: "Upload match photos" }),
  ).toBeEnabled();
  await page
    .locator('input[type="file"]')
    .setInputFiles(Array.from({ length: 7 }, (_, index) => image(index + 3)));
  await expect(
    page.getByText("7 photos uploaded.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Match photo 7 of 7", { exact: true }),
  ).toBeVisible();
  expect(uploadRequests).toHaveLength(9);
  expect(uploadRequests.every(({ bytes }) => bytes > sample.byteLength)).toBe(
    true,
  );

  const viewer = await browser.newContext({
    baseURL,
    hasTouch: true,
    isMobile: true,
    viewport: { width: 393, height: 852 },
  });
  try {
    await routeBackend(viewer);
    const publicPage = await viewer.newPage();
    await publicPage.goto(`/report/${match.id}`, {
      waitUntil: "domcontentloaded",
    });
    const first = publicPage.getByLabel("Match photo 1 of 7", { exact: true });
    await expect(first).toBeVisible();
    await expect(
      publicPage.getByRole("button", { name: "Upload match photos" }),
    ).toHaveCount(0);
    await first.scrollIntoViewIfNeeded();
    const box = (await first.boundingBox())!;
    const cdp = await viewer.newCDPSession(publicPage);
    const y = box.y + box.height / 2;
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: box.x + box.width * 0.75, y }],
    });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: box.x + box.width * 0.25, y }],
    });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await expect(
      publicPage.getByLabel("Match photo 2 of 7", { exact: true }),
    ).toBeVisible();
    await publicPage.getByRole("button", { name: "Next photo" }).click();
    await expect(
      publicPage.getByLabel("Match photo 3 of 7", { exact: true }),
    ).toBeVisible();
  } finally {
    await viewer.close();
  }

  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Remove photo", exact: true }).click();
  await expect(page.getByText("Image removed.", { exact: true })).toBeVisible();
  await expect(
    page.getByLabel("Match photo 1 of 6", { exact: true }),
  ).toBeVisible();
});
