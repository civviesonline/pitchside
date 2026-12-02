import type { QueueWrite } from "./persistence";
import type {
  Match,
  MatchEvent,
  Operation,
  Player,
  Snapshot,
  Team,
  WeeklyTeam,
  Lineup,
} from "./types";
const upsert = <T extends { id: string }>(
  rows: T[],
  row: Partial<T> & { id: string },
) =>
  rows.some((x) => x.id === row.id)
    ? rows.map((x) => (x.id === row.id ? { ...x, ...row } : x))
    : [...rows, row as T];
export function applyLocal(data: Snapshot, op: Operation): Snapshot {
  const d = JSON.parse(JSON.stringify(data)) as Snapshot,
    p = op.payload as Record<string, unknown> & { id: string };
  switch (op.kind) {
    case "tournament.defaults":
      d.tournament = { ...d.tournament, ...p };
      break;
    case "team.save":
      d.teams = upsert(d.teams, {
        ...p,
        tournament_id: op.tournamentId,
      } as Team);
      break;
    case "player.save":
      d.players = upsert(d.players, p as unknown as Player);
      break;
    case "squad.add": {
      const existing = new Set(d.players.map((player) => player.id));
      const entries = (p.players as Pick<Player, "id" | "name">[]).filter(
        (entry) => !existing.has(entry.id),
      );
      const nextOrder = d.players.reduce(
        (next, player) =>
          player.team_id === p.id
            ? Math.max(next, player.sort_order + 1)
            : next,
        0,
      );
      d.players = [
        ...d.players,
        ...entries.map((entry, index) => ({
          ...entry,
          team_id: p.id,
          shirt_number: null,
          position: null,
          is_captain: false,
          sort_order: nextOrder + index,
        })),
      ];
      break;
    }
    case "match.save":
      d.matches = upsert(d.matches, {
        status: "scheduled",
        timer_state: "not_started",
        timer_started_at: null,
        started_at: null,
        period: 1,
        half: 1,
        elapsed_ms: 0,
        added_time_minutes: 0,
        score_override_home: null,
        score_override_away: null,
        halftime_minutes: 5,
        report_note: "",
        week: 1,
        ...p,
        tournament_id: op.tournamentId,
      } as unknown as Match);
      break;
    case "match.patch":
      d.matches = upsert(d.matches, p as Partial<Match> & { id: string });
      break;
    case "event.add":
      d.events = upsert(d.events, {
        player_id: null,
        assist_player_id: null,
        player_on_id: null,
        is_penalty: false,
        is_own_goal: false,
        period: 1,
        deleted_at: null,
        created_at: op.createdAt,
        lineup_before:
          p.type === "sub"
            ? d.lineups.filter(
                (l) => l.match_id === p.match_id && l.team_id === p.team_id,
              )
            : undefined,
        ...p,
      } as unknown as MatchEvent);
      if (p.type === "sub")
        d.lineups = d.lineups.map((l) =>
          l.match_id === p.match_id
            ? l.player_id === p.player_id
              ? { ...l, role: "sub" }
              : l.player_id === p.player_on_id
                ? { ...l, role: "starter", played: true }
                : l
            : l,
        );
      break;
    case "event.patch":
      d.events = upsert(d.events, p as Partial<MatchEvent> & { id: string });
      break;
    case "event.delete": {
      const ev = d.events.find((e) => e.id === p.id);
      if (ev?.type === "sub" && !ev.deleted_at && ev.lineup_before)
        d.lineups = [
          ...d.lineups.filter(
            (l) => l.match_id !== ev.match_id || l.team_id !== ev.team_id,
          ),
          ...ev.lineup_before,
        ];
      d.events = d.events.map((e) =>
        e.id === p.id ? { ...e, deleted_at: op.createdAt } : e,
      );
      break;
    }
    case "lineup.save":
      d.lineups = [
        ...d.lineups.filter(
          (l) => !(l.match_id === p.match_id && l.team_id === p.team_id),
        ),
        ...(p.players as Lineup[]).map((l) => ({
          ...l,
          match_id: p.match_id as string,
          team_id: p.team_id as string,
          formation: p.formation as string,
          played: l.role === "starter",
        })),
      ];
      break;
    case "potm.save":
      d.potm = [
        ...d.potm.filter((x) => x.match_id !== p.match_id),
        p as unknown as Snapshot["potm"][number],
      ];
      break;
    case "awards.save":
      d.weeklyTeams = [
        ...d.weeklyTeams.filter((x) => x.week !== p.week),
        { ...p, tournament_id: op.tournamentId } as unknown as WeeklyTeam,
      ];
      break;
  }
  return d;
}
export function project(
  base: Snapshot,
  operations: Operation[],
  owner: string,
) {
  return operations
    .filter((o) => o.owner === owner && o.tournamentId === base.tournament.id)
    .reduce(applyLocal, base);
}

// Durable-before-visible writes, serial persistence and a single replay worker.
export class DurableQueue {
  private tail: Promise<unknown> = Promise.resolve();
  private syncing = false;
  constructor(
    private port: {
      read: () => { base: Snapshot; ops: Operation[] };
      write: (
        state: { base: Snapshot; ops: Operation[] },
        intent?: QueueWrite,
      ) => Promise<void | boolean>;
      send: (op: Operation) => Promise<{ id: string }>;
      canSync: () => boolean;
      owner: () => string;
    },
  ) {}
  enqueue(op: Operation) {
    return this.serial(async () => {
      const s = this.port.read();
      await this.port.write(
        { ...s, ops: [...s.ops, op] },
        { type: "enqueue", op },
      );
    });
  }
  replaceBase(base: Snapshot, accept: () => boolean = () => true) {
    return this.serial(async () => {
      if (!accept()) return false;
      const accepted = await this.port.write(
        { base, ops: this.port.read().ops },
        { type: "snapshot" },
      );
      return accepted !== false;
    });
  }
  remove(id: string) {
    return this.serial(async () => {
      const s = this.port.read();
      await this.port.write(
        {
          ...s,
          ops: s.ops.filter(
            (o) => o.id !== id || o.owner !== this.port.owner(),
          ),
        },
        { type: "discard", id, owner: this.port.owner() },
      );
    });
  }
  private serial<T>(fn: () => Promise<T>) {
    const next = this.tail.then(fn);
    this.tail = next.catch(() => {});
    return next;
  }
  async flush() {
    if (this.syncing) return;
    this.syncing = true;
    try {
      while (this.port.canSync()) {
        await this.tail;
        const op = this.port
          .read()
          .ops.find((o) => o.owner === this.port.owner());
        if (!op) break;
        let receipt: { id: string };
        try {
          receipt = await this.port.send(op);
          if (receipt.id !== op.id)
            throw Error("Server did not confirm this operation");
        } catch (error) {
          await this.serial(async () => {
            const s = this.port.read();
            await this.port.write(
              {
                ...s,
                ops: s.ops.map((o) =>
                  o.id === op.id
                    ? {
                        ...o,
                        error:
                          error instanceof Error
                            ? error.message
                            : "Sync failed",
                      }
                    : o,
                ),
              },
              {
                type: "error",
                id: op.id,
                error: error instanceof Error ? error.message : "Sync failed",
              },
            );
          });
          break;
        }
        await this.serial(async () => {
          const s = this.port.read();
          await this.port.write(
            {
              base:
                s.base.tournament.id === op.tournamentId
                  ? applyLocal(s.base, op)
                  : s.base,
              ops: s.ops.filter((o) => o.id !== op.id),
            },
            { type: "ack", op },
          );
        });
      }
    } finally {
      this.syncing = false;
    }
  }
}
