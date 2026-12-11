import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import seed from "../../src/data/seed.json";
import type {
  Competition,
  Match,
  Snapshot,
  TournamentDetails,
} from "../../src/domain/types";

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
  let tournament:
    (typeof seed.tournament & { details?: TournamentDetails }) | undefined;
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
    if (url.pathname === "/rest/v1/rpc/save_tournament_profile") {
      expect(request.headers().authorization).toBe(
        `Bearer ${session.access_token}`,
      );
      const params = request.postDataJSON();
      expect(params).toMatchObject({
        p_id: expect.any(String),
        p_create: expect.any(Boolean),
        p_profile: {
          name,
          venue: params.p_create ? "Community Arena" : "Riverside Ground",
          team_target: 8,
          players_per_side: 11,
        },
      });
      tournament = {
        ...seed.tournament,
        name,
        id: params.p_id,
        season: params.p_profile.season,
        details: {
          venue: params.p_profile.venue,
          team_target: 8,
          players_per_side: 11,
          rules: params.p_profile.rules,
        },
      };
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
  await page.getByRole("button", { name: "Create tournament" }).click();
  await page
    .getByRole("textbox", { name: "Tournament name", exact: true })
    .fill(name);
  await page
    .getByRole("textbox", { name: "Venue", exact: true })
    .fill("Community Arena");
  await page
    .getByRole("textbox", { name: "Planned teams", exact: true })
    .fill("8");
  await page
    .getByRole("textbox", { name: "Competition rules", exact: true })
    .fill("Rolling substitutions");
  await page
    .getByRole("button", { name: "11-a-side · 10 + GK", exact: true })
    .click();
  await page.getByRole("button", { name: "Create tournament" }).click();
  await expect(page).toHaveURL("/tournament");
  await expect(page.getByText(/Community Arena/)).toBeVisible();
  await expect(
    page.getByText(/11 per side including goalkeeper/),
  ).toBeVisible();
  await expect(page.getByText("Rolling substitutions")).toBeVisible();
  await page.getByRole("button", { name: "Edit tournament profile" }).click();
  await page
    .getByRole("textbox", { name: "Venue", exact: true })
    .fill("Riverside Ground");
  await page.getByRole("button", { name: "Save tournament profile" }).click();
  await expect(page.getByText(/Riverside Ground/)).toBeVisible();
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
  const lineup = seed.lineups.find(
    (entry) => entry.player_id === player.id && entry.role === "starter",
  )!;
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
        expect(operation.p_kind).toBe("match.finish");
        expect(operation.p_payload).toMatchObject({
          id: match.id,
          manual_only: false,
        });
        Object.assign(match, {
          status: "finished",
          period: 3,
          timer_state: "ended",
        });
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
      if (path === "/rest/v1/rpc/read_team_portraits") {
        const args = request.postDataJSON();
        expect(args).toMatchObject({
          p_tournament: seed.tournament.id,
          p_team: team.id,
        });
        const portrait = uploaded.get(
          `${seed.tournament.id}/player/${player.id}/photo.jpg`,
        );
        return json(portrait ? [{ ...portrait, player_id: player.id }] : []);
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

  const voicePayloads: { kind: string; tournament: string; audio: string }[] =
    [];
  await page.route("**/api/pitchside-assist", async (route) => {
    const data = route.request().postDataJSON();
    voicePayloads.push(data);
    return route.fulfill({ json: { text: "Goal for home, 19th minute" } });
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true,
      value: async () => {
        const context = new AudioContext();
        const oscillator = context.createOscillator();
        const destination = context.createMediaStreamDestination();
        oscillator.connect(destination);
        oscillator.start();
        const [track] = destination.stream.getAudioTracks();
        const stop = track.stop.bind(track);
        track.stop = () => {
          stop();
          oscillator.stop();
          void context.close();
        };
        return destination.stream;
      },
    });
  });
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
    page.getByRole("button", { name: "Add portrait", exact: true }),
  ).toBeEnabled();
  await page.locator('input[type="file"]').setInputFiles(image(2));
  await expect(
    page.getByText("Portrait saved.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByLabel(`${player.name} portrait`, { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Replace portrait", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Remove portrait", exact: true }),
  ).toBeVisible();

  await page.goto(`/lineup/${lineup.match_id}?team=${team.id}`);
  const portraitOnPitch = page
    .getByLabel(`On pitch: ${player.name}`, { exact: true })
    .getByAltText(`${player.name} portrait`, { exact: true });
  await expect(portraitOnPitch).toBeVisible();
  await expect
    .poll(() =>
      portraitOnPitch.evaluate(
        (image) => (image as HTMLImageElement).naturalWidth,
      ),
    )
    .toBeGreaterThan(0);

  await page.goto(`/match/${match.id}`);
  await page
    .getByRole("button", { name: "Voice scoring", exact: true })
    .click();
  await page.getByRole("button", { name: "Record voice command" }).click();
  const stopVoice = page.getByRole("button", { name: "Stop recording" });
  await expect(stopVoice).toBeVisible();
  // The scorer speaks for a moment before stopping the recording.
  await page.waitForTimeout(500);
  await stopVoice.click();
  await expect(page.getByLabel("Voice command or transcript")).toHaveValue(
    "Goal for home, 19th minute",
  );
  await expect(page.getByLabel("Goal minute")).toHaveValue("19");
  expect(voicePayloads).toHaveLength(1);
  expect(voicePayloads[0]).toMatchObject({
    kind: "transcribe",
    tournament: snapshot.tournament.id,
  });
  expect(Buffer.from(voicePayloads[0].audio, "base64").length).toBeGreaterThan(
    200,
  );
  await page.getByRole("button", { name: "Close Voice scoring" }).click();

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

  await page
    .getByRole("button", { name: "Referee whistle · end match" })
    .click();
  await page.getByRole("button", { name: "Confirm full time" }).click();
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

  await page.getByRole("button", { name: "Customize photo book" }).click();
  const editor = page
    .getByRole("dialog")
    .filter({ hasText: "Customize photo book" });
  await editor.getByLabel("Caption for photo 2").fill("Saturday Cup cover");
  await editor
    .getByRole("button", { name: "Cover", exact: true })
    .nth(1)
    .click();
  await editor
    .getByRole("button", { name: "Included", exact: true })
    .last()
    .click();
  await page.evaluate(() =>
    Object.defineProperty(navigator, "canShare", {
      value: () => false,
      configurable: true,
    }),
  );
  const customDownload = page.waitForEvent("download", { timeout: 20_000 });
  await editor
    .getByRole("button", { name: "Share or download photo book" })
    .click();
  const customBook = (
    await readFile((await (await customDownload).path())!)
  ).toString("latin1");
  expect(customBook).toContain("Saturday Cup cover");
  expect(customBook).toContain("Match photos | 6 of 6");
  expect(customBook).not.toContain("Match photos | 7 of 7");
  await editor
    .getByRole("button", { name: "Close Customize photo book" })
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
    await publicPage.goto(`/lineup/${lineup.match_id}?team=${team.id}`);
    const lineupPortrait = publicPage.locator(
      `[aria-label="On pitch: ${player.name}"] img`,
    );
    await expect(lineupPortrait).toBeVisible();
    await expect(lineupPortrait).toHaveAttribute(
      "src",
      new RegExp(`/player/${player.id}/photo\\.jpg\\?v=`),
    );
    await expect
      .poll(() =>
        lineupPortrait.evaluate(
          (img: HTMLImageElement) => img.complete && img.naturalWidth > 0,
        ),
      )
      .toBe(true);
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

test("a fan opens the shared tournament, receives live goals and keeps their active tournament", async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  const active = {
    ...seed.tournament,
    id: "9157462e-4700-46b2-88dc-550226e9b82e",
    name: "Northside Shield",
  };
  const match = seed.matches.find((item) => item.status === "live")!;
  const scorer = seed.players.find(
    (item) => item.team_id === match.home_team_id,
  )!;
  const goal = {
    ...seed.events.find((event) => event.type === "goal")!,
    id: "f7bd9aed-c94a-440a-9c60-d413aeec12bc",
    match_id: match.id,
    team_id: match.home_team_id,
    player_id: scorer.id,
    assist_player_id: null,
    is_penalty: false,
    is_own_goal: false,
    deleted_at: null,
    minute: 42,
  };
  const path = `/follow/${seed.tournament.id}`;
  let goalPosted = false;
  let publishGoal: (() => void) | undefined;

  async function mockBackend(session: typeof context, otherActive: boolean) {
    const origin = backend.replace("https", "wss");
    await session.routeWebSocket(`${origin}/**`, (socket) => {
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
          socket.send(
            JSON.stringify([
              join,
              ref,
              topic,
              "phx_reply",
              { status: "ok", response: { postgres_changes: bindings } },
            ]),
          );
          const binding = bindings.find(
            (entry) =>
              entry.table === "match_events" &&
              entry.filter === `match_id=in.(${match.id})`,
          );
          if (
            otherActive &&
            binding &&
            topic.startsWith("realtime:pitchside-fan-")
          ) {
            publishGoal = () =>
              socket.send(
                JSON.stringify([
                  join,
                  null,
                  topic,
                  "postgres_changes",
                  {
                    ids: [binding.id],
                    data: {
                      schema: "public",
                      table: "match_events",
                      type: "INSERT",
                      record: goal,
                      old_record: {},
                      columns: [],
                      commit_timestamp: new Date().toISOString(),
                    },
                  },
                ]),
              );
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
    });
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
        return json([otherActive ? active : seed.tournament]);
      if (url.pathname === "/auth/v1/user") return json(owner);
      if (url.pathname === "/rest/v1/tournament_members")
        return json({ role: "admin" });
      if (url.pathname === "/rest/v1/rpc/read_tournament") {
        const { p_id } = request.postDataJSON();
        if (p_id === active.id)
          return json({
            ...seed,
            tournament: active,
            matches: [],
            events: [],
            server_time: new Date().toISOString(),
          });
        if (p_id !== seed.tournament.id) return json(null);
        if (otherActive)
          expect(request.headers().authorization).toBe(
            `Bearer ${request.headers().apikey}`,
          );
        return json({
          ...seed,
          events: goalPosted ? [...seed.events, goal] : seed.events,
          server_time: new Date().toISOString(),
        });
      }
      return json([]);
    });
  }

  await mockBackend(context, false);
  await signInTestAdmin(page);
  await page.addInitScript(() => {
    const captured: string[] = [];
    Object.defineProperty(window, "__fanShareUrls", { value: captured });
    window.open = (url) => {
      captured.push(String(url));
      return null;
    };
  });
  await page.goto("/tournament");
  await page.getByRole("button", { name: "Share fan hub" }).click();
  const url = new URL(path, baseURL).href;
  await expect(page.getByLabel("Fan hub link")).toHaveValue(url);
  await page.getByRole("button", { name: "Open WhatsApp" }).click();
  const whatsapp = await page.evaluate(() =>
    (window as Window & { __fanShareUrls?: string[] }).__fanShareUrls?.at(-1),
  );
  const shared = new URL(whatsapp!);
  expect(shared.hostname).toBe("wa.me");
  expect(shared.searchParams.get("text")).toContain(url);
  expect(shared.searchParams.get("text")).toContain(seed.tournament.name);

  const fanContext = await browser.newContext({
    baseURL,
    viewport: { width: 393, height: 852 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    await mockBackend(fanContext, true);
    const fan = await fanContext.newPage();
    await fan.goto(url);
    await expect(
      fan.getByRole("heading", { name: seed.tournament.name }),
    ).toBeVisible();
    await expect(
      fan.getByRole("button", { name: "Skip intro", exact: true }),
    ).toHaveCount(0);
    await expect(
      fan.getByRole("button", { name: /Goal for|start clock|Sign in to host/ }),
    ).toHaveCount(0);
    await expect(
      fan.getByText("Upcoming fixtures", { exact: true }),
    ).toBeVisible();
    await expect(fan.getByText("Results", { exact: true })).toBeVisible();
    await fan.getByRole("button", { name: /Match events for/ }).click();
    await expect.poll(() => Boolean(publishGoal)).toBe(true);
    const newGoal = fan.getByText("42′", { exact: true });
    await expect(newGoal).toHaveCount(0);
    goalPosted = true;
    publishGoal?.();
    await expect(newGoal).toBeVisible({ timeout: 5000 });
    await expect(fan.getByLabel("3", { exact: true })).toBeVisible();
    await expect(
      fan.getByText(`Goal · ${scorer.name}`, { exact: true }).first(),
    ).toBeVisible();

    await fan.getByRole("button", { name: "Standings", exact: true }).click();
    await expect(
      fan.getByLabel(/goals for .*goals against .*goal difference/).first(),
    ).toBeVisible();
    await fan.getByRole("button", { name: "Top scorers", exact: true }).click();
    await expect(
      fan.getByRole("button", { name: "Assists", exact: true }),
    ).toBeVisible();
    await fan.getByRole("button", { name: "Assists", exact: true }).click();
    await expect(fan.getByText("Top assists", { exact: true })).toBeVisible();

    await fanContext.setOffline(true);
    await expect(fan.getByText(/Showing the last update/)).toBeVisible();
    await fanContext.setOffline(false);
    await expect(fan.getByText(/Showing the last update/)).toHaveCount(0);

    await fan.goto("/tournament");
    await expect(fan.getByText(active.name, { exact: true })).toBeVisible();
    await expect(
      fan.getByRole("button", { name: "Edit tournament profile" }),
    ).toHaveCount(0);
    await fan.goto("/follow/0b5bc197-e2ff-480e-8582-3d22feeca80b");
    await expect(
      fan.getByText("Tournament unavailable", { exact: true }),
    ).toBeVisible();
  } finally {
    await fanContext.close();
  }
});

test("registers Sunday players, confirms dues and prepares a private WhatsApp receipt", async ({
  page,
  context,
}) => {
  const phone = "+2348010000000";
  const updatedPhone = "+2348010000001";
  let player:
    | {
        id: string;
        name: string;
        whatsapp_phone: string;
        position: string;
        shirt_number: number;
        active: boolean;
      }
    | undefined;
  let receipt:
    | {
        id: string;
        player_id: string;
        player_name: string;
        dues_month: string;
        amount: number;
        currency: string;
        paid_on: string;
        voided_at: string | null;
      }
    | undefined;
  let exhibition: unknown;
  let exhibitionId = "";
  const scheduled = seed.matches.find((match) => match.status === "scheduled")!;
  await signInTestAdmin(page);
  await page.addInitScript(() => {
    const links: string[] = [];
    Object.defineProperty(window, "__receiptLinks", { value: links });
    window.open = (url) => {
      links.push(String(url));
      return null;
    };
  });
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
    if (url.pathname === "/auth/v1/user") return json(owner);
    if (url.pathname === "/rest/v1/tournament_members")
      return json({ role: "admin" });
    if (url.pathname === "/rest/v1/tournaments") return json([seed.tournament]);
    if (url.pathname === "/rest/v1/rpc/read_tournament")
      return json(
        request.postDataJSON().p_id === exhibitionId
          ? exhibition
          : { ...seed, server_time: new Date().toISOString() },
      );
    if (url.pathname === "/rest/v1/sunday_league_players") {
      expect(url.searchParams.get("owner_id")).toBe(`eq.${owner.id}`);
      return json(player ? [player] : []);
    }
    if (url.pathname === "/rest/v1/rpc/save_sunday_league_player") {
      const value = request.postDataJSON();
      expect(value).toMatchObject(
        player
          ? {
              p_id: player.id,
              p_name: "Sunday Captain",
              p_whatsapp: updatedPhone,
              p_number: 4,
              p_position: "DF",
              p_active: true,
            }
          : {
              p_name: "Sunday Keeper",
              p_whatsapp: phone,
              p_number: 1,
              p_position: "GK",
              p_active: true,
            },
      );
      player = {
        id: value.p_id,
        name: value.p_name,
        whatsapp_phone: value.p_whatsapp,
        shirt_number: value.p_number,
        position: value.p_position,
        active: value.p_active,
      };
      return json(player);
    }
    if (url.pathname === "/rest/v1/sunday_league_dues") {
      expect(url.searchParams.get("owner_id")).toBe(`eq.${owner.id}`);
      return json(
        receipt &&
          url.searchParams.get("dues_month") === `eq.${receipt.dues_month}`
          ? [receipt]
          : [],
      );
    }
    if (url.pathname === "/rest/v1/rpc/record_sunday_league_dues") {
      const value = request.postDataJSON();
      expect(value).toMatchObject({
        p_player: player!.id,
        p_month: "2026-12-01",
        p_amount: 1500,
        p_currency: "NGN",
        p_paid_on: "2026-12-07",
      });
      receipt = {
        id: value.p_id,
        player_id: value.p_player,
        player_name: player!.name,
        dues_month: value.p_month,
        amount: value.p_amount,
        currency: value.p_currency,
        paid_on: value.p_paid_on,
        voided_at: null,
      };
      return json(receipt);
    }
    if (url.pathname === "/rest/v1/rpc/void_sunday_league_dues") {
      expect(request.postDataJSON()).toEqual({ p_id: receipt!.id });
      receipt = { ...receipt!, voided_at: new Date().toISOString() };
      return json(null);
    }
    if (url.pathname === "/rest/v1/rpc/create_sunday_match") {
      const value = request.postDataJSON();
      expect(value.p_setup).toMatchObject({
        home_sunday_players: [player!.id],
        home_players: [],
        away_players: [],
      });
      expect(JSON.stringify(value)).not.toContain(updatedPhone);
      const { id: playerId, name, position, shirt_number } = player!;
      exhibitionId = value.p_id;
      exhibition = {
        ...seed,
        tournament: {
          ...seed.tournament,
          id: exhibitionId,
          name: value.p_setup.name,
          is_sunday_match: true,
        },
        matches: [
          { ...scheduled, id: value.p_match, tournament_id: exhibitionId },
        ],
        events: [],
        players: [
          {
            id: playerId,
            name,
            position,
            shirt_number,
            team_id: scheduled.home_team_id,
            sort_order: 0,
            is_captain: false,
          },
        ],
        audit: [],
        server_time: new Date().toISOString(),
      };
      return json(exhibition);
    }
    return json([]);
  });

  await page.goto("/sunday");
  await page
    .getByRole("button", { name: "Sunday League players and dues" })
    .click();
  await page.getByRole("button", { name: "Add player" }).click();
  await page.getByLabel("Player name", { exact: true }).fill("Sunday Keeper");
  await page
    .getByLabel("WhatsApp number", { exact: true })
    .fill("0801 000 0000");
  await page.getByLabel("Shirt number", { exact: true }).fill("1");
  await page.getByRole("button", { name: "GK", exact: true }).click();
  await page.getByRole("button", { name: "Save player", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Edit Sunday Keeper" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Monthly dues", exact: true }).click();
  await page
    .getByLabel("Dues month (YYYY-MM)", { exact: true })
    .fill("2026-12");
  await page
    .getByRole("button", { name: "Record payment for Sunday Keeper" })
    .click();
  await expect(
    page.getByRole("button", { name: "Open receipt in WhatsApp" }),
  ).toHaveCount(0);
  await expect(page.getByLabel("Amount received", { exact: true })).toHaveValue(
    "1500",
  );
  await page
    .getByLabel("Date received (YYYY-MM-DD)", { exact: true })
    .fill("2026-12-07");
  await page
    .getByRole("button", { name: "Confirm payment", exact: true })
    .click();
  const preview = page.getByRole("dialog").filter({ hasText: "Dues receipt" });
  await expect(
    preview.getByText("Payment received and confirmed"),
  ).toBeVisible();
  await preview
    .getByRole("button", { name: "Open receipt in WhatsApp" })
    .click();
  const href = await page.evaluate(() =>
    (window as Window & { __receiptLinks?: string[] }).__receiptLinks?.at(-1),
  );
  const whatsapp = new URL(href!);
  expect(whatsapp.hostname).toBe("wa.me");
  expect(whatsapp.pathname).toBe("/2348010000000");
  const receiptText = whatsapp.searchParams.get("text");
  expect(receiptText).toBe(
    [
      "Hello Sunday Keeper,",
      "",
      "Empire Community FA has received your monthly dues for December 2026. Thank you.",
      "",
      "Amount received: NGN 1,500.00",
      "Date received: December 7, 2026",
      `Receipt reference: ${receipt!.id.toUpperCase()}`,
      "",
      "Empire Community FA",
    ].join("\n"),
  );
  const download = page.waitForEvent("download");
  await preview.getByRole("button", { name: "Download PDF receipt" }).click();
  const pdf = await download;
  const pdfFile = await pdf.path();
  expect(pdf.suggestedFilename()).toBe(`pitchside-dues-${receipt!.id}.pdf`);
  expect((await readFile(pdfFile!)).subarray(0, 4).toString()).toBe("%PDF");
  await preview.getByRole("button", { name: "Close Dues receipt" }).click();
  const directReceipt = page.getByRole("button", {
    name: "Open WhatsApp receipt for Sunday Keeper",
  });
  await directReceipt.click();
  const directLink = await page.evaluate(() => {
    const links = (window as Window & { __receiptLinks?: string[] })
      .__receiptLinks;
    return { count: links?.length, url: links?.at(-1) };
  });
  expect(directLink).toEqual({ count: 2, url: href });
  await expect(preview).toHaveCount(0);

  await page
    .getByRole("button", { name: "Registered players", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Edit Sunday Keeper", exact: true })
    .click();
  await page.getByLabel("Player name", { exact: true }).fill("Sunday Captain");
  await page
    .getByLabel("WhatsApp number", { exact: true })
    .fill("+234 (0) 801 000 0001");
  await page.getByLabel("Shirt number", { exact: true }).fill("4");
  await page.getByRole("button", { name: "DF", exact: true }).click();
  await page.getByRole("button", { name: "Save player", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Edit Sunday Captain" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Monthly dues", exact: true }).click();
  await page
    .getByLabel("Dues month (YYYY-MM)", { exact: true })
    .fill("2026-12");
  const updatedReceipt = page.getByRole("button", {
    name: "Open WhatsApp receipt for Sunday Captain",
  });
  await updatedReceipt.click();
  const updatedHref = await page.evaluate(() =>
    (window as Window & { __receiptLinks?: string[] }).__receiptLinks?.at(-1),
  );
  const updatedLink = new URL(updatedHref!);
  expect(updatedLink.pathname).toBe("/2348010000001");
  expect(updatedLink.searchParams.get("text")).toBe(receiptText);
  await page
    .getByRole("button", { name: "View receipt for Sunday Captain" })
    .click();
  page.once("dialog", (dialog) => dialog.accept());
  await preview.getByRole("button", { name: "Void receipt" }).click();
  await expect(
    page.getByText("Voided receipts", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Record payment for Sunday Captain" }),
  ).toBeVisible();
  await expect(updatedReceipt).toHaveCount(0);
  await page
    .getByRole("button", { name: "Draft dues reminder for Sunday Captain" })
    .click();
  await expect(page.getByLabel("Reminder message")).toHaveValue(
    /Sunday Captain.*December 2026.*NGN 1,500/s,
  );
  await page.getByRole("button", { name: "Open WhatsApp reminder" }).click();
  const reminderURL = new URL(
    (await page.evaluate(() =>
      (window as Window & { __receiptLinks?: string[] }).__receiptLinks?.at(-1),
    ))!,
  );
  expect(reminderURL.pathname).toBe("/2348010000001");
  expect(reminderURL.searchParams.get("text")).toContain("monthly dues");
  expect(reminderURL.searchParams.get("text")).toContain("pending");
  await page
    .getByRole("button", { name: "Close Review dues reminder" })
    .click();

  await page.getByRole("button", { name: "Back to Exhibition" }).click();
  await expect(
    page.getByRole("combobox", { name: "Roster source" }),
  ).toHaveValue("sunday");
  await page
    .getByRole("button", { name: "Add Sunday Captain to home" })
    .click();
  await expect(
    page.locator('[data-exhibition-side="home"]').getByText("Sunday Captain"),
  ).toBeVisible();
  await expect(page.getByText(updatedPhone, { exact: true })).toHaveCount(0);
  await page
    .getByRole("button", { name: "Create exhibition match", exact: true })
    .click();
  await expect(page).toHaveURL(/\/match\//);
});

test("publishes a mobile knockout, advances a shootout winner and manages squads after publication", async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  const teams = seed.teams.slice(0, 3);
  const [home, away, bye] = teams;
  const opener: Match = {
    ...seed.matches.find((match) => match.status === "scheduled")!,
    home_team_id: home.id,
    away_team_id: away.id,
    score_override_home: null,
    score_override_away: null,
    status: "scheduled",
    timer_state: "not_started",
    format: "two_halves",
  };
  const final = {
    ...opener,
    id: "b04017b7-3a1c-46ab-b004-9a43e0905d54",
    home_team_id: home.id,
    away_team_id: bye.id,
    kickoff_at: "2027-01-10T14:00:00Z",
  };
  const snapshot: Snapshot = {
    ...seed,
    tournament: {
      ...seed.tournament,
      name: "Community Cup",
      default_format: "two_halves",
    },
    teams,
    players: [],
    matches: [],
    events: [],
    lineups: [],
    potm: [],
    weeklyTeams: [],
    audit: [],
  };
  let previewId: string | undefined;
  let finished = false;
  const registeredNames = Array.from(
    { length: 18 },
    (_, index) => `Squad Player ${index + 1}`,
  );
  let registeredTeamId = "";
  async function routeBackend(session: typeof context) {
    await session.routeWebSocket(
      `${backend.replace("https", "wss")}/**`,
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
      if (path === "/auth/v1/user") return json(owner);
      if (path === "/rest/v1/tournament_members")
        return json({ role: "admin" });
      if (path === "/rest/v1/tournaments") return json([snapshot.tournament]);
      if (path === "/rest/v1/rpc/read_tournament")
        return json({ ...snapshot, server_time: new Date().toISOString() });
      if (path === "/rest/v1/rpc/schedule_competition") {
        const params = request.postDataJSON();
        expect(params.p_setup).toMatchObject({
          format: "knockout",
          team_ids: teams.map((team) => team.id).sort(),
        });
        const fixture = {
          round: 1,
          position: 1,
          home_team_id: home.id,
          away_team_id: away.id,
          match_id: opener.id,
          kickoff_at: opener.kickoff_at,
          winner_team_id: null,
        };
        const plan: Competition = {
          id: params.p_id,
          format: "knockout",
          team_ids: params.p_setup.team_ids,
          legs: 1,
          pitch: params.p_setup.pitch,
          fixtures: [
            fixture,
            {
              ...fixture,
              position: 2,
              home_team_id: bye.id,
              away_team_id: null,
              match_id: null,
              kickoff_at: null,
              winner_team_id: bye.id,
            },
            {
              ...fixture,
              round: 2,
              match_id: final.id,
              home_team_id: null,
              away_team_id: bye.id,
              kickoff_at: final.kickoff_at,
            },
          ],
        };
        if (params.p_publish) {
          expect(params.p_id).toBe(previewId);
          snapshot.tournament.competition = plan;
          snapshot.matches = [opener];
        } else previewId = params.p_id;
        return json(plan);
      }
      if (path === "/rest/v1/rpc/register_team_squad") {
        const args = request.postDataJSON();
        const { players, ...team } = args.p_payload;
        expect(team).toMatchObject({
          name: "New Sunday Squad",
          short_code: "NSS",
        });
        expect(players.map((player: { name: string }) => player.name)).toEqual(
          registeredNames,
        );
        registeredTeamId = team.id;
        snapshot.teams = [
          ...snapshot.teams,
          { ...team, tournament_id: snapshot.tournament.id },
        ];
        snapshot.players = players.map(
          (player: { id: string; name: string }, index: number) => ({
            ...player,
            team_id: team.id,
            sort_order: index,
            position: null,
            shirt_number: null,
            is_captain: false,
          }),
        );
        return json({ id: args.p_id });
      }
      if (path === "/rest/v1/rpc/apply_operation") {
        const operation = request.postDataJSON();
        expect(operation).toMatchObject({
          p_kind: "match.finish",
          p_payload: {
            id: opener.id,
            home_score: 0,
            away_score: 0,
            shootout_winner_id: home.id,
          },
        });
        finished = true;
        const plan = snapshot.tournament.competition!;
        plan.fixtures[0] = {
          ...plan.fixtures[0],
          winner_team_id: home.id,
          decided_on_penalties: true,
        };
        plan.fixtures[2] = { ...plan.fixtures[2], home_team_id: home.id };
        snapshot.matches = [
          { ...opener, status: "finished", timer_state: "ended", period: 3 },
          final,
        ];
        return json({ id: operation.p_id });
      }
      return json([]);
    });
  }

  const assistance: string[] = [];
  await page.route("**/api/pitchside-assist", async (route) => {
    const request = route.request();
    expect(request.headers().authorization).toMatch(/^Bearer /);
    const payload = request.postDataJSON();
    expect(payload.tournament).toBe(snapshot.tournament.id);
    assistance.push(payload.kind);
    if (payload.kind === "recap") {
      expect(payload.text).toContain("win on penalties");
      return route.fulfill({
        json: { text: `${home.name} advance after a goalless draw.` },
      });
    }
    expect(payload.kind).toBe("roster");
    expect(payload.image).toMatch(/^\/9j\//);
    return route.fulfill({ json: { text: registeredNames.join("\n") } });
  });
  await signInTestAdmin(page);
  await routeBackend(context);
  await page.goto("/tournament");
  const setup = page.getByRole("button", {
    name: "Set up competition schedule",
  });
  const skip = page.getByRole("button", { name: "Skip intro" });
  await expect(setup.or(skip).first()).toBeVisible();
  if (await skip.isVisible()) await skip.click();
  await setup.click();
  await page.getByRole("button", { name: "Knockout", exact: true }).click();
  await page.getByRole("button", { name: "Preview schedule" }).click();
  await expect(page.getByText("Bye · advances")).toBeVisible();
  await expect(page.getByText("Awaiting winners")).toBeVisible();
  await page.getByRole("button", { name: "Publish knockout bracket" }).click();
  await page
    .getByRole("button", { name: `Open ${home.name} vs ${away.name}` })
    .click();
  await page.getByRole("button", { name: "Record result" }).click();
  await expect(
    page.getByRole("button", { name: "Confirm full time" }),
  ).toBeDisabled();
  await page.getByRole("button", { name: home.name, exact: true }).click();
  await page.getByRole("button", { name: "Confirm full time" }).click();
  await expect.poll(() => finished).toBe(true);
  await expect(
    page.getByText(`${home.name} win on penalties`).filter({ visible: true }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Draft match recap" }).click();
  await expect(page.getByLabel("Match recap draft")).toHaveValue(
    /win on penalties/,
  );
  await page.getByRole("button", { name: "Polish with AI" }).click();
  await expect(page.getByLabel("Match recap draft")).toHaveValue(
    /advance after a goalless draw/,
  );
  await page.getByRole("button", { name: "Close Match recap" }).click();
  await page.goto("/");
  const roundup = page.getByRole("button", { name: "Draft matchday roundup" });
  await expect(roundup.or(skip).first()).toBeVisible();
  if (await skip.isVisible()) await skip.click();
  await roundup.click({ timeout: 12000 });
  await expect(page.getByLabel("Matchday roundup draft")).toHaveValue(
    new RegExp(`${home.name} 0–0 ${away.name}`),
  );
  await page.getByRole("button", { name: "Close Matchday roundup" }).click();

  await page.goto("/teams");
  await expect(
    page.getByRole("button", { name: "Team registrations" }),
  ).toBeVisible();
  await page.getByText(home.name, { exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Register squad" }),
  ).toBeVisible();
  await page.goto("/teams");
  await page.getByRole("button", { name: "Add team", exact: true }).click();
  await page.getByLabel("Team name", { exact: true }).fill("New Sunday Squad");
  await page.getByLabel("Short code (1–5 characters)").fill("nss");
  await page.locator('input[type="file"]').setInputFiles(image(15));
  await expect(page.getByLabel("Player names (optional)")).toHaveValue(
    registeredNames.join("\n"),
  );
  expect(assistance).toEqual(["recap", "roster"]);
  await page.getByRole("button", { name: "Add team and 18 players" }).click();
  await expect.poll(() => registeredTeamId).not.toBe("");
  await expect(
    page.getByRole("button", { name: "View Squad Player 18", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Squad · 18 players", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Upload crest", exact: true }),
  ).toBeVisible();
  await page.goto("/teams");
  await expect(
    page.getByText("New Sunday Squad", { exact: true }),
  ).toBeVisible();

  const viewer = await browser.newContext({
    baseURL,
    viewport: { width: 393, height: 852 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    await routeBackend(viewer);
    const fan = await viewer.newPage();
    await fan.goto(`/follow/${snapshot.tournament.id}`);
    await fan.getByRole("button", { name: "Bracket", exact: true }).click();
    await expect(fan.getByText(`${home.name} win on penalties`)).toBeVisible();
    await expect(
      fan.getByRole("button", { name: `Open ${home.name} vs ${bye.name}` }),
    ).toBeVisible();
  } finally {
    await viewer.close();
  }
});
