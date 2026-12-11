import { test } from "node:test";
import assert from "node:assert/strict";
import seed from "../src/data/seed.json";
import type { Snapshot, Match, Operation } from "../src/domain/types";
import {
  score,
  standings,
  playerStats,
  suggestTeam,
  clock,
  clockAction,
} from "../src/domain/football";
import { applyLocal, DurableQueue, project } from "../src/domain/operations";
import {
  normalizeWhatsAppPhone,
  validWhatsAppPhone,
} from "../src/domain/sunday-league";

import {
  arrangeFormation,
  formationPresets,
  pitchRole,
} from "../src/domain/tactics";

test("formation presets assign tactical rows and preserve saved player positions", () => {
  const preset = formationPresets(10).find((item) => item.name === "4-2-3-1")!;
  const players = Array.from({ length: 10 }, (_, i) => ({
    id: String(i),
    position: "MF" as const,
  }));
  const arranged = arrangeFormation(
    [...players, { id: "keeper", position: "GK" as const }],
    preset,
  );
  assert.deepEqual(
    [66, 49, 33, 16, 88].map(
      (depth) => arranged.filter((player) => player.point?.y === depth).length,
    ),
    [4, 2, 3, 1, 1],
  );
  assert.deepEqual(arranged.at(-1)?.point, { x: 50, y: 88 });
  assert.equal(pitchRole("MF", { x: 33, y: 49 }), "DM");
  assert.equal(pitchRole("FW", { x: 33, y: 16 }), "CF");
  const placed = {
    id: "wide",
    position: "FW" as const,
    point: { x: 92, y: 18 },
  };
  assert.deepEqual(
    arrangeFormation([placed], preset, true)[0].point,
    placed.point,
  );
});

test("Nigerian WhatsApp numbers normalize to +234 and reject incomplete numbers", () => {
  for (const input of [
    "0801 000 0000",
    "8010000000",
    "2348010000000",
    "002348010000000",
    "+234 (0) 801-000-0000",
  ]) {
    const normalized = normalizeWhatsAppPhone(input);
    assert.equal(normalized, "+2348010000000");
    assert.equal(validWhatsAppPhone(normalized), true);
  }
  assert.equal(normalizeWhatsAppPhone("+1 (202) 555-0101"), "+12025550101");
  assert.equal(validWhatsAppPhone(normalizeWhatsAppPhone("0801")), false);
  assert.equal(
    validWhatsAppPhone(normalizeWhatsAppPhone("+234801000000")),
    false,
  );
});

const data = () =>
  JSON.parse(JSON.stringify({ ...seed, audit: [] })) as Snapshot;
const operation = (
  kind: Operation["kind"],
  payload: Record<string, unknown>,
  id = "op",
): Operation => ({
  id,
  kind,
  payload,
  owner: "a",
  tournamentId: seed.tournament.id,
  createdAt: "2026-12-01T15:00:00Z",
});
test("standings derive finished results, tiebreak by GD then GF; own goals credit opponents", () => {
  let d = data();
  const m = d.matches[0];
  d.matches = [
    {
      ...m,
      status: "finished",
      score_override_home: null,
      score_override_away: null,
    },
  ];
  d.events = [];
  d = applyLocal(
    d,
    operation("event.add", {
      id: "g",
      match_id: m.id,
      team_id: m.away_team_id,
      type: "goal",
      is_own_goal: true,
      minute: 1,
    }),
  );
  assert.deepEqual(score(d.matches[0], d.events), {
    home: 1,
    away: 0,
    manual: false,
  });
  assert.equal(standings(d)[0].id, m.home_team_id);
  assert.equal(standings(d)[0].points, 3);
  d = applyLocal(d, operation("event.delete", { id: "g", match_id: m.id }));
  assert.equal(score(d.matches[0], d.events).home, 0);
  assert.equal(standings(d).find((t) => t.id === m.home_team_id)?.points, 1);
  d = applyLocal(
    d,
    operation("match.patch", {
      id: m.id,
      score_override_home: 0,
      score_override_away: 3,
    }),
  );
  assert.equal(standings(d)[0].id, m.away_team_id);
  assert.equal(
    playerStats(d).reduce((n, p) => n + p.goals, 0),
    0,
  );
});
test("awards use position, no duplicate players, correct weighted points and stable ordering", () => {
  const d = data(),
    stats = playerStats(d);
  for (const p of stats)
    assert.equal(
      p.points,
      p.goals * 3 + p.assists * 2 + p.potm * 3 + p.cleanSheets * 2,
    );
  const picks = suggestTeam(d);
  assert.equal(new Set(picks.map((p) => p.player_id)).size, picks.length);
  assert.equal(picks.filter((p) => p.position === "GK").length, 1);
  assert.ok(
    picks.every(
      (p) =>
        d.players.find((x) => x.id === p.player_id)?.position === p.position,
    ),
  );
  assert.deepEqual(picks, suggestTeam(d));
  assert.ok(suggestTeam(d, "4-3-3", 999).length === 0);
});
test("countdown survives pause, background and reconnect; zero never auto-finishes", () => {
  let m = {
    ...data().matches[0],
    status: "scheduled",
    timer_state: "not_started",
    elapsed_ms: 0,
    timer_started_at: null,
    format: "two_halves",
    duration_minutes: 25,
    half: 1,
    period: 1,
  } as Match;
  const now = Date.parse("2026-12-01T15:00Z");
  m = { ...m, ...clockAction(m, "start", now) };
  assert.equal(clock(m, now + 12 * 60000).text, "13:00");
  m = { ...m, ...clockAction(m, "pause", now + 12 * 60000) };
  assert.equal(clock(m, now + 20 * 60000).text, "13:00");
  m = { ...m, ...clockAction(m, "resume", now + 20 * 60000) };
  assert.equal(clock(m, now + 33 * 60000).text, "00:00");
  assert.equal(m.status, "live");
  m = { ...m, ...clockAction(m, "add", now + 33 * 60000) };
  assert.equal(clock(m, now + 33 * 60000).addedTimeRemaining, 60000);
  m = { ...m, ...clockAction(m, "half", now + 34 * 60000) };
  assert.equal(clock(m, now + 35 * 60000).text, "04:00");
  m = { ...m, ...clockAction(m, "second", now + 39 * 60000) };
  assert.equal(clock(m, now + 40 * 60000).minute, 26);
  m = { ...m, ...clockAction(m, "end", now + 65 * 60000) };
  assert.equal(clock(m, now + 90 * 60000).text, "00:00");
  assert.equal(m.status, "finished");
  assert.throws(() => clockAction({ ...m, format: "single" }, "half", now));
});
test("substitution undo restores original roles and played flags", () => {
  let d = data();
  const l = d.lineups.find((l) => l.role === "starter")!,
    sub = d.lineups.find(
      (x) =>
        x.match_id === l.match_id &&
        x.team_id === l.team_id &&
        x.role === "sub",
    )!;
  const before = d.lineups;
  d = applyLocal(
    d,
    operation("event.add", {
      id: "sub",
      match_id: l.match_id,
      team_id: l.team_id,
      type: "sub",
      player_id: l.player_id,
      player_on_id: sub.player_id,
      minute: 20,
    }),
  );
  assert.equal(
    d.lineups.find(
      (x) => x.player_id === sub.player_id && x.match_id === l.match_id,
    )?.played,
    true,
  );
  d = applyLocal(
    d,
    operation("event.delete", { id: "sub", match_id: l.match_id }),
  );
  assert.deepEqual(
    d.lineups.sort((a, b) => a.player_id.localeCompare(b.player_id)),
    before.sort((a, b) => a.player_id.localeCompare(b.player_id)),
  );
});
test("durable queue survives failed/duplicate acknowledgements and scopes replay to actor", async () => {
  let state = { base: data(), ops: [] as Operation[] };
  let online = false,
    actor = "a",
    fail = true;
  const sent: string[] = [];
  const receipts = new Set<string>();
  const q = new DurableQueue({
    read: () => state,
    write: async (next) => {
      state = JSON.parse(JSON.stringify(next));
    },
    canSync: () => online,
    owner: () => actor,
    send: async (op) => {
      sent.push(op.id);
      receipts.add(op.id);
      if (fail) throw Error("Connection lost after server commit");
      return { id: op.id };
    },
  });
  const op = operation("team.save", {
    id: "new-team",
    name: "Queue FC",
    short_code: "QFC",
  });
  await q.enqueue(op);
  assert.equal(
    project(state.base, state.ops, "a").teams.length,
    state.base.teams.length + 1,
  );
  assert.equal(
    project(state.base, state.ops, "b").teams.length,
    state.base.teams.length,
  );
  online = true;
  await q.flush();
  assert.equal(state.ops.length, 1);
  fail = false;
  actor = "b";
  await q.flush();
  assert.equal(sent.length, 1);
  actor = "a";
  await q.flush();
  assert.equal(state.ops.length, 0);
  assert.equal(receipts.size, 1);
  assert.equal(state.base.teams.filter((t) => t.id === "new-team").length, 1);
});
test("failed durable storage never shows an action; concurrent enqueues are not lost", async () => {
  let state = { base: data(), ops: [] as Operation[] },
    failed = true;
  const q = new DurableQueue({
    read: () => state,
    write: async (next) => {
      if (failed) throw Error("Storage full");
      state = next;
    },
    canSync: () => false,
    owner: () => "a",
    send: async (op) => ({ id: op.id }),
  });
  await assert.rejects(q.enqueue(operation("event.delete", { id: "g" })));
  assert.equal(state.ops.length, 0);
  failed = false;
  await Promise.all([
    q.enqueue(operation("event.delete", { id: "a" }, "1")),
    q.enqueue(operation("event.delete", { id: "b" }, "2")),
  ]);
  assert.equal(state.ops.length, 2);
});

test("equal points use goal difference, then goals scored", () => {
  const d = data(),
    [a, b, c, e, f, g] = d.teams,
    template = d.matches[0];
  d.matches = [
    [a, b, 4, 3],
    [c, e, 2, 1],
    [f, g, 2, 0],
  ].map((row, i) => ({
    ...template,
    id: String(i),
    home_team_id: (row[0] as typeof a).id,
    away_team_id: (row[1] as typeof a).id,
    status: "finished",
    score_override_home: row[2] as number,
    score_override_away: row[3] as number,
  }));
  assert.deepEqual(
    standings(d)
      .slice(0, 3)
      .map((t) => t.id),
    [f.id, a.id, c.id],
  );
});
test("wrong acknowledgement cannot remove a pending operation; stale snapshot cannot replace base", async () => {
  let state = { base: data(), ops: [] as Operation[] };
  const original = state.base;
  const q = new DurableQueue({
    read: () => state,
    write: async (next) => {
      state = next;
    },
    owner: () => "a",
    canSync: () => true,
    send: async () => ({ id: "wrong-id" }),
  });
  await q.enqueue(operation("event.delete", { id: "goal" }));
  await q.flush();
  assert.equal(state.ops.length, 1);
  assert.match(state.ops[0].error!, /did not confirm/);
  assert.equal(
    await q.replaceBase({ ...data(), teams: [] }, () => false),
    false,
  );
  assert.equal(state.base, original);
});
test("an unused goalkeeper substitute receives no clean-sheet points", () => {
  const d = data(),
    m = d.matches[0],
    team = m.home_team_id,
    p = d.players.find((p) => p.team_id === team && p.position === "GK")!;
  d.matches = [
    {
      ...m,
      status: "finished",
      score_override_home: 2,
      score_override_away: 0,
    },
  ];
  d.lineups = [
    {
      match_id: m.id,
      team_id: team,
      player_id: p.id,
      role: "sub",
      slot: null,
      shirt_number: 1,
      formation: "4-3-3",
      played: false,
      is_captain: false,
    },
  ];
  assert.equal(playerStats(d).find((x) => x.id === p.id)?.cleanSheets, 0);
  assert.equal(
    suggestTeam(d).some((x) => x.player_id === p.id),
    false,
  );
});
