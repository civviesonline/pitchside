import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import seed from "../../src/data/seed.json";

const backend = "https://pitchside-browser-fixture.supabase.co";
const owner = {
  id: "097a4201-2963-458a-bf6e-41efd7b1491b",
  aud: "authenticated",
  email: "organizer@example.invalid",
};
const sample = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=",
  "base64",
);
const image = (index: number) => ({
  name: `photo-${index}.png`,
  mimeType: "image/png",
  buffer: sample,
});

function testSession() {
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
  return {
    access_token: token,
    refresh_token: "browser-fixture",
    user: owner,
    expires_at: expires,
    expires_in: 3600,
    token_type: "bearer",
  };
}

async function signInTestAdmin(page: Page) {
  await page.addInitScript(
    (value) =>
      localStorage.setItem("sb-pitchside-browser-fixture-auth-token", value),
    JSON.stringify(testSession()),
  );
}

test("host recovers from an expired link, signs in and creates a first tournament", async ({
  page,
  context,
  baseURL,
}) => {
  const session = testSession();
  const name = "Sunday Founders Cup";
  let tournament: typeof seed.tournament | undefined;
  await context.routeWebSocket(
    `${backend.replace("https", "wss")}/**`,
    (socket) => socket.close(),
  );
  await context.route(`${backend}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "*",
      "access-control-allow-methods": "GET,POST,OPTIONS",
    };
    const json = (data: unknown) => route.fulfill({ headers, json: data });
    if (request.method() === "OPTIONS")
      return route.fulfill({ status: 204, headers });
    if (url.pathname === "/auth/v1/otp") {
      expect(url.searchParams.get("redirect_to")).toBe(
        `${baseURL}/auth/callback`,
      );
      expect(request.postDataJSON()).toMatchObject({
        email: owner.email,
        code_challenge: expect.any(String),
      });
      return json({});
    }
    if (url.pathname === "/auth/v1/token") {
      expect(url.searchParams.get("grant_type")).toBe("pkce");
      expect(request.postDataJSON()).toMatchObject({
        auth_code: "fresh-fixture-code",
        code_verifier: expect.any(String),
      });
      return json(session);
    }
    if (url.pathname === "/auth/v1/user") return json(owner);
    if (url.pathname === "/rest/v1/rpc/create_tournament") {
      expect(request.headers().authorization).toBe(
        `Bearer ${session.access_token}`,
      );
      const params = request.postDataJSON();
      expect(params).toMatchObject({ p_name: name, p_id: expect.any(String) });
      tournament = {
        ...seed.tournament,
        name,
        id: params.p_id,
        season: params.p_season,
      };
      return json(tournament.id);
    }
    if (url.pathname === "/rest/v1/tournament_members")
      return json(tournament ? { role: "admin" } : null);
    if (url.pathname === "/rest/v1/tournaments")
      return json(
        !tournament
          ? []
          : url.searchParams.has("id")
            ? tournament
            : [tournament],
      );
    if (url.pathname === "/rest/v1/rpc/read_tournament")
      return json({
        tournament,
        teams: [],
        players: [],
        matches: [],
        events: [],
        lineups: [],
        potm: [],
        weeklyTeams: [],
        audit: [],
        server_time: new Date().toISOString(),
      });
    return json([]);
  });

  await page.goto("/auth/callback#error=access_denied&error_code=otp_expired");
  await expect(page.getByText("Sign-in needs a fresh email")).toBeVisible();
  await page.getByRole("button", { name: "Back to sign-in" }).click();
  await expect(page.getByText(/That sign-in link has expired/)).toBeVisible();
  await page.getByRole("textbox", { name: "Email address" }).fill(owner.email);
  await page.getByRole("button", { name: "Send sign-in email" }).click();
  await expect(page.getByText(/Open the newest sign-in link/)).toBeVisible();
  await page.goto("/auth/callback?code=fresh-fixture-code");
  await expect(page.getByText("You’re signed in.")).toBeVisible();
  await expect(page).toHaveURL("/auth/callback");
  await page.getByRole("button", { name: "Continue to settings" }).click();
  await page
    .getByRole("textbox", { name: "Tournament name", exact: true })
    .fill(name);
  await page.getByRole("button", { name: "Create tournament" }).click();
  await expect(page).toHaveURL("/teams");
  await page.goto("/settings");
  await expect(page.getByText("Signed in · admin")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Rename tournament" }),
  ).toBeVisible();
});

test("admin renames an ongoing tournament and its viewer sees the new name live", async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  const renamed = "Boxing Day Cup";
  const alternate = {
    ...seed.tournament,
    id: "9157462e-4700-46b2-88dc-550226e9b82e",
    name: "Northside Shield",
  };
  const match = seed.matches.find((item) => item.status === "live")!;
  const alternateMatch = {
    ...match,
    id: "47ebeced-3cff-4e59-9e97-f8ce138ed8cd",
    tournament_id: alternate.id,
  };
  let tournament = { ...seed.tournament };
  let notifyViewer: (() => void) | undefined;
  async function mockBackend(session: typeof context, admin: boolean) {
    await session.routeWebSocket(
      "wss://pitchside-browser-fixture.supabase.co/**",
      (socket) => {
        socket.onMessage((raw) => {
          if (typeof raw !== "string") return;
          const [join, ref, topic, event, payload] = JSON.parse(raw);
          if (event === "phx_join") {
            const bindings = (
              payload.config.postgres_changes as {
                table: string;
                filter?: string;
              }[]
            ).map((binding, index) => ({ ...binding, id: index + 1 }));
            const renameBinding = bindings.find(
              (binding) =>
                binding.table === "tournaments" &&
                binding.filter === `id=eq.${tournament.id}`,
            );
            socket.send(
              JSON.stringify([
                join,
                ref,
                topic,
                "phx_reply",
                { status: "ok", response: { postgres_changes: bindings } },
              ]),
            );
            if (!admin && renameBinding) {
              notifyViewer = () => {
                socket.send(
                  JSON.stringify([
                    join,
                    null,
                    topic,
                    "postgres_changes",
                    {
                      ids: [renameBinding.id],
                      data: {
                        schema: "public",
                        table: "tournaments",
                        type: "UPDATE",
                        record: tournament,
                        old_record: { id: tournament.id },
                        columns: [],
                        commit_timestamp: new Date().toISOString(),
                      },
                    },
                  ]),
                );
              };
            }
          } else if (event === "heartbeat" || event === "phx_leave") {
            socket.send(
              JSON.stringify([
                join,
                ref,
                topic,
                "phx_reply",
                { status: "ok", response: {} },
              ]),
            );
          }
        });
      },
    );
    await session.route(`${backend}/**`, async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const headers = {
        "access-control-allow-origin": "*",
        "access-control-allow-headers": "*",
        "access-control-allow-methods": "GET,POST,OPTIONS",
      };
      const json = (data: unknown) => route.fulfill({ headers, json: data });
      if (request.method() === "OPTIONS")
        return route.fulfill({ status: 204, headers });
      if (url.pathname === "/rest/v1/tournaments")
        return json(
          url.searchParams.has("limit")
            ? [tournament]
            : [tournament, alternate],
        );
      if (url.pathname === "/auth/v1/user") return json(owner);
      if (url.pathname === "/rest/v1/matches") {
        const id = url.searchParams.get("id");
        if (id === `eq.${alternateMatch.id}`)
          return json([{ tournaments: alternate }]);
        if (seed.matches.some((item) => id === `eq.${item.id}`))
          return json([{ tournaments: tournament }]);
        return json([]);
      }
      if (url.pathname === "/rest/v1/tournament_members")
        return json(admin ? { role: "admin" } : null);
      if (url.pathname === "/rest/v1/rpc/read_tournament") {
        const viewingAlternate = request.postDataJSON().p_id === alternate.id;
        return json({
          ...seed,
          tournament: viewingAlternate ? alternate : tournament,
          matches: viewingAlternate ? [alternateMatch] : seed.matches,
          audit: [],
          server_time: new Date().toISOString(),
        });
      }
      if (url.pathname === "/rest/v1/rpc/rename_tournament" && admin) {
        expect(request.postDataJSON()).toEqual({
          p_tournament: seed.tournament.id,
          p_name: renamed,
        });
        tournament = { ...tournament, name: renamed };
        notifyViewer?.();
        return json(renamed);
      }
      return json([]);
    });
  }

  const viewerContext = await browser.newContext({
    baseURL,
    viewport: { width: 393, height: 852 },
  });
  try {
    await mockBackend(context, true);
    await mockBackend(viewerContext, false);
    await signInTestAdmin(page);
    const viewer = await viewerContext.newPage();
    await viewer.goto("/settings");
    await expect(
      viewer.getByText(seed.tournament.name, { exact: true }),
    ).toBeVisible();
    await expect(
      viewer.getByRole("button", { name: "Rename tournament" }),
    ).toHaveCount(0);

    await viewer.goto("/");
    await expect(
      viewer.getByText(seed.tournament.name, { exact: true }),
    ).toBeVisible();
    await viewer.getByRole("button", { name: "Skip intro" }).click();
    await viewer.getByRole("button", { name: "Follow a tournament" }).click();
    await viewer
      .getByRole("button", { name: `Follow ${alternate.name}` })
      .click();
    await expect(viewer.getByRole("dialog")).toBeHidden();
    await expect(
      viewer.getByText(alternate.name, { exact: true }),
    ).toBeVisible();
    await viewer.getByRole("button", { name: "Follow a tournament" }).click();
    await viewer
      .getByRole("button", { name: `Follow ${seed.tournament.name}` })
      .click();
    await expect(viewer.getByRole("dialog")).toBeHidden();
    await expect(
      viewer.getByText(seed.tournament.name, { exact: true }),
    ).toBeVisible();

    await viewer.goto(`/match/${alternateMatch.id}`);
    await expect(
      viewer.getByText(alternate.name, { exact: true }),
    ).toBeVisible();
    notifyViewer = undefined;
    await viewer.goto(`/match/${match.id}`);
    await expect(
      viewer.getByText(seed.tournament.name, { exact: true }),
    ).toBeVisible();
    await expect.poll(() => Boolean(notifyViewer)).toBe(true);

    await page.goto("/settings");
    await page.getByRole("button", { name: "Rename tournament" }).click();
    const name = page.getByRole("textbox", { name: "New tournament name" });
    await expect(name).toHaveValue(seed.tournament.name);
    await name.fill(`  ${renamed}  `);
    await page.getByRole("button", { name: "Save tournament name" }).click();
    await expect(page.getByText("Tournament name saved.")).toBeVisible();
    await expect(viewer.getByText(renamed, { exact: true })).toBeVisible();
    await expect(viewer).toHaveURL(`/match/${match.id}`);

    const finished = seed.matches.find((item) => item.status === "finished")!;
    await viewer.goto(`/report/${finished.id}`);
    await expect(
      viewer.getByText(renamed, { exact: true }).first(),
    ).toBeVisible();
  } finally {
    await viewerContext.close();
  }
});

test("captain submits a private squad and organizer approves the team and crest", async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  const token = "ab".repeat(32);
  const newTeam = {
    id: "ab8b06b0-d691-4d21-bc35-b9f6fffdb36d",
    tournament_id: seed.tournament.id,
    name: "Captain Athletic",
    short_code: "CAP",
    crest_color: "#327561",
    registration_crest: true,
    slogan: "Show up together",
  };
  let status = "missing";
  let label: string | null = null;
  let crest: string | null = null;
  let players: string[] = [];
  async function mockBackend(session: typeof context, admin: boolean) {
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
        "access-control-allow-methods": "GET,POST,OPTIONS",
      };
      const json = (data: unknown) => route.fulfill({ headers, json: data });
      if (request.method() === "OPTIONS")
        return route.fulfill({ status: 204, headers });
      if (path === "/rest/v1/tournaments") return json([seed.tournament]);
      if (path === "/auth/v1/user") return json(owner);
      if (path === "/rest/v1/tournament_members")
        return json(admin ? { role: "admin" } : null);
      if (path === "/rest/v1/rpc/read_tournament")
        return json({
          ...seed,
          audit: [],
          server_time: new Date().toISOString(),
          teams: status === "approved" ? [...seed.teams, newTeam] : seed.teams,
        });
      if (path === "/rest/v1/rpc/read_pitchside_media") return json([]);
      if (path === "/rest/v1/rpc/read_registration_crest")
        return json(status === "approved" ? crest : null);
      if (path === "/rest/v1/rpc/create_team_registration_link" && admin) {
        status = "open";
        return json(token);
      }
      if (
        path === "/rest/v1/rpc/team_registration_info" &&
        request.postDataJSON().p_token === token
      )
        return json({ tournament: seed.tournament.name, status });
      if (path === "/rest/v1/rpc/submit_team_registration" && !admin) {
        const draft = request.postDataJSON();
        expect(draft).toMatchObject({
          p_token: token,
          p_name: newTeam.name,
          p_code: newTeam.short_code,
          p_slogan: newTeam.slogan,
        });
        expect(draft.p_players).toHaveLength(15);
        expect(draft.p_crest_base64).toMatch(/^iVBORw0KGgo/);
        players = draft.p_players;
        crest = draft.p_crest_base64;
        status = "pending";
        return json(null);
      }
      if (path === "/rest/v1/rpc/list_team_registrations" && admin) {
        if (status === "missing" || status === "approved") return json([]);
        return json([
          {
            id: "captain-invite",
            status,
            label,
            created_at: new Date().toISOString(),
            expires_at: new Date(Date.now() + 3600000).toISOString(),
            team_name: newTeam.name,
            short_code: newTeam.short_code,
            slogan: newTeam.slogan,
            players,
            has_crest: !!crest,
          },
        ]);
      }
      if (path === "/rest/v1/rpc/edit_registration_link" && admin) {
        const edit = request.postDataJSON();
        expect(edit.p_days).toBe(21);
        label = edit.p_label;
        return json(null);
      }
      if (path === "/rest/v1/rpc/edit_team_registration" && admin) {
        const edit = request.postDataJSON();
        expect(edit.p_players).toHaveLength(15);
        expect(edit.p_change_crest).toBe(false);
        newTeam.slogan = edit.p_slogan;
        return json(null);
      }
      if (path === "/rest/v1/rpc/review_registration_crest" && admin)
        return json(crest);
      if (path === "/rest/v1/rpc/review_team_registration" && admin) {
        expect(request.postDataJSON().p_decision).toBe("approve");
        status = "approved";
        return json(newTeam.id);
      }
      return route.fulfill({
        status: 404,
        headers,
        json: { message: "Unexpected fixture route" },
      });
    });
  }

  await mockBackend(context, true);
  await signInTestAdmin(page);
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "share", {
      value: async (data: ShareData) => {
        document.documentElement.dataset.sharedText = data.text;
      },
    }),
  );
  await page.goto("/teams", { waitUntil: "domcontentloaded" });
  await page
    .getByRole("button", { name: "Team registrations", exact: true })
    .click();
  await page.getByRole("button", { name: "Create captain link" }).click();
  await page.getByRole("button", { name: "Edit link", exact: true }).click();
  await page
    .getByLabel("Link label (optional)", { exact: true })
    .fill("Captain Athletic invite");
  await page
    .getByLabel("Days until expiry (optional)", { exact: true })
    .fill("21");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(
    page.getByText("Captain Athletic invite", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Share captain link" }).click();
  const text = await page.locator("html").getAttribute("data-shared-text");
  expect(text).toContain(`${baseURL}/register/${token}`);

  const captain = await browser.newContext({
    baseURL,
    hasTouch: true,
    isMobile: true,
    viewport: { width: 393, height: 852 },
  });
  try {
    await mockBackend(captain, false);
    const form = await captain.newPage();
    await form.goto(`/register/${token}`, { waitUntil: "domcontentloaded" });
    await form.getByLabel("Team name", { exact: true }).fill(newTeam.name);
    await form
      .getByLabel("Short code (1–5 letters or numbers)", { exact: true })
      .fill("cap");
    await form
      .getByLabel("Team slogan (optional)", { exact: true })
      .fill(newTeam.slogan);
    await form.locator('input[type="file"]').setInputFiles(image(1));
    await expect(
      form.getByLabel("Team crest preview", { exact: true }),
    ).toBeVisible();
    for (let group = 0; group < 2; group++)
      await form.getByRole("button", { name: "Add more player slots" }).click();
    for (let slot = 1; slot <= 15; slot++)
      await form
        .getByLabel(`Player ${slot}`, { exact: true })
        .fill(`Trial player ${slot}`);
    await form.getByRole("button", { name: "Submit for approval" }).click();
    await expect(
      form.getByText("Team submitted", { exact: true }),
    ).toBeVisible();
    const viewer = await captain.newPage();
    await viewer.goto("/teams", { waitUntil: "domcontentloaded" });
    await expect(
      viewer.getByText(seed.teams[0].name, { exact: true }),
    ).toBeVisible();
    await expect(viewer.getByText(newTeam.name, { exact: true })).toHaveCount(
      0,
    );
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Review squad" }).click();
    await expect(
      page.getByLabel("Submitted crest", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("15. Trial player 15", { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Edit submission", exact: true })
      .click();
    await page
      .getByLabel("Team slogan (optional)", { exact: true })
      .fill("Corrected by admin");
    await page
      .getByRole("button", { name: "Save changes", exact: true })
      .click();
    await expect(
      page.getByText("Corrected by admin", { exact: true }),
    ).toBeVisible();
    page.once("dialog", (dialog) => dialog.accept());
    await page
      .getByRole("button", { name: "Approve team", exact: true })
      .click();
    await expect(
      page.getByText(`${newTeam.name} approved and added to Teams.`, {
        exact: true,
      }),
    ).toBeVisible();
    await viewer.reload({ waitUntil: "domcontentloaded" });
    await expect(viewer.getByText(newTeam.name, { exact: true })).toBeVisible();
    await expect(
      viewer.getByLabel(`${newTeam.name} crest`, { exact: true }),
    ).toBeVisible();
  } finally {
    await captain.close();
  }
});

test("uploads live match photos and carries them into the viewer gallery and photo book", async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  const uploaded = new Map<string, { path: string; updated_at: string }>();
  const uploadRequests: { path: string; bytes: number }[] = [];
  const snapshot = {
    ...seed,
    matches: seed.matches.map((entry) => ({ ...entry })),
    audit: [],
    server_time: new Date().toISOString(),
  };
  const team = seed.teams[0];
  const player = seed.players.find((entry) => entry.team_id === team.id)!;
  const match = snapshot.matches.find((entry) => entry.status === "live")!;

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
      if (path === "/rest/v1/rpc/apply_operation") {
        const operation = request.postDataJSON();
        expect(operation.p_kind).toBe("match.patch");
        expect(operation.p_payload).toMatchObject({
          id: match.id,
          status: "finished",
        });
        Object.assign(match, operation.p_payload);
        return json({ id: operation.p_id });
      }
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
  await signInTestAdmin(page);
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

  await page.goto(`/match/${match.id}`);
  await page.getByRole("button", { name: "Open live match photos" }).click();
  await expect(
    page.getByText("Live match photos", { exact: true }),
  ).toBeVisible();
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
  await page
    .getByRole("button", { name: "Close Live match photos", exact: true })
    .click();

  page.once("dialog", (dialog) => dialog.accept());
  await page
    .getByRole("button", { name: "Referee whistle · end match" })
    .click();
  await expect(
    page.getByText("Full-time summary", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Match photo 1 of 7", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", {
      name: "Export photo book PDF · include match photos",
    })
    .click();
  const download = page.waitForEvent("download", { timeout: 20_000 });
  await page.getByRole("button", { name: "Download PDF", exact: true }).click();
  const book = await download;
  expect(book.suggestedFilename()).toBe("pitchside-photo-book.pdf");
  expect((await readFile((await book.path())!)).toString("latin1")).toContain(
    "Match photos | 7 of 7",
  );
  await page
    .getByRole("button", { name: "Close Your PDF is ready", exact: true })
    .click();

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
