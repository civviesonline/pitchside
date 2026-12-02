import { useMemo } from "react";
import { storage, mutateStored } from "../lib/storage";
import {
  mergeDurable,
  type Envelope,
  type QueueWrite,
} from "../domain/persistence";
import { create } from "zustand";
import * as Crypto from "expo-crypto";
import { DurableQueue, project } from "../domain/operations";
import type { Kind, Operation, Snapshot } from "../domain/types";
import { queryClient } from "../lib/query";
import { configured, supabase } from "../lib/supabase";

const testFixtures =
  !configured && process.env.EXPO_PUBLIC_PITCHSIDE_TEST_FIXTURES === "1";

function initial(): Snapshot {
  if (process.env.EXPO_PUBLIC_PITCHSIDE_TEST_FIXTURES !== "1" || configured)
    return {
      tournament: {
        id: "",
        name: "Choose a tournament",
        season: "",
        default_format: "two_halves",
        default_duration_minutes: 25,
        halftime_minutes: 5,
      },
      teams: [],
      players: [],
      matches: [],
      events: [],
      lineups: [],
      potm: [],
      weeklyTeams: [],
      audit: [],
    };
  const data = JSON.parse(
    JSON.stringify(require("../data/seed.json")),
  ) as Snapshot;
  data.audit = [];
  const live = data.matches.find((m) => m.status === "live");
  if (live) {
    live.timer_started_at = new Date(Date.now() - 23 * 60000).toISOString();
    live.started_at = live.timer_started_at;
    for (const e of data.events.filter((e) => e.match_id === live.id))
      e.created_at = new Date(
        Date.now() - (23 - e.minute) * 60000,
      ).toISOString();
  }
  return data;
}
type State = {
  base: Snapshot;
  ops: Operation[];
  ready: boolean;
  online: boolean;
  userId: string | null;
  email: string;
  role: "admin" | "scorer" | null;
  demoScorer: boolean;
  offset: number;
  revision: number;
  storageRevision: number;
  error: string;
  mode: "demo" | "cloud";
};
export const useApp = create<State>(() => ({
  base: initial(),
  ops: [],
  ready: false,
  online: true,
  userId: null,
  email: "",
  role: null,
  demoScorer: false,
  offset: 0,
  revision: 0,
  storageRevision: 0,
  error: "",
  mode: testFixtures ? "demo" : "cloud",
}));
export const cacheKey = testFixtures
  ? "pitchside-demo-v1"
  : "pitchside-cloud-v1";
async function save(
  next: { base: Snapshot; ops: Operation[] },
  intent?: QueueWrite,
) {
  let accepted = true;
  const expected = useApp.getState().storageRevision;
  const stored = await mutateStored<Envelope>(cacheKey, (current) => {
    const result = mergeDurable(
      current,
      next,
      intent ?? { type: "snapshot" },
      expected,
    );
    accepted = result.accepted;
    return result.value;
  });
  useApp.setState((s) => ({ ...stored, revision: s.revision + 1 }));
  return accepted;
}
export const actor = () =>
  useApp.getState().mode === "demo" ? "demo" : (useApp.getState().userId ?? "");
export const canEdit = () => {
  const s = useApp.getState();
  return (
    s.ready && (s.mode === "demo" ? s.demoScorer : Boolean(s.userId && s.role))
  );
};
export const queue = new DurableQueue({
  read: () => useApp.getState(),
  write: save,
  owner: actor,
  canSync: () => {
    const s = useApp.getState();
    return (
      s.mode === "cloud" && s.online && Boolean(s.userId) && Boolean(supabase)
    );
  },
  send: async (op) => {
    if (!supabase || op.owner !== actor())
      throw Error("Sign in to the original scorer account to sync");
    const session = await supabase.auth.getSession();
    if (session.data.session?.user.id !== op.owner)
      throw Error("Sign in to the original scorer account to sync");
    const { data, error } = await supabase.rpc("apply_operation", {
      p_id: op.id,
      p_tournament: op.tournamentId,
      p_kind: op.kind,
      p_payload: op.payload,
    });
    if (error) throw Error(error.message);
    return data as { id: string };
  },
});
export async function hydrate() {
  try {
    const raw = await storage.getItem(cacheKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (
        parsed.base?.tournament?.id &&
        Array.isArray(parsed.ops) &&
        (parsed.storageRevision ?? 0) >= useApp.getState().storageRevision
      )
        useApp.setState({
          base: parsed.base,
          ops: parsed.ops,
          storageRevision: parsed.storageRevision ?? 0,
        });
    }
  } catch {
    useApp.setState({
      error:
        "Could not restore local data. Existing stored actions have not been marked synced.",
    });
  } finally {
    useApp.setState((s) => ({ ready: true, revision: s.revision + 1 }));
  }
}
export function dataNow() {
  const s = useApp.getState();
  return project(s.base, s.ops, actor());
}
export function useData() {
  const revision = useApp((s) => s.revision),
    user = useApp((s) => s.userId),
    mode = useApp((s) => s.mode);
  return useMemo(() => dataNow(), [revision, user, mode]);
}
export async function dispatch(kind: Kind, payload: Record<string, unknown>) {
  if (!canEdit()) throw Error("Scorer sign-in required");
  const s = useApp.getState();
  const op: Operation = {
    id: Crypto.randomUUID(),
    owner: actor(),
    tournamentId: s.base.tournament.id,
    kind,
    payload,
    createdAt: new Date(Date.now() + s.offset).toISOString(),
  };
  await queue.enqueue(op);
  if (s.mode === "cloud")
    void syncQueue().then(() =>
      queryClient.invalidateQueries({ queryKey: ["snapshot"] }),
    );
  return op;
}
export async function acceptSnapshot(snapshot: Snapshot, revision: number) {
  return queue.replaceBase(
    snapshot,
    () => revision === useApp.getState().revision,
  );
}
export async function clearBlockedOperation(id: string) {
  await queue.remove(id);
}
export const newId = () => Crypto.randomUUID();

export async function syncQueue() {
  try {
    await queue.flush();
  } catch (error) {
    useApp.setState({
      error:
        error instanceof Error
          ? error.message
          : "Could not persist sync result. Actions remain queued.",
    });
  }
}
