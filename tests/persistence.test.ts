import { test } from "node:test";
import assert from "node:assert/strict";
import seed from "../src/data/seed.json";
import { mergeDurable, type Envelope } from "../src/domain/persistence";
import type { Operation, Snapshot } from "../src/domain/types";
const base = { ...seed, audit: [] } as unknown as Snapshot;
const op = (id: string): Operation => ({
  id,
  owner: "scorer",
  tournamentId: base.tournament.id,
  createdAt: "2026-11-28T16:00:00Z",
  kind: "event.add",
  payload: {
    id,
    match_id: base.matches[0].id,
    team_id: base.matches[0].home_team_id,
    type: "goal",
    minute: 1,
  },
});
test("two stale tabs enqueue without losing either action", () => {
  const original: Envelope = { base, ops: [], storageRevision: 0 };
  const a = op("a"),
    b = op("b");
  const afterA = mergeDurable(
    original,
    { base, ops: [a] },
    { type: "enqueue", op: a },
    0,
  ).value;
  const afterB = mergeDurable(
    afterA,
    { base, ops: [b] },
    { type: "enqueue", op: b },
    0,
  ).value;
  assert.deepEqual(
    afterB.ops.map((o) => o.id),
    ["a", "b"],
  );
  assert.equal(afterB.storageRevision, 2);
});
test("two tabs acknowledging the same action apply it once and preserve later actions", () => {
  const a = op("a"),
    b = op("b"),
    original: Envelope = { base, ops: [a, b], storageRevision: 2 };
  const afterA = mergeDurable(
    original,
    { base, ops: [] },
    { type: "ack", op: a },
    2,
  ).value;
  const retry = mergeDurable(
    afterA,
    { base, ops: [] },
    { type: "ack", op: a },
    2,
  ).value;
  assert.equal(retry.base.events.filter((e) => e.id === "a").length, 1);
  assert.deepEqual(
    retry.ops.map((o) => o.id),
    ["b"],
  );
});
test("stale snapshots do not overwrite another tab and legacy records upgrade without losing actions", () => {
  const a = op("a");
  const legacy = { base, ops: [a] } as Envelope;
  const next = mergeDurable(
    legacy,
    { base, ops: [] },
    { type: "enqueue", op: op("b") },
    0,
  ).value;
  assert.equal(next.storageRevision, 1);
  assert.equal(next.ops.length, 2);
  const result = mergeDurable(
    next,
    { base: { ...base, events: [] }, ops: [] },
    { type: "snapshot" },
    0,
  );
  assert.equal(result.accepted, false);
  assert.equal(result.value.base.events.length, base.events.length);
  assert.equal(result.value.ops.length, 2);
});

import { assertSafeToUpdate } from "../src/domain/persistence";
test("updates respect another tab’s durable actions even before UI receives its broadcast", () => {
  const a = op("a");
  const queued: Envelope = { base, ops: [a], storageRevision: 1 };
  assert.throws(
    () => assertSafeToUpdate("cloud", [], queued.ops),
    /Sync pending/,
  );
  const synced = mergeDurable(
    queued,
    { base, ops: [] },
    { type: "ack", op: a },
    1,
  ).value;
  assert.doesNotThrow(() => assertSafeToUpdate("cloud", [], synced.ops));
  assert.doesNotThrow(() => assertSafeToUpdate("demo", [a], queued.ops));
});
