import type {
  AwardSlot,
  Lineup,
  Match,
  MatchEvent,
  Player,
  Position,
  Snapshot,
  Team,
} from "./types";

export function lineupPosition(line: Lineup, player?: Player): Position {
  const slot = line.slot;
  if (slot === "GK" || slot === "DF" || slot === "MF" || slot === "FW")
    return slot;
  return player?.position ?? "MF";
}

export function hasUnnamedGoalkeeper(match: Match, teamId: string) {
  return teamId === match.home_team_id
    ? match.home_unnamed_goalkeeper === true
    : teamId === match.away_team_id && match.away_unnamed_goalkeeper === true;
}

export function score(match: Match, events: MatchEvent[]) {
  if (match.score_override_home !== null && match.score_override_away !== null)
    return {
      home: match.score_override_home,
      away: match.score_override_away,
      manual: true,
    };
  return { ...trackedScore(match, events), manual: false };
}

export function trackedScore(match: Match, events: MatchEvent[]) {
  let home = 0,
    away = 0;
  for (const e of events) {
    if (e.match_id !== match.id || e.type !== "goal" || e.deleted_at) continue;
    const homeGoal = (e.team_id === match.home_team_id) !== e.is_own_goal;
    if (homeGoal) home++;
    else away++;
  }
  return { home, away };
}

export function eventTimeLabel(event: MatchEvent) {
  return event.recorded_at_full_time ? "FT" : `${event.minute}′`;
}
export function standings(data: Snapshot) {
  const plan = data.tournament.competition;
  if (plan?.format === "knockout") return [];
  const includedMatches = plan
    ? new Set(plan.fixtures.map((fixture) => fixture.match_id))
    : undefined;
  const teams = plan ? new Set(plan.team_ids) : undefined;
  return data.teams
    .filter((team) => !teams || teams.has(team.id))
    .map((t) => {
      let played = 0,
        won = 0,
        drawn = 0,
        lost = 0,
        gf = 0,
        ga = 0;
      for (const m of data.matches) {
        if (
          m.status !== "finished" ||
          (includedMatches && !includedMatches.has(m.id)) ||
          ![m.home_team_id, m.away_team_id].includes(t.id)
        )
          continue;
        const s = score(m, data.events);
        const a = m.home_team_id === t.id ? s.home : s.away,
          b = m.home_team_id === t.id ? s.away : s.home;
        played++;
        gf += a;
        ga += b;
        if (a > b) won++;
        else if (a === b) drawn++;
        else lost++;
      }
      return {
        ...t,
        played,
        won,
        drawn,
        lost,
        gf,
        ga,
        gd: gf - ga,
        points: won * 3 + drawn,
      };
    })
    .sort(
      (a, b) =>
        b.points - a.points ||
        b.gd - a.gd ||
        b.gf - a.gf ||
        a.name.localeCompare(b.name) ||
        a.id.localeCompare(b.id),
    );
}
export function tournamentStandings(data: Snapshot, useServer = true) {
  const local = standings(data);
  if (!useServer || !data.serverStandings) return local;
  const teams = new Map(local.map((team) => [team.id, team]));
  return data.serverStandings.flatMap((row) => {
    const team = teams.get(row.team_id);
    return team
      ? [
          {
            ...team,
            played: row.played,
            gf: row.goals_for ?? team.gf,
            ga: row.goals_against ?? team.ga,
            gd: row.goal_difference,
            points: row.points,
          },
        ]
      : [];
  });
}

export function scoringLeaders(
  data: Snapshot,
  metric: "goals" | "assists",
  useServer = true,
) {
  const players = new Map(data.players.map((player) => [player.id, player]));
  const stats =
    useServer && data.serverStats
      ? data.serverStats.flatMap((row) => {
          const player = players.get(row.id);
          return player
            ? [{ ...player, goals: row.goals, assists: row.assists }]
            : [];
        })
      : playerStats(data);
  return stats
    .filter((player) => player[metric] > 0)
    .sort((a, b) => b[metric] - a[metric] || a.name.localeCompare(b.name));
}

export function playerStats(data: Snapshot, week?: number) {
  return data.players.map((p) => {
    let goals = 0,
      assists = 0,
      potm = 0,
      cleanSheets = 0,
      appearances = 0;
    for (const m of data.matches) {
      if (
        m.status !== "finished" ||
        (week !== undefined && m.week !== week) ||
        ![m.home_team_id, m.away_team_id].includes(p.team_id)
      )
        continue;
      const lineup = data.lineups.filter(
        (l) => l.match_id === m.id && l.team_id === p.team_id,
      );
      const played =
        !lineup.length || lineup.some((l) => l.player_id === p.id && l.played);
      if (played) appearances++;
      const s = score(m, data.events);
      if (!s.manual)
        for (const e of data.events) {
          if (e.match_id !== m.id || e.type !== "goal" || e.deleted_at)
            continue;
          if (e.player_id === p.id && !e.is_own_goal) goals++;
          if (e.assist_player_id === p.id) assists++;
        }
      if (data.potm.some((v) => v.match_id === m.id && v.player_id === p.id))
        potm++;
      if (
        played &&
        ["GK", "DF"].includes(p.position ?? "") &&
        (p.team_id === m.home_team_id ? s.away : s.home) === 0
      )
        cleanSheets++;
    }
    return {
      ...p,
      goals,
      assists,
      potm,
      cleanSheets,
      appearances,
      points: goals * 3 + assists * 2 + potm * 3 + cleanSheets * 2,
    };
  });
}
export function suggestTeam(
  data: Snapshot,
  formation = "4-3-3",
  week?: number,
): AwardSlot[] {
  const out: AwardSlot[] = [];
  const counts = formation.split("-").map(Number);
  const positions: [string, number][] = [
    ["GK", 1],
    ["DF", counts[0]],
    ["MF", counts[1]],
    ["FW", counts[2]],
  ];
  const stats = playerStats(data, week)
    .filter((p) => p.appearances > 0)
    .sort(
      (a, b) =>
        b.points - a.points ||
        b.goals - a.goals ||
        b.assists - a.assists ||
        a.name.localeCompare(b.name) ||
        a.id.localeCompare(b.id),
    );
  for (const [pos, n] of positions)
    for (const p of stats.filter((p) => p.position === pos).slice(0, n))
      out.push({ position: pos as AwardSlot["position"], player_id: p.id });
  return out;
}
export function eligible(data: Snapshot, m: Match, teamId?: string): Player[] {
  const sides = teamId ? [teamId] : [m.home_team_id, m.away_team_id];
  return data.players
    .filter(
      (p) =>
        sides.includes(p.team_id) &&
        (!data.lineups.some(
          (l) => l.match_id === m.id && l.team_id === p.team_id,
        ) ||
          data.lineups.some(
            (l) => l.match_id === m.id && l.player_id === p.id,
          )),
    )
    .sort((a, b) => a.sort_order - b.sort_order);
}
export const teamFor = (data: Snapshot, id: string): Team | undefined =>
  data.teams.find((t) => t.id === id);
export const playerName = (data: Snapshot, id: string | null) =>
  data.players.find((p) => p.id === id)?.name ?? "Unassigned";

export function clock(m: Match, now = Date.now()) {
  const ticking = m.timer_state === "running" || m.timer_state === "halftime";
  const elapsed = Math.max(
    0,
    m.elapsed_ms +
      (ticking && m.timer_started_at
        ? now - Date.parse(m.timer_started_at)
        : 0),
  );
  const length =
    (m.timer_state === "halftime" ? m.halftime_minutes : m.duration_minutes) *
    60000;
  const remaining =
      m.timer_state === "ended" ? 0 : Math.max(0, length - elapsed),
    overtime = Math.max(0, elapsed - length);
  const seconds = Math.ceil(remaining / 1000),
    added = Math.ceil(overtime / 60000);
  const totalElapsed =
    (m.format === "two_halves" && m.half === 2 ? m.duration_minutes : 0) *
      60000 +
    elapsed;
  return {
    elapsed,
    remaining,
    overtime,
    added,
    minute: Math.min(
      300,
      m.timer_state === "halftime"
        ? m.duration_minutes
        : Math.floor(totalElapsed / 60000),
    ),
    text: `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`,
    timeUp: elapsed >= length,
    addedTimeRemaining: Math.max(
      0,
      length + m.added_time_minutes * 60000 - elapsed,
    ),
  };
}
export function clockAction(
  m: Match,
  action: "start" | "pause" | "resume" | "half" | "second" | "end" | "add",
  now: number,
): Partial<Match> {
  const time = clock(m, now);
  const anchor = new Date(now).toISOString();
  if (action === "add")
    return { added_time_minutes: Math.min(60, m.added_time_minutes + 1) };
  if (action === "end")
    return {
      status: "finished",
      timer_state: "ended",
      elapsed_ms: time.elapsed,
      timer_started_at: null,
      period: 3,
      added_played_ms:
        (m.added_played_ms ?? 0) +
        (m.timer_state === "halftime" ? 0 : time.overtime),
    };
  if (action === "half") {
    if (m.format !== "two_halves" || m.period !== 1)
      throw Error("No half-time in this format");
    return {
      timer_state: "halftime",
      timer_started_at: anchor,
      elapsed_ms: 0,
      added_played_ms: (m.added_played_ms ?? 0) + time.overtime,
    };
  }
  if (action === "pause")
    return {
      timer_state: "paused",
      elapsed_ms: time.elapsed,
      timer_started_at: null,
    };
  if (action === "resume")
    return { timer_state: "running", timer_started_at: anchor };
  if (action === "second") {
    if (m.format !== "two_halves") throw Error("No second half");
    return {
      period: 2,
      half: 2,
      timer_state: "running",
      timer_started_at: anchor,
      elapsed_ms: 0,
      added_time_minutes: 0,
    };
  }
  return {
    status: "live",
    timer_state: "running",
    started_at: anchor,
    timer_started_at: anchor,
    elapsed_ms: 0,
  };
}
