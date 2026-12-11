import type { QueueWrite } from "./persistence";
import { hasUnnamedGoalkeeper, lineupPosition, trackedScore } from "./football";
import { constrainPitchPoint, pitchPointFor } from "./tactics";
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
type SquadEntry = Pick<Player, "id" | "name">;

function appendSquad(players: Player[], teamId: string, entries: SquadEntry[]) {
  const existing = new Set(players.map((player) => player.id));
  const nextOrder = players.reduce(
    (next, player) =>
      player.team_id === teamId ? Math.max(next, player.sort_order + 1) : next,
    0,
  );
  return [
    ...players,
    ...entries
      .filter((entry) => !existing.has(entry.id))
      .map((entry, index) => ({
        ...entry,
        team_id: teamId,
        shirt_number: null,
        position: null,
        is_captain: false,
        sort_order: nextOrder + index,
      })),
  ];
}
export function applyLocal(data: Snapshot, op: Operation): Snapshot {
  const d = JSON.parse(JSON.stringify(data)) as Snapshot,
    p = op.payload as Record<string, unknown> & { id: string };
  switch (op.kind) {
    case "tournament.defaults":
      d.tournament = { ...d.tournament, ...p };
      break;
    case "team.register":
    case "team.save": {
      const { players, ...team } = p;
      d.teams = upsert(d.teams, {
        ...team,
        tournament_id: op.tournamentId,
      } as Team);
      if (op.kind === "team.register")
        d.players = appendSquad(d.players, p.id, players as SquadEntry[]);
      break;
    }
    case "player.save":
      d.players = upsert(d.players, p as unknown as Player);
      break;
    case "squad.add":
      d.players = appendSquad(d.players, p.id, p.players as SquadEntry[]);
      break;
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
    case "match.finish": {
      const match = d.matches.find((m) => m.id === p.id);
      if (!match || match.status === "finished") break;
      const additions = p.goals as Pick<
        MatchEvent,
        "id" | "team_id" | "player_id"
      >[];
      const assignments = p.attributions as Pick<
        MatchEvent,
        "id" | "player_id"
      >[];
      const totals = trackedScore(match, d.events);
      if (
        !p.manual_only &&
        (totals.home +
          additions.filter((goal) => goal.team_id === match.home_team_id)
            .length !==
          p.home_score ||
          totals.away +
            additions.filter((goal) => goal.team_id === match.away_team_id)
              .length !==
            p.away_score ||
          assignments.some(
            (assignment) =>
              !d.events.some(
                (event) =>
                  event.id === assignment.id &&
                  !event.deleted_at &&
                  event.player_id === null,
              ),
          ))
      )
        break;
      d.matches = upsert(d.matches, {
        id: match.id,
        status: "finished",
        timer_state: "ended",
        period: 3,
        timer_started_at: null,
        elapsed_ms: p.elapsed_ms as number,
        added_played_ms: p.added_played_ms as number,
        score_override_home: p.manual_only ? (p.home_score as number) : null,
        score_override_away: p.manual_only ? (p.away_score as number) : null,
      });
      d.events = d.events.map((event) => {
        const assignment = assignments.find((entry) => entry.id === event.id);
        return assignment
          ? { ...event, player_id: assignment.player_id }
          : event;
      });
      for (const goal of additions) {
        d.events = upsert(d.events, {
          ...goal,
          match_id: match.id,
          type: "goal",
          minute: 300,
          period: match.half,
          is_own_goal: false,
          is_penalty: false,
          assist_player_id: null,
          player_on_id: null,
          created_at: op.createdAt,
          deleted_at: null,
          recorded_at_full_time: true,
        });
      }
      break;
    }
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
      if (p.type === "sub") {
        const outgoing = d.lineups.find(
          (l) =>
            l.match_id === p.match_id &&
            l.team_id === p.team_id &&
            l.player_id === p.player_id,
        );
        const slot =
          outgoing &&
          lineupPosition(
            outgoing,
            d.players.find((player) => player.id === p.player_id),
          );
        d.lineups = d.lineups.map((l) =>
          l.match_id === p.match_id && l.team_id === p.team_id
            ? l.player_id === p.player_id
              ? { ...l, role: "sub" }
              : l.player_id === p.player_on_id
                ? {
                    ...l,
                    role: "starter",
                    played: true,
                    slot: slot ?? l.slot,
                    ...(outgoing
                      ? {
                          pitch_x: outgoing.pitch_x ?? null,
                          pitch_y: outgoing.pitch_y ?? null,
                        }
                      : {}),
                  }
                : l
            : l,
        );
      }
      break;
    case "event.patch":
      d.events = upsert(d.events, {
        ...p,
        ...(p.minute !== undefined ? { recorded_at_full_time: false } : {}),
      } as Partial<MatchEvent> & { id: string });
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
    case "lineup.save": {
      const players = (p.players as Lineup[]).map((line) => {
        const point = pitchPointFor(line);
        if (!point) return line;
        const position = lineupPosition(
          line,
          d.players.find((player) => player.id === line.player_id),
        );
        const adjusted = constrainPitchPoint(point, position);
        return { ...line, pitch_x: adjusted.x, pitch_y: adjusted.y };
      });
      d.lineups = [
        ...d.lineups.filter(
          (l) => !(l.match_id === p.match_id && l.team_id === p.team_id),
        ),
        ...players.map((l) => ({
          ...l,
          match_id: p.match_id as string,
          team_id: p.team_id as string,
          formation: p.formation as string,
          played: l.role === "starter",
        })),
      ];
      const match = d.matches.find((m) => m.id === p.match_id);
      if (match) {
        const side =
          p.team_id === match.home_team_id
            ? "home_unnamed_goalkeeper"
            : "away_unnamed_goalkeeper";
        const starters = players.filter((player) => player.role === "starter");
        const namedKeeper = starters.some(
          (line) =>
            lineupPosition(
              line,
              d.players.find((player) => player.id === line.player_id),
            ) === "GK",
        );
        const requested =
          typeof p.unnamed_goalkeeper === "boolean"
            ? p.unnamed_goalkeeper
            : hasUnnamedGoalkeeper(match, p.team_id as string);
        match[side] = requested && starters.length > 0 && !namedKeeper;
        const styleField =
          p.team_id === match.home_team_id
            ? "home_playing_style"
            : "away_playing_style";
        if (!players.length) match[styleField] = null;
        else if (typeof p.playing_style === "string")
          match[styleField] = p.playing_style.trim() || null;
      }
      break;
    }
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
