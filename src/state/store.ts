import { useMemo } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import * as Crypto from "expo-crypto";
import seed from "../data/seed.json";
import { DurableQueue, project } from "../domain/operations";
import type { Kind, Operation, Snapshot } from "../domain/types";
import { queryClient } from "../lib/query";
import { configured, supabase } from "../lib/supabase";

function initial(): Snapshot {
  const data = JSON.parse(JSON.stringify(seed)) as Snapshot;
  data.audit = [];
  if (configured)
    return {
      tournament: { ...data.tournament, id: "", name: "Choose a tournament" },
      teams: [],
      players: [],
      matches: [],
      events: [],
      lineups: [],
      potm: [],
      weeklyTeams: [],
      audit: [],
    };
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
  error: "",
  mode: configured ? "cloud" : "demo",
}));
const cacheKey = configured ? "pitchside-cloud-v1" : "pitchside-demo-v1";
let persistence: Promise<void> = Promise.resolve();
async function save(state: { base: Snapshot; ops: Operation[] }) {
  persistence = persistence
    .catch(() => {})
    .then(() => AsyncStorage.setItem(cacheKey, JSON.stringify(state)));
  await persistence;
  useApp.setState((s) => ({ ...state, revision: s.revision + 1 }));
}
export const actor = () =>
  useApp.getState().mode === "demo" ? "demo" : (useApp.getState().userId ?? "");
export const canEdit = () => {
  const s = useApp.getState();
  return s.mode === "demo" ? s.demoScorer : Boolean(s.userId && s.role);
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
    const raw = await AsyncStorage.getItem(cacheKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.base?.tournament?.id && Array.isArray(parsed.ops))
        useApp.setState({ base: parsed.base, ops: parsed.ops });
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
