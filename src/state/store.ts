import { useMemo } from "react";
import { storage, mutateStored } from "../lib/storage";
import {
  mergeDurable,
  type Envelope,
  type QueueWrite,
} from "../domain/persistence";
import { create } from "zustand";
import * as Crypto from "expo-crypto";
import { applyLocal, DurableQueue, project } from "../domain/operations";
import type { Kind, Operation, Snapshot, Tournament } from "../domain/types";
import { exhibitionStarters, type SundaySetup } from "../domain/sunday";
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
  authError: string;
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
  authError: "",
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
    const params = {
      p_id: op.id,
      p_tournament: op.tournamentId,
      p_payload: op.payload,
    };
    const { data, error } = await (op.kind === "team.register"
      ? supabase.rpc("register_team_squad", params)
      : supabase.rpc("apply_operation", { ...params, p_kind: op.kind }));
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
  return queue.replaceBase(snapshot, () => {
    const state = useApp.getState();
    return (
      revision === state.revision &&
      snapshot.tournament.id === state.base.tournament.id
    );
  });
}
export async function clearBlockedOperation(id: string) {
  await queue.remove(id);
}
export const newId = () => Crypto.randomUUID();

export async function selectTournament(tournament: Tournament) {
  const state = useApp.getState();
  if (tournament.id === state.base.tournament.id) return;
  const owner = actor();
  const hasPending = () =>
    useApp.getState().ops.some((op) => op.owner === owner);
  if (hasPending())
    throw Error("Sync or review pending actions before changing tournament.");
  const accepted = await queue.replaceBase(
    {
      tournament,
      teams: [],
      players: [],
      matches: [],
      events: [],
      lineups: [],
      potm: [],
      weeklyTeams: [],
      audit: [],
    },
    () =>
      actor() === owner &&
      !hasPending() &&
      useApp.getState().base.tournament.id === state.base.tournament.id,
  );
  if (!accepted)
    throw Error("Pitchside changed while switching tournaments. Try again.");
  useApp.setState({ role: null, error: "" });
  void queryClient.invalidateQueries({ queryKey: ["snapshot", tournament.id] });
}

export async function createSundayMatch(
  id: string,
  matchId: string,
  setup: SundaySetup,
) {
  const state = useApp.getState();
  const owner = actor();
  if (!state.ready || !owner)
    throw Error("Sign in to create an exhibition match.");
  if (state.mode === "cloud" && state.ops.some((op) => op.owner === owner))
    throw Error("Sync or review your pending score changes first.");
  let snapshot: Snapshot;
  if (state.mode === "demo") {
    if (!state.demoScorer) throw Error("Enable scorer controls in Settings.");
    const now = new Date();
    const homeId = newId(),
      awayId = newId();
    const roster = dataNow().players;
    const makeSide = (teamId: string, ids: string[], names: string[]) => {
      const registered = ids.map((id) => {
        const player = roster.find((entry) => entry.id === id);
        if (!player)
          throw Error("A selected player is no longer on the roster.");
        return player;
      });
      const players = [
        ...registered,
        ...names.map((name) => ({ name, shirt_number: null, position: null })),
      ].map(({ name, shirt_number, position }, sort_order) => ({
        id: newId(),
        team_id: teamId,
        name,
        shirt_number,
        position,
        sort_order,
        is_captain: false,
      }));
      const { keeper, outfield } = exhibitionStarters(players, setup.side_size);
      const starters = new Set([keeper, ...outfield]);
      return {
        players,
        unnamedKeeper: !keeper,
        lineups: players.map((player) => ({
          match_id: matchId,
          team_id: teamId,
          player_id: player.id,
          role: starters.has(player) ? ("starter" as const) : ("sub" as const),
          slot: player.position,
          shirt_number: player.shirt_number,
          formation: "Open lineup",
          played: starters.has(player),
          is_captain: false,
        })),
      };
    };
    const home = makeSide(homeId, setup.home_registered, setup.home_players);
    const away = makeSide(awayId, setup.away_registered, setup.away_players);
    snapshot = {
      tournament: {
        id,
        name: setup.name,
        season: String(now.getFullYear()),
        is_sunday_match: true,
        details: { players_per_side: setup.side_size },
        default_format: setup.format,
        default_duration_minutes: setup.duration_minutes,
        halftime_minutes: setup.halftime_minutes,
      },
      teams: [
        {
          id: homeId,
          tournament_id: id,
          name: setup.home_name,
          short_code: "HOME",
          crest_color: "#327561",
        },
        {
          id: awayId,
          tournament_id: id,
          name: setup.away_name,
          short_code: "AWAY",
          crest_color: "#355682",
        },
      ],
      players: [...home.players, ...away.players],
      matches: [],
      events: [],
      lineups: [...home.lineups, ...away.lineups],
      potm: [],
      weeklyTeams: [],
      audit: [],
    };
    snapshot = applyLocal(snapshot, {
      id: matchId,
      owner,
      tournamentId: id,
      kind: "match.save",
      createdAt: now.toISOString(),
      payload: {
        id: matchId,
        home_team_id: homeId,
        away_team_id: awayId,
        kickoff_at: now.toISOString(),
        format: setup.format,
        duration_minutes: setup.duration_minutes,
        halftime_minutes: setup.halftime_minutes,
        pitch: setup.pitch,
        home_unnamed_goalkeeper: home.unnamedKeeper,
        away_unnamed_goalkeeper: away.unnamedKeeper,
      },
    });
  } else {
    if (!supabase || !state.online)
      throw Error("Connect to create an exhibition match.");
    const { data, error } = await supabase.rpc("create_sunday_match", {
      p_id: id,
      p_match: matchId,
      p_setup: setup,
    });
    if (error) throw Error(error.message);
    snapshot = data as Snapshot;
  }
  const saved = await queue.replaceBase(
    snapshot,
    () =>
      actor() === owner &&
      (state.mode === "demo" ||
        !useApp.getState().ops.some((op) => op.owner === owner)) &&
      useApp.getState().base.tournament.id === state.base.tournament.id,
  );
  if (!saved)
    throw Error(
      "Your active competition changed. Open the exhibition match from the Exhibition screen.",
    );
  if (state.mode === "cloud") {
    useApp.setState({ role: "admin", error: "" });
    void queryClient.invalidateQueries({ queryKey: ["snapshot", id] });
    void queryClient.invalidateQueries({ queryKey: ["tournament-list"] });
  }
}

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
