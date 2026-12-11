import {
  eligible,
  eventTimeLabel,
  score,
  standings,
  teamFor,
} from "./football";
import { localDate } from "./sunday-league";
import type { Match, Snapshot } from "./types";

const teamName = (data: Snapshot, id: string) =>
  teamFor(data, id)?.name ?? "Team";

export function finalScoreLine(data: Snapshot, match: Match) {
  const { home, away } = score(match, data.events);
  return `${teamName(data, match.home_team_id)} ${home}–${away} ${teamName(data, match.away_team_id)}`;
}

export function matchRecapFacts(data: Snapshot, match: Match, photos: number) {
  const result = score(match, data.events);
  const goals = result.manual
    ? []
    : data.events
        .filter(
          (event) =>
            event.match_id === match.id &&
            event.type === "goal" &&
            !event.deleted_at &&
            event.player_id,
        )
        .sort(
          (a, b) =>
            a.minute - b.minute || a.created_at.localeCompare(b.created_at),
        )
        .slice(0, 30)
        .flatMap((event) => {
          const player = data.players.find(
            (entry) => entry.id === event.player_id,
          );
          return player
            ? [
                `${player.name} · ${teamName(data, event.team_id)} · ${eventTimeLabel(event)}${event.is_own_goal ? " (own goal)" : ""}`,
              ]
            : [];
        });
  const plan = data.tournament.competition;
  const slot =
    plan?.format === "knockout"
      ? plan.fixtures.find((fixture) => fixture.match_id === match.id)
      : undefined;
  const winner = slot?.winner_team_id
    ? teamName(data, slot.winner_team_id)
    : undefined;
  const final =
    slot && !plan?.fixtures.some((fixture) => fixture.round > slot.round);
  const table = data.tournament.is_sunday_match
    ? []
    : standings(data)
        .filter((team) =>
          [match.home_team_id, match.away_team_id].includes(team.id),
        )
        .map((team) => `${team.name} · ${team.points} points`);
  return [
    data.tournament.name,
    `Full time · ${finalScoreLine(data, match)}`,
    winner && (final ? `Champion · ${winner}` : `${winner} advance`),
    winner &&
      slot?.decided_on_penalties &&
      result.home === result.away &&
      `${winner} win on penalties`,
    ...goals,
    ...table,
    photos > 0 &&
      `${photos} match ${photos === 1 ? "photo" : "photos"} in the report`,
  ]
    .filter(Boolean)
    .join("\n");
}

export function roundupFacts(data: Snapshot, date: string) {
  const played = data.matches.filter(
    (match) =>
      match.status === "finished" &&
      localDate(new Date(match.kickoff_at)) === date,
  );
  if (!played.length) return "";
  const latest = [...played].sort((a, b) =>
    a.kickoff_at.localeCompare(b.kickoff_at),
  );
  const all = [...data.matches].sort((a, b) =>
    a.kickoff_at.localeCompare(b.kickoff_at),
  );
  const upcoming = all
    .filter(
      (match) =>
        match.status === "scheduled" &&
        localDate(new Date(match.kickoff_at)) >= date,
    )
    .slice(0, 4);
  const table = standings({
    ...data,
    matches: data.matches.filter(
      (match) => localDate(new Date(match.kickoff_at)) <= date,
    ),
  })
    .filter((team) => team.played > 0)
    .slice(0, 3);
  const counted = new Set(
    latest
      .filter((match) => !score(match, data.events).manual)
      .map((match) => match.id),
  );
  const goals = new Map<string, number>();
  for (const event of data.events) {
    if (
      counted.has(event.match_id) &&
      event.type === "goal" &&
      !event.deleted_at &&
      !event.is_own_goal &&
      event.player_id
    )
      goals.set(event.player_id, (goals.get(event.player_id) ?? 0) + 1);
  }
  const scorers = data.players
    .filter((player) => goals.has(player.id))
    .sort(
      (a, b) =>
        (goals.get(b.id) ?? 0) - (goals.get(a.id) ?? 0) ||
        a.name.localeCompare(b.name),
    )
    .slice(0, 3)
    .map(
      (player) =>
        `${player.name} · ${goals.get(player.id)} ${goals.get(player.id) === 1 ? "goal" : "goals"}`,
    );
  const plan = data.tournament.competition;
  const bracket =
    plan?.format === "knockout"
      ? latest.flatMap((match) => {
          const slot = plan.fixtures.find(
            (fixture) => fixture.match_id === match.id,
          );
          if (!slot?.winner_team_id) return [];
          const final = !plan.fixtures.some(
            (fixture) => fixture.round > slot.round,
          );
          return [
            `${teamName(data, slot.winner_team_id)} ${final ? "win the tournament" : "advance"}`,
          ];
        })
      : [];
  return [
    data.tournament.name,
    `Matchday roundup · ${date}`,
    ...latest.map((match) => finalScoreLine(data, match)),
    ...bracket,
    table.length ? "\nLeague table" : "",
    ...table.map(
      (team, index) =>
        `${index + 1}. ${team.name} · ${team.points} pts · GD ${team.gd}`,
    ),
    scorers.length ? "\nGoalscorers" : "",
    ...scorers,
    upcoming.length ? "\nUp next" : "",
    ...upcoming.map(
      (match) =>
        `${teamName(data, match.home_team_id)} vs ${teamName(data, match.away_team_id)} · ${new Date(match.kickoff_at).toLocaleString()} · ${match.pitch}`,
    ),
  ]
    .filter(Boolean)
    .join("\n");
}

export function rosterNames(source: string) {
  return source
    .split(/\r?\n/)
    .map((line) =>
      line
        .trim()
        .replace(/^(?:[-*•]\s*|\d{1,2}[.)-]\s*)/, "")
        .trim(),
    )
    .filter(Boolean);
}

export function duplicateRosterNames(names: string[], existing: string[] = []) {
  const normalize = (name: string) =>
    name.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ");
  const seen = new Set(existing.map(normalize));
  const duplicates = new Set<string>();
  for (const name of names) {
    const label = normalize(name);
    if (seen.has(label)) duplicates.add(name);
    seen.add(label);
  }
  return [...duplicates];
}

const speechWords = (text: string) =>
  ` ${text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Mark}/gu, "")
    .replace(/[^\p{Letter}\p{Number}]+/gu, " ")
    .trim()} `;

export function suggestedGoal(
  data: Snapshot,
  match: Match,
  transcript: string,
) {
  const words = speechWords(transcript);
  if (
    !/\bgoal\b/.test(words) ||
    /\b(no|not|offside|cancel|disallowed|missed|own)\b/.test(words)
  )
    return { team: "", player: "" };
  const sides = [match.home_team_id, match.away_team_id];
  const explicitTeams = sides.filter((id, index) => {
    const team = teamFor(data, id);
    const aliases = [
      team?.name,
      team?.short_code,
      index === 0 ? "home" : "away",
    ];
    return aliases.some((alias) => alias && words.includes(speechWords(alias)));
  });
  const matchedTeams = explicitTeams.length
    ? explicitTeams
    : sides.filter((id) => {
        const leadingName = teamFor(data, id)?.name.trim().split(/\s+/)[0];
        return (
          leadingName &&
          leadingName.length >= 4 &&
          words.includes(speechWords(leadingName))
        );
      });
  const players = eligible(data, match);
  const matchedPlayers = players.filter((player) =>
    words.includes(speechWords(player.name)),
  );
  const possiblePlayerTeams = new Set(
    matchedPlayers.map((player) => player.team_id),
  );
  const team =
    matchedTeams.length === 1
      ? matchedTeams[0]
      : matchedTeams.length === 0 && possiblePlayerTeams.size === 1
        ? matchedPlayers[0].team_id
        : "";
  if (!team || matchedPlayers.some((player) => player.team_id !== team))
    return { team: "", player: "" };
  const names = players.filter((player) => player.team_id === team);
  const firstNames = names.filter((player) =>
    words.includes(speechWords(player.name.split(" ")[0])),
  );
  const player =
    matchedPlayers.length === 1
      ? matchedPlayers[0].id
      : matchedPlayers.length === 0 && firstNames.length === 1
        ? firstNames[0].id
        : "";
  const spokenMinute = words.match(
    /\b(?:minute (\d{1,3})|(\d{1,3})(?:st|nd|rd|th)? minute)\b/,
  );
  const value = spokenMinute
    ? Number(spokenMinute[1] ?? spokenMinute[2])
    : undefined;
  return {
    team,
    player,
    minute: value !== undefined && value <= 300 ? value : undefined,
  };
}
