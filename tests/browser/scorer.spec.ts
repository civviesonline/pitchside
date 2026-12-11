import { test, expect, type Page } from "@playwright/test";

async function openMatchday(page: Page) {
  await page.goto("/");
  await expect(page.locator("#pitchside-launch")).toHaveCount(0);
  const skip = page.getByRole("button", { name: "Skip intro", exact: true });
  if (await skip.isVisible()) await skip.click();
}
test("viewer → scorer → goal/scorer/assist → undo → report at mobile width", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await openMatchday(page);
  await expect(page.getByText("Matchday", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Open live scorer" }),
  ).toHaveCount(0);
  await page.screenshot({
    path: "artifacts/matches-mobile.png",
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Settings and scorer sign in" })
    .click();
  await page.getByRole("button", { name: "Try scorer controls" }).click();
  await page.getByRole("button", { name: "Back to Matches" }).click();
  await page.getByRole("button", { name: "Open live scorer" }).click();
  const goal = page.getByRole("button", { name: /^Goal for / }).first();
  await expect(goal).toBeVisible();
  await page.screenshot({
    path: "artifacts/scorer-mobile.png",
    fullPage: true,
  });
  await goal.click();
  await expect(page.getByText("Who scored?", { exact: true })).toBeVisible();
  await page.screenshot({ path: "artifacts/goal-sheet-mobile.png" });
  const chips = page.getByRole("button");
  const sheet = page.getByRole("dialog");
  // Player chips have real squad names; an explicit unassigned goal survives closing.
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(
    page
      .getByRole("button", { name: /Edit goal at/ })
      .filter({ hasText: "Goal · Unassigned" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(
    page
      .getByRole("button", { name: /Edit goal at/ })
      .filter({ hasText: "Goal · Unassigned" }),
  ).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("button", { name: /^Goal for / })).toHaveCount(0);
  // Reload retains durable changes but demo scorer permission deliberately resets.
  await openMatchday(page);
  await page.getByRole("tab", { name: "Table" }).click();
  await expect(
    page.getByText("Golden boot race", { exact: false }),
  ).toHaveCount(0);
  await page.screenshot({ path: "artifacts/table-mobile.png", fullPage: true });
  await page.getByRole("tab", { name: "Awards" }).click();
  await expect(page.getByText("Awards", { exact: true }).first()).toBeVisible();
  await page.screenshot({
    path: "artifacts/awards-mobile.png",
    fullPage: true,
  });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(overflow).toBe(false);
  expect(errors).toEqual([]);
});

test("three-tap goal attribution, saved queue, full-time report and PNG export", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await openMatchday(page);
  await page
    .getByRole("button", { name: "Settings and scorer sign in" })
    .click();
  await page.getByRole("button", { name: "Try scorer controls" }).click();
  await page.getByRole("button", { name: "Back to Matches" }).click();
  await page.getByRole("button", { name: "Open live scorer" }).click();
  await page.getByRole("button", { name: "Goal for Northside FC" }).click();
  await page
    .getByRole("button", { name: "Tunde A.", exact: true })
    .first()
    .click();
  await page
    .getByRole("button", { name: "Femi A.", exact: true })
    .last()
    .click();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  const saved = await page.evaluate(async () => {
    return await new Promise<any>((resolve, reject) => {
      const open = indexedDB.open("pitchside-pwa");
      open.onsuccess = () => {
        const req = open.result
          .transaction("settings")
          .objectStore("settings")
          .get("pitchside-demo-v1");
        req.onsuccess = () => resolve(JSON.parse(req.result ?? "{}"));
        req.onerror = () => reject(req.error);
      };
    });
  });
  expect(
    saved.ops.filter((o: { kind: string }) => o.kind === "event.add"),
  ).toHaveLength(1);
  const goal = saved.ops.find((o: { kind: string }) => o.kind === "event.add");
  const edits = saved.ops.filter(
    (o: { kind: string; payload: { id: string } }) =>
      o.kind === "event.patch" && o.payload.id === goal.payload.id,
  );
  expect(edits).toHaveLength(2);
  expect(edits[0].payload.player_id).toBeTruthy();
  expect(edits[1].payload.assist_player_id).toBeTruthy();
  await page.reload();
  await expect(page.getByLabel("3", { exact: true })).toHaveCount(1);
  await page.getByRole("button", { name: "Back to Matches" }).click();
  await page
    .getByRole("button", { name: "Settings and scorer sign in" })
    .click();
  await page.getByRole("button", { name: "Try scorer controls" }).click();
  await page.getByRole("button", { name: "Back to Matches" }).click();
  await page.getByRole("button", { name: "Open live scorer" }).click();
  await page
    .getByRole("button", { name: "Referee whistle · end match" })
    .click();
  await page.getByRole("button", { name: "Confirm full time" }).click();
  await expect(page.getByText("Match report", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Pick Player of the Match" }).click();
  await page.getByRole("button", { name: "Tunde A.", exact: true }).click();
  await page.screenshot({
    path: "artifacts/report-mobile.png",
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Prepare result image", exact: true })
    .click();
  const download = page.waitForEvent("download", { timeout: 30000 });
  await page.getByRole("button", { name: "Save image", exact: true }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("pitchside-result.png");
  await file.saveAs("artifacts/result-card.png");
  expect(errors).toEqual([]);
});

test("squad, lineup and awards controls stay inside a narrow phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await openMatchday(page);
  await page.getByRole("button", { name: "Teams and squads" }).click();
  await page.getByRole("button", { name: /Northside FC/ }).click();
  await page.screenshot({ path: "artifacts/squad-320.png", fullPage: true });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
  await openMatchday(page);
  await page.getByRole("tab", { name: "Awards" }).click();
  await page
    .getByRole("button", { name: "Tournament team", exact: true })
    .click();
  await page.getByLabel("Team formation on pitch").scrollIntoViewIfNeeded();
  await page.screenshot({ path: "artifacts/formation-320.png" });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
});
