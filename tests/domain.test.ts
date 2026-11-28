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
