import { test, expect, type Page } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import seed from "../../src/data/seed.json";
async function ready(page: Page) {
  await page.goto("/");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise<void>((resolve) =>
        navigator.serviceWorker.addEventListener(
          "controllerchange",
          () => resolve(),
          { once: true },
        ),
      );
  });
  await expect(page.locator("#pitchside-launch")).toHaveCount(0);
  const skip = page.getByRole("button", { name: "Skip intro", exact: true });
  if (await skip.isVisible()) await skip.click();
  await expect(page.getByText("Matchday", { exact: true })).toBeVisible();
}
async function scorer(page: Page) {
  await page
    .getByRole("button", { name: "Settings and scorer sign in" })
    .click();
  await page.getByRole("button", { name: "Try scorer controls" }).click();
  await page.getByRole("button", { name: "Back to Matches" }).click();
  await page.getByRole("button", { name: "Open live scorer" }).click();
}
async function saved(page: Page) {
  return page.evaluate(
    async () =>
      new Promise<any>((resolve, reject) => {
        const open = indexedDB.open("pitchside-pwa");
        open.onsuccess = () => {
          const request = open.result
            .transaction("settings")
            .objectStore("settings")
            .get("pitchside-demo-v1");
          request.onsuccess = () => resolve(JSON.parse(request.result ?? "{}"));
          request.onerror = () => reject(request.error);
        };
      }),
  );
}
test("splash hands off to five swipeable slides and returning users go straight to matchday", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 320, height: 568 },
    isMobile: true,
    hasTouch: true,
  });
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  try {
    await context.route("**/_expo/static/js/web/entry-*.js", async (route) => {
      await waiting;
      await route.continue();
    });
    const phone = await context.newPage();
    await phone.goto("/", { waitUntil: "commit" });
    await expect(
      phone.getByRole("status", { name: "Loading Pitchside", exact: true }),
    ).toBeVisible();
    release();
    const tour = phone.getByRole("dialog", { name: "Pitchside introduction" });
    await expect(
      tour.getByRole("heading", { name: "Every goal. Right here." }),
    ).toBeVisible();
    await expect(
      tour.getByRole("button", { name: /^Slide \d of 5:/ }),
    ).toHaveCount(5);
    await expect
      .poll(() =>
        tour
          .locator(".pitchside-intro-art img")
          .evaluate((image: HTMLImageElement) => image.naturalWidth),
      )
      .toBeGreaterThan(0);
    await phone.screenshot({ path: "artifacts/pitchside-intro-320.png" });
    const box = (await tour.locator(".pitchside-intro-art").boundingBox())!;
    const swipe = await context.newCDPSession(phone);
    const y = box.y + box.height / 2;
    await swipe.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: box.x + box.width * 0.75, y }],
    });
    await swipe.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: box.x + box.width * 0.25, y }],
    });
    await swipe.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await expect(
      tour.getByRole("heading", { name: "Run the match. Own the clock." }),
    ).toBeVisible();
    await tour.getByRole("button", { name: "Next", exact: true }).click();
    await expect(
      tour.getByRole("heading", { name: "Your team. Your colours." }),
    ).toBeVisible();
    await tour.getByRole("button", { name: "Back", exact: true }).click();
    await expect(
      tour.getByRole("button", { name: "Slide 2 of 5: Live scorer" }),
    ).toHaveAttribute("aria-current", "step");
    await tour
      .getByRole("button", { name: "Slide 4 of 5: Standings & awards" })
      .click();
    await expect(
      tour.getByRole("heading", { name: "Follow the race." }),
    ).toBeVisible();
    await tour.getByRole("button", { name: "Next", exact: true }).click();
    await expect(
      tour.getByRole("heading", { name: "Full time. Still buzzing." }),
    ).toBeVisible();
    const done = tour.getByRole("button", {
      name: "Get started",
      exact: true,
    });
    const button = (await done.boundingBox())!;
    expect(Math.round(button.y + button.height)).toBeLessThanOrEqual(568);
    await done.click();
    await expect(tour).toHaveCount(0);
    await phone.reload();
    await expect(phone.locator("#pitchside-launch")).toHaveCount(0);
    await expect(tour).toHaveCount(0);
    await phone
      .getByRole("button", { name: "Settings and scorer sign in" })
      .click();
    await phone
      .getByRole("button", { name: "Replay intro", exact: true })
      .click();
    await expect(
      tour.getByRole("heading", { name: "Every goal. Right here." }),
    ).toBeVisible();
    await tour.getByRole("button", { name: "Skip intro", exact: true }).click();
    await expect(
      phone.getByText("Touchline settings", { exact: true }),
    ).toBeVisible();
  } finally {
    release();
    await context.close();
  }
});

test("a first-visit match link bypasses onboarding", async ({ page }) => {
  const match = seed.matches.find((entry) => entry.status === "live")!;
  await page.goto(`/match/${match.id}`);
  await expect(page.getByText("LIVE VIEW", { exact: true })).toBeVisible();
  await expect(page.locator("#pitchside-launch")).toHaveCount(0);
  await expect(
    page.getByRole("dialog", { name: "Pitchside introduction" }),
  ).toHaveCount(0);
});
test("prepares tournament WhatsApp messages and shares a standings card with goal totals", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.open = (url) => {
      document.documentElement.dataset.whatsappUrl = String(url);
      return null;
    };
  });
  const whatsappMessage = async () => {
    const url = new URL(
      (await page.locator("html").getAttribute("data-whatsapp-url"))!,
    );
    expect(url.origin).toBe("https://wa.me");
    return url.searchParams.get("text");
  };
  await ready(page);
  await page.getByRole("button", { name: "Share upcoming fixtures" }).click();
  await page.getByRole("button", { name: "Open WhatsApp" }).click();
  expect(await whatsappMessage()).toContain("Upcoming fixtures");
  expect(await whatsappMessage()).toContain("Shared from Pitchside");
  await page
    .getByRole("button", { name: "Close Share upcoming fixtures" })
    .click();

  await page.setViewportSize({ width: 320, height: 568 });
  await page.getByRole("tab", { name: "Table" }).click();
  const northside = page.getByRole("button", {
    name: "Northside FC, 3 points, goals scored 3, goals conceded 1, goal difference +2",
  });
  await expect(northside).toBeVisible();
  await expect(page.getByText("GF", { exact: true })).toBeVisible();
  await expect(page.getByText("GA", { exact: true })).toBeVisible();
  await expect(page.getByText("GD", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
  await page.getByRole("button", { name: "Share standings" }).click();
  await page.getByRole("button", { name: "Open WhatsApp" }).click();
  expect(await whatsappMessage()).toContain(
    "Northside FC · 3 pts · P 1 · GF 3 · GA 1 · GD +2",
  );
  expect(await whatsappMessage()).toContain("Sample data");
  await page.getByRole("button", { name: "Prepare share image" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save image" }).click();
  const png = await readFile((await (await download).path())!);
  expect(png.toString("ascii", 12, 16)).toBe("IHDR");
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1080, 1350]);
  await page.getByRole("button", { name: "Close Share standings" }).click();
  await page.getByRole("button", { name: "Top scorers", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Share top scorers", exact: true }),
  ).toBeVisible();

  await page.getByRole("tab", { name: "Awards" }).click();
  await expect(
    page
      .getByRole("button", { name: "Share Player of the Match", exact: true })
      .first(),
  ).toBeVisible();
  const finished = seed.matches.find((match) => match.status === "finished")!;
  await page.goto(`/report/${finished.id}`);
  await page.getByRole("button", { name: "Share match result" }).click();
  await page.getByRole("button", { name: "Open WhatsApp" }).click();
  expect(await whatsappMessage()).toContain("Full-time result");
  expect(await whatsappMessage()).toContain("Northside FC 3:1 Lagos Lions");
});
test("assigns registered and walk-in exhibition players and reports the final score", async ({
  page,
  context,
}) => {
  await ready(page);
  await page
    .getByRole("button", { name: "Settings and scorer sign in" })
    .click();
  await page.getByRole("button", { name: "Try scorer controls" }).click();
  await page.getByRole("button", { name: "Back to Matches" }).click();
  await page.getByRole("button", { name: "Exhibition match" }).click();
  await page
    .getByLabel("Player pool (one name per line)", { exact: true })
    .fill("Alex\nBea\nCam\nDrew\nEli");
  await page.getByRole("button", { name: "Draw teams" }).click();
  await expect(
    page.getByText("3 home · 2 away", { exact: true }),
  ).toBeVisible();
  const player = seed.players.find((p) => p.position !== "GK")!;
  const keeper = seed.players.find((p) => p.position === "GK")!;
  const search = page.getByLabel("Search registered players", { exact: true });
  await search.fill(player.name);
  const drag = page.getByRole("button", {
    name: `Drag ${player.name} to a side`,
  });
  const target = page.locator('[data-exhibition-side="home"]');
  await drag.scrollIntoViewIfNeeded();
  const from = (await drag.boundingBox())!;
  const to = (await target.boundingBox())!;
  const touch = await context.newCDPSession(page);
  const start = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
  const end = { x: to.x + to.width / 2, y: to.y + to.height / 2 };
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [start],
  });
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [end],
  });
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await expect(target.getByText(player.name)).toBeVisible();
  await search.fill(keeper.name);
  await page
    .getByRole("button", { name: `Add ${keeper.name} to away` })
    .click();
  await expect(
    page.getByText("4 home · 3 away", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("2 default home slots · 3 default away slots"),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "11-a-side · 10 + GK", exact: true })
    .click();
  await expect(
    page.getByText("7 default home slots · 8 default away slots"),
  ).toBeVisible();
  await page.getByLabel("Match length (minutes)", { exact: true }).fill("20");
  await page.getByRole("button", { name: "Create exhibition match" }).click();
  await expect(page.getByLabel("Time remaining 20:00")).toBeVisible();
  await page.getByRole("button", { name: "Set lineups or skip" }).click();
  await expect(
    page.getByText("10 outfield + goalkeeper per side"),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "4-2-3-1", exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByLabel("Starting lineup on the pitch", { exact: true })
      .locator("[data-pitch-x]"),
  ).toHaveCount(11);
  await expect(
    page.getByLabel(`On pitch: ${player.name}`, { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByLabel("On pitch: Goalkeeper", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByLabel("On pitch: Outfield 1", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Team B", exact: true }).click();
  await expect(
    page.getByLabel(`On pitch: ${keeper.name}`, { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByLabel("On pitch: Outfield 8", { exact: true }),
  ).toBeVisible();
  await page.goBack();

  await page.getByRole("button", { name: "Stopwatch" }).click();
  await expect(page.getByLabel("Elapsed time 00:00")).toBeVisible();
  await page.getByRole("button", { name: "Kick off · start clock" }).click();
  page.on("dialog", (dialog) => dialog.accept());
  await page
    .getByRole("button", { name: "Referee whistle · end match" })
    .click();
  await page.getByRole("button", { name: "Confirm full time" }).click();
  await expect(
    page.getByText("Full-time summary", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Standings impact", { exact: true })).toHaveCount(
    0,
  );
  await expect(page.getByText(/Alex/)).toBeVisible();
});

test("saves five outfield starters and an unnamed goalkeeper beside a named keeper on the other team", async ({
  page,
  context,
}) => {
  await ready(page);
  await page
    .getByRole("button", { name: "Settings and scorer sign in" })
    .click();
  await page.getByRole("button", { name: "Try scorer controls" }).click();
  await page.getByRole("button", { name: "Back to Matches" }).click();
  const match = seed.matches.find((item) => item.status === "scheduled")!;
  const home = seed.teams.find((team) => team.id === match.home_team_id)!;
  const away = seed.teams.find((team) => team.id === match.away_team_id)!;
  const outfield = seed.players
    .filter((p) => p.team_id === home.id && p.position !== "GK")
    .slice(0, 5);
  const substitute = seed.players.find(
    (p) =>
      p.team_id === home.id &&
      p.position !== "GK" &&
      !outfield.some((player) => player.id === p.id),
  )!;
  const namedKeeper = seed.players.find(
    (p) => p.team_id === away.id && p.position === "GK",
  )!;
  await page
    .getByRole("button", {
      name: `Open ${home.name} versus ${away.name}`,
      exact: true,
    })
    .first()
    .click();
  await page.getByRole("button", { name: "Set lineups or skip" }).click();
  await expect(page.getByLabel("Starting lineup on the pitch")).toBeVisible();
  await page.getByRole("button", { name: "Show lineup list" }).click();
  await context.setOffline(true);
  for (const player of outfield)
    await page
      .getByRole("button", {
        name: `${player.shirt_number ?? "–"} · ${player.name}`,
        exact: true,
      })
      .click();
  await expect(
    page.getByText("6 starters · 0 substitutes", { exact: true }),
  ).toBeVisible();
  const subChip = `${substitute.shirt_number ?? "–"} · ${substitute.name}`;
  await page.getByRole("button", { name: subChip, exact: true }).click();
  await page
    .getByRole("button", { name: subChip + " · starter", exact: true })
    .click();
  await page.getByRole("button", { name: "Show pitch view" }).click();
  const board = page.getByLabel("Starting lineup on the pitch", {
    exact: true,
  });
  await page.getByRole("button", { name: "2-2-1", exact: true }).click();
  await expect(board.locator('[data-pitch-y="16"]')).toHaveCount(1);
  await expect(board.locator('[data-pitch-y="41"]')).toHaveCount(2);
  await page.getByRole("button", { name: "2-1-2", exact: true }).click();
  await expect(board.locator('[data-pitch-y="16"]')).toHaveCount(2);
  await expect(board.locator('[data-pitch-y="41"]')).toHaveCount(1);
  await page.getByRole("button", { name: "Confirm lineup" }).click();
  await expect(page.getByText(/Lineup saved/)).toBeVisible();
  await expect(board.locator('[data-pitch-y="16"]')).toHaveCount(2);
  await expect(page.getByText("Goalkeeper", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Show lineup list" }).click();

  await page.getByRole("button", { name: away.name, exact: true }).click();
  await page
    .getByRole("button", {
      name: `${namedKeeper.shirt_number ?? "–"} · ${namedKeeper.name}`,
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("button", { name: "Unnamed goalkeeper" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Confirm lineup" }).click();
  await expect(page.getByText(/Lineup saved/)).toBeVisible();

  await page.getByRole("button", { name: "Back to Matches" }).click();
  await page.getByRole("button", { name: "Kick off · start clock" }).click();
  await page.getByRole("button", { name: "Lineups · drag to sub" }).click();
  const outgoing = outfield[0];
  const onBench = page.getByRole("button", {
    name: `On bench: ${substitute.name}`,
    exact: true,
  });
  const onPitch = page.getByRole("button", {
    name: `On pitch: ${outgoing.name}`,
    exact: true,
  });
  await onBench.scrollIntoViewIfNeeded();
  const from = (await onBench.boundingBox())!;
  const to = (await onPitch.boundingBox())!;
  const touch = await context.newCDPSession(page);
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: from.x + from.width / 2, y: from.y + from.height / 2 }],
  });
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ x: to.x + to.width / 2, y: to.y + to.height / 2 }],
  });
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await expect(
    page.getByRole("button", {
      name: `On pitch: ${substitute.name}`,
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: `On bench: ${outgoing.name}`, exact: true })
    .click();
  await page
    .getByRole("button", { name: `On pitch: ${substitute.name}`, exact: true })
    .click();
  await expect(onPitch).toBeVisible();
  expect(
    (await saved(page)).ops.filter(
      (op: { payload: { lineup_swap?: boolean } }) => op.payload.lineup_swap,
    ),
  ).toHaveLength(2);
  await page.getByRole("button", { name: "Back to Matches" }).click();
  await page
    .getByRole("button", { name: "Referee whistle · end match" })
    .click();
  await page.getByRole("button", { name: "Confirm full time" }).click();
  await expect(page.getByText(/Goalkeeper \(starter\)/)).toBeVisible();
  await expect(
    page.getByText(`${namedKeeper.name} (starter)`, { exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByText(/Goalkeeper \(starter\)/)).toBeVisible();
  expect((await saved(page)).base.players).toHaveLength(seed.players.length);
});

test("a custom formation moves outfield players freely and keeps the keeper in the box", async ({
  page,
  context,
}) => {
  await ready(page);
  await page
    .getByRole("button", { name: "Settings and scorer sign in" })
    .click();
  await page.getByRole("button", { name: "Try scorer controls" }).click();
  await page.getByRole("button", { name: "Back to Matches" }).click();
  const fixture = seed.matches.find((match) => match.status === "scheduled")!;
  const home = seed.teams.find((team) => team.id === fixture.home_team_id)!;
  const away = seed.teams.find((team) => team.id === fixture.away_team_id)!;
  const keeper = seed.players.find(
    (player) => player.team_id === home.id && player.position === "GK",
  )!;
  const outfield = seed.players.find(
    (player) => player.team_id === home.id && player.position === "FW",
  )!;
  await page
    .getByRole("button", {
      name: `Open ${home.name} versus ${away.name}`,
      exact: true,
    })
    .first()
    .click();
  await page.getByRole("button", { name: "Set lineups or skip" }).click();
  await page.getByRole("button", { name: "Show lineup list" }).click();
  for (const player of [keeper, outfield]) {
    await page
      .getByRole("button", {
        name: `${player.shirt_number ?? "–"} · ${player.name}`,
        exact: true,
      })
      .click();
  }
  await page.getByRole("button", { name: "Show pitch view" }).click();
  await page.getByRole("button", { name: "Customize formation" }).click();
  const pitch = page.getByLabel("Starting lineup on the pitch", {
    exact: true,
  });
  await pitch.scrollIntoViewIfNeeded();
  const bounds = (await pitch.boundingBox())!;
  const touch = await context.newCDPSession(page);
  const outfieldCard = page.getByRole("button", {
    name: `On pitch: ${outfield.name}`,
    exact: true,
  });
  const keeperCard = page.getByRole("button", {
    name: `On pitch: ${keeper.name}`,
    exact: true,
  });
  async function drag(card: typeof outfieldCard, x: number, y: number) {
    const from = (await card.boundingBox())!;
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [
        { x: from.x + from.width / 2, y: from.y + from.height / 2 },
      ],
    });
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [
        { x: bounds.x + bounds.width * x, y: bounds.y + bounds.height * y },
      ],
    });
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
  }
  await drag(outfieldCard, 0.8, 0.23);
  await expect(outfieldCard).toHaveAttribute("data-pitch-x", "80");
  await expect(outfieldCard).toHaveAttribute("data-pitch-y", "23");
  await drag(keeperCard, 0.08, 0.23);
  await expect(keeperCard).toHaveAttribute("data-pitch-x", "29");
  await expect(keeperCard).toHaveAttribute("data-pitch-y", "81");
  await page.getByRole("button", { name: "Suggest name and style" }).click();
  await expect(
    page.getByRole("textbox", { name: "Playing style" }),
  ).toHaveValue("Front-foot attack");
  await page
    .getByRole("textbox", { name: "Formation name" })
    .fill("Touchline press");
  await page
    .getByRole("textbox", { name: "Playing style" })
    .fill("Press from the wing");
  await page.getByRole("button", { name: "Confirm lineup" }).click();
  await expect(page.getByText(/Lineup saved/)).toBeVisible();
  await context.setOffline(true);
  await page.goto(`/lineup/${fixture.id}?team=${home.id}`);
  await expect(
    page.getByText("Touchline press", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Press from the wing", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByLabel(`On pitch: ${outfield.name}`, { exact: true }),
  ).toHaveAttribute("data-pitch-x", "80");
});

test("a scorer records a final score and optional goalscorers after a scheduled match", async ({
  page,
}) => {
  await ready(page);
  await page
    .getByRole("button", { name: "Settings and scorer sign in" })
    .click();
  await page.getByRole("button", { name: "Try scorer controls" }).click();
  await page.getByRole("button", { name: "Back to Matches" }).click();
  const fixture = seed.matches.find((match) => match.status === "scheduled")!;
  const home = seed.teams.find((team) => team.id === fixture.home_team_id)!;
  const away = seed.teams.find((team) => team.id === fixture.away_team_id)!;
  const player = seed.players.find(
    (item) => item.team_id === home.id && item.position === "FW",
  )!;
  await page
    .getByRole("button", {
      name: `Open ${home.name} versus ${away.name}`,
      exact: true,
    })
    .first()
    .click();
  await page
    .getByRole("button", { name: "Record result", exact: true })
    .click();
  await page.getByRole("textbox", { name: `${home.name} goals` }).fill("2");
  await page.getByRole("textbox", { name: `${away.name} goals` }).fill("1");
  await page.getByRole("button", { name: "Add goalscorers" }).click();
  await page
    .getByRole("combobox", { name: `${home.name} · Additional goal 1` })
    .selectOption(player.id);
  await page.getByRole("button", { name: "Confirm full time" }).click();
  await expect(
    page.getByText(`FT ${player.name}`, { exact: true }),
  ).toBeVisible();
  const operations = (await saved(page)).ops.filter(
    (op: { kind: string }) => op.kind === "match.finish",
  );
  expect(operations).toHaveLength(1);
  expect(operations[0].payload).toMatchObject({
    home_score: 2,
    away_score: 1,
    goals: [
      { team_id: home.id, player_id: player.id },
      { team_id: home.id, player_id: null },
      { team_id: away.id, player_id: null },
    ],
  });
  await page.goto(`/team/${home.id}`);
  await page.getByRole("button", { name: "View match lineups" }).click();
  await page
    .getByRole("button", {
      name: `View lineup versus ${away.name}`,
      exact: true,
    })
    .first()
    .click();
  await expect(
    page.getByRole("region", { name: "Lineup board" }),
  ).toBeVisible();
});

test("registers 15 squad names offline in one queued action and preserves the team slogan", async ({
  page,
  context,
}) => {
  const team = seed.teams[0];
  test.setTimeout(120000);
  await ready(page);
  await page
    .getByRole("button", { name: "Settings and scorer sign in" })
    .click();
  await page.getByRole("button", { name: "Try scorer controls" }).click();
  await context.setOffline(true);
  await page.getByRole("button", { name: "Back to Matches" }).click();
  await page.getByRole("button", { name: "Teams and squads" }).click();
  await page
    .getByRole("button")
    .filter({ has: page.getByText(team.name, { exact: true }) })
    .click();
  await page.getByRole("button", { name: "Edit team", exact: true }).click();
  await page.getByLabel("Team slogan (optional)").fill("One team, one goal");
  await page.getByRole("button", { name: "Save team", exact: true }).click();
  await expect(
    page.getByText("One team, one goal", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Register squad", exact: true })
    .click();
  for (let slot = 1; slot <= 15; slot++) {
    await page
      .getByLabel(`Player ${slot}`, { exact: true })
      .fill(`Trial player ${slot}`);
  }
  await page
    .getByRole("button", { name: "Add 15 players", exact: true })
    .click();
  await expect(
    page.getByText("Squad · 23 players", { exact: true }),
  ).toBeVisible();
  const stored = await saved(page);
  const batches = stored.ops.filter(
    (op: { kind: string }) => op.kind === "squad.add",
  );
  expect(batches).toHaveLength(1);
  expect(batches[0].payload.players).toHaveLength(15);
  await page.reload();
  await expect(
    page.getByText("One team, one goal", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "View Trial player 15", exact: true }),
  ).toBeAttached();
});
test("manifest/icons, offline cold reload, scorer attribution, PNG and PDF exports", async ({
  page,
  context,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "vibrate", {
      value: (pattern: number[]) => {
        document.documentElement.dataset.goalVibration =
          JSON.stringify(pattern);
        return true;
      },
    });
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: async () => {
        const track = {
          getCapabilities: () => ({ torch: true }),
          applyConstraints: async (constraints: {
            advanced: { torch: boolean }[];
          }) => {
            const current = document.documentElement.dataset.goalTorch ?? "";
            document.documentElement.dataset.goalTorch =
              current + (constraints.advanced[0].torch ? "on" : "-off");
          },
          stop: () => {
            const current = Number(
              document.documentElement.dataset.torchStops ?? "0",
            );
            document.documentElement.dataset.torchStops = String(current + 1);
          },
        };
        return { getTracks: () => [track], getVideoTracks: () => [track] };
      },
    });
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await ready(page);
  const manifest = await page.evaluate(async () => {
    const url = (
      document.querySelector("link[rel=manifest]") as HTMLLinkElement
    ).href;
    return (await fetch(url)).json();
  });
  expect(manifest.display).toBe("standalone");
  expect(manifest.start_url).toContain("/");
  expect(manifest.icons.map((i: any) => i.sizes)).toContain("512x512");
  expect(
    await page.locator("link[rel=apple-touch-icon]").getAttribute("href"),
  ).toContain("apple-touch-icon");
  await page
    .getByRole("button", { name: "Settings and scorer sign in" })
    .click();
  await expect(page.getByText(/Offline ready\./)).toBeVisible();
  await page.screenshot({
    path: "artifacts/pwa-install-android.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Back to Matches" }).click();
  await expect(page).toHaveURL("/");
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText("Matchday", { exact: true })).toBeVisible();
  await scorer(page);
  await expect(
    page.getByRole("progressbar", { name: "Time remaining" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Goal alerts", exact: true }).click();
  await page
    .getByRole("button", { name: "Enable goal flashlight", exact: true })
    .click();
  await expect(
    page.getByText("Flashlight enabled for this scoring screen.", {
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Close Goal alerts", exact: true })
    .click();
  await page.getByRole("button", { name: "Goal for Northside FC" }).click();
  await expect(page.locator("html")).toHaveAttribute(
    "data-goal-vibration",
    "[65,45,85]",
  );
  await expect(page.locator("html")).toHaveAttribute(
    "data-goal-torch",
    "on-off",
  );
  await expect(page.locator("html")).toHaveAttribute("data-torch-stops", "2");
  await page
    .getByRole("button", { name: "Tunde A.", exact: true })
    .first()
    .click();
  await page
    .getByRole("button", { name: "Femi A.", exact: true })
    .last()
    .click();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  const before = await saved(page);
  expect(before.ops.filter((o: any) => o.kind === "event.add")).toHaveLength(1);
  await page.reload();
  await expect(page.getByLabel("3", { exact: true })).toHaveCount(1);
  await page.getByRole("button", { name: "Back to Matches" }).click();
  await scorer(page);
  page.on("dialog", (d) => d.accept());
  await page
    .getByRole("button", { name: "Referee whistle · end match" })
    .click();
  await page.getByRole("button", { name: "Confirm full time" }).click();
  await expect(page.getByText("Match report", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Pick Player of the Match" }).click();
  await page.getByRole("button", { name: "Tunde A.", exact: true }).click();
  await page
    .getByRole("button", { name: "Prepare result image", exact: true })
    .click();
  const image = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save image", exact: true }).click();
  await (await image).saveAs("artifacts/pwa-result.png");
  await page.getByRole("button", { name: "Export PDF", exact: true }).click();
  const pdf = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF", exact: true }).click();
  const result = await pdf;
  expect(result.suggestedFilename()).toBe("pitchside-match-report.pdf");
  await result.saveAs("artifacts/pwa-result.pdf");
  await page.screenshot({
    path: "artifacts/pwa-report-offline.png",
    fullPage: true,
  });
  await context.setOffline(false);
  expect(errors).toEqual([]);
});
test("two PWA tabs keep both offline actions", async ({ page, context }) => {
  await ready(page);
  const second = await context.newPage();
  await ready(second);
  await scorer(page);
  await scorer(second);
  await context.setOffline(true);
  await Promise.all([
    page.getByRole("button", { name: "Goal for Northside FC" }).click(),
    second.getByRole("button", { name: "Goal for Northside FC" }).click(),
  ]);
  await Promise.all([
    page.getByRole("button", { name: "Done", exact: true }).click(),
    second.getByRole("button", { name: "Done", exact: true }).click(),
  ]);
  await expect
    .poll(
      async () =>
        (await saved(page)).ops.filter((o: any) => o.kind === "event.add")
          .length,
    )
    .toBe(2);
  await second.close();
  await page.reload();
  await expect(page.getByLabel("4", { exact: true })).toHaveCount(1);
  await context.setOffline(false);
});
test("API failures and sign-in URLs are never cached as successful data", async ({
  page,
  context,
}) => {
  await ready(page);
  expect(
    await page.evaluate(
      async () => (await fetch("/api/not-a-real-endpoint")).status,
    ),
  ).toBe(404);
  await page.goto("/auth/callback?code=not-a-real-code");
  await context.setOffline(true);
  expect(
    await page.evaluate(async () => {
      try {
        await fetch("/api/not-a-real-endpoint");
        return false;
      } catch {
        return true;
      }
    }),
  ).toBe(true);
  const cached = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys())
      for (const req of await (await caches.open(name)).keys())
        urls.push(req.url);
    return urls;
  });
  expect(
    cached.some(
      (url) =>
        url.includes("/api/") ||
        url.includes("?code=") ||
        url.includes("supabase"),
    ),
  ).toBe(false);
  await context.setOffline(false);
});
test("iPhone installation instructions and installed-mode state", async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1",
  });
  const page = await context.newPage();
  await ready(page);
  await page
    .getByRole("button", { name: "Settings and scorer sign in" })
    .click();
  await page
    .getByRole("button", { name: "Install Pitchside", exact: true })
    .click();
  await expect(page.getByText("1. Open this link in Safari.")).toBeVisible();
  await expect
    .poll(async () => {
      const box = await page
        .getByRole("button", { name: "Got it", exact: true })
        .boundingBox();
      return box ? Math.round(box.y + box.height) : 9999;
    })
    .toBeLessThanOrEqual(844);
  await page.screenshot({ path: "artifacts/pwa-install-iphone.png" });
  await page.getByRole("button", { name: "Got it", exact: true }).click();
  await context.close();
});
test("a waiting app update is explicit and keeps the durable queue across reload", async ({
  page,
}) => {
  await ready(page);
  await scorer(page);
  await page.getByRole("button", { name: "Goal for Northside FC" }).click();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  const count = (await saved(page)).ops.length;
  const path = "artifacts/pwa-host/sw.js",
    original = await readFile(path, "utf8");
  try {
    await writeFile(path, original + "\n// isolated upgrade test\n");
    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration("/");
      await registration!.update();
    });
    await expect(
      page.getByRole("button", { name: "Update app", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Update app", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Update app", exact: true }),
    ).toHaveCount(0);
    await expect(page.getByLabel("3", { exact: true })).toHaveCount(1);
    expect((await saved(page)).ops.length).toBe(count);
  } finally {
    await writeFile(path, original);
  }
});

test("voice scoring sends nothing from a cancelled noisy recording and saves a reviewed goal once", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const constraints: MediaStreamConstraints[] = [];
    const captured: MediaStreamTrack[] = [];
    Object.defineProperty(window, "__pitchsideVoiceFixture", {
      value: { constraints, captured },
    });
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true,
      value: async (opts: MediaStreamConstraints) => {
        constraints.push(opts);
        const context = new AudioContext();
        const oscillator = context.createOscillator();
        const noise = context.createMediaStreamDestination();
        oscillator.connect(noise);
        oscillator.start();
        const [track] = noise.stream.getAudioTracks();
        captured.push(track);
        const stop = track.stop.bind(track);
        track.stop = () => {
          stop();
          oscillator.stop();
          void context.close();
        };
        return noise.stream;
      },
    });
  });
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/pitchside-assist"))
      requests.push(request.url());
  });
  await ready(page);
  await scorer(page);
  await page
    .getByRole("button", { name: "Voice scoring", exact: true })
    .click();
  await page.getByRole("button", { name: "Record voice command" }).click();
  await expect(
    page.getByRole("button", { name: "Stop recording" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close Voice scoring" }).click();
  const state = await page.evaluate(() => {
    const fixture = (
      window as unknown as {
        __pitchsideVoiceFixture: {
          constraints: MediaStreamConstraints[];
          captured: MediaStreamTrack[];
        };
      }
    ).__pitchsideVoiceFixture;
    return {
      request: fixture.constraints[0],
      tracks: fixture.captured.map((track) => track.readyState),
    };
  });
  expect(state.request.audio).toMatchObject({
    noiseSuppression: true,
    echoCancellation: true,
    autoGainControl: true,
  });
  expect(state.tracks).toEqual(["ended"]);
  expect(requests).toEqual([]);
  expect((await saved(page))?.ops?.length ?? 0).toBe(0);

  await page
    .getByRole("button", { name: "Voice scoring", exact: true })
    .click();
  await page
    .getByLabel("Voice command or transcript")
    .fill("Goal for home, 18th minute");
  await page.getByRole("button", { name: "Read command" }).click();
  await expect(page.getByLabel("Goal minute")).toHaveValue("18");
  await expect(
    page.getByRole("button", { name: "Confirm voice goal" }),
  ).toBeVisible();
  expect((await saved(page))?.ops?.length ?? 0).toBe(0);
  await page.getByRole("button", { name: "Confirm voice goal" }).click();
  const ops = (await saved(page)).ops;
  expect(ops).toHaveLength(1);
  expect(ops[0]).toMatchObject({
    kind: "event.add",
    payload: { type: "goal", minute: 18 },
  });
});
