import { applyLocal } from "./operations";
import type { Operation, Snapshot } from "./types";
export type Envelope = {
  base: Snapshot;
  ops: Operation[];
  storageRevision: number;
};
export type QueueWrite =
  | { type: "enqueue"; op: Operation }
  | { type: "ack"; op: Operation }
  | { type: "error"; id: string; error: string }
  | { type: "discard"; id: string; owner: string }
  | { type: "snapshot" };
// Merge intent against the latest durable record, so two tabs cannot replace each
// other's queues with a stale copy. Receipts apply once even with two replay workers.
export function mergeDurable(
  current: Envelope | null,
  next: { base: Snapshot; ops: Operation[] },
  intent: QueueWrite,
  expectedRevision: number,
): { value: Envelope; accepted: boolean } {
  const value = {
    ...(current ?? { base: next.base, ops: [] }),
    storageRevision: current?.storageRevision ?? 0,
  };
  let base = value.base,
    ops = value.ops;
  switch (intent.type) {
    case "enqueue":
      if (!ops.some((o) => o.id === intent.op.id)) ops = [...ops, intent.op];
      break;
    case "ack":
      if (ops.some((o) => o.id === intent.op.id)) {
        if (base.tournament.id === intent.op.tournamentId)
          base = applyLocal(base, intent.op);
        ops = ops.filter((o) => o.id !== intent.op.id);
      }
      break;
    case "discard":
      ops = ops.filter((o) => o.id !== intent.id || o.owner !== intent.owner);
      break;
    case "error":
      ops = ops.map((o) =>
        o.id === intent.id ? { ...o, error: intent.error } : o,
      );
      break;
    case "snapshot":
      if (value.storageRevision !== expectedRevision)
        return { value, accepted: false };
      base = next.base;
      break;
  }
  return {
    value: { base, ops, storageRevision: value.storageRevision + 1 },
    accepted: true,
  };
}

export function assertSafeToUpdate(
  mode: "demo" | "cloud",
  visibleOps: Operation[],
  persistedOps: Operation[] = [],
) {
  if (mode === "cloud" && (visibleOps.length || persistedOps.length))
    throw Error("Sync pending score changes before updating.");
}
