import { validWhatsAppPhone } from "../domain/sunday-league";
import { eventTimeLabel, playerName, score, teamFor } from "../domain/football";
import type { Match, Snapshot } from "../domain/types";

export type ShareRow = { name: string; detail?: string; value?: string };
export type TournamentShareCard = {
  category: string;
  title: string;
  tournament: string;
  rows: ShareRow[];
  note?: string;
};

export function tournamentShareText(
  card: TournamentShareCard,
  status?: string,
) {
  return [
    card.tournament,
    card.title,
    status,
    "",
    ...card.rows.map(({ name, value, detail }) =>
      [name, value, detail].filter(Boolean).join(" · "),
    ),
    card.note ? "\n" + card.note : undefined,
    "\nShared from Pitchside",
  ]
    .filter((line) => line !== undefined)
    .join("\n");
}

export function whatsappUrl(message: string, internationalPhone?: string) {
  const url = new URL("https://wa.me/");
  if (internationalPhone) {
    if (!validWhatsAppPhone(internationalPhone))
      throw Error("Use a WhatsApp number with the country code.");
    url.pathname = internationalPhone.slice(1);
  }
  url.searchParams.set("text", message);
  return url.href;
}

const kickoff = (match: Match) =>
  new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(new Date(match.kickoff_at));

export function fixturesShare(
  data: Snapshot,
  matches: Match[],
): TournamentShareCard {
  return {
    category: "Fixtures",
    title: "Upcoming fixtures",
    tournament: data.tournament.name,
    rows: matches.map((match) => ({
      name: `${teamFor(data, match.home_team_id)?.name ?? "Home"} vs ${teamFor(data, match.away_team_id)?.name ?? "Away"}`,
      detail: `${kickoff(match)} · ${match.pitch}`,
    })),
  };
}

export function matchShare(data: Snapshot, match: Match): TournamentShareCard {
  const home = teamFor(data, match.home_team_id)?.name ?? "Home";
  const away = teamFor(data, match.away_team_id)?.name ?? "Away";
  const totals = score(match, data.events);
  const potm = data.potm.find((award) => award.match_id === match.id);
  const goals = data.events
    .filter(
      (event) =>
        event.match_id === match.id &&
        event.type === "goal" &&
        !event.deleted_at,
    )
    .sort((left, right) => left.minute - right.minute);
  return {
    category: "Matchday",
    title:
      match.status === "finished"
        ? "Full-time result"
        : match.status === "live"
          ? "Live score"
          : "Upcoming match",
    tournament: data.tournament.name,
    rows: [
      {
        name:
          match.status === "scheduled"
            ? `${home} vs ${away}`
            : `${home} ${totals.home}:${totals.away} ${away}`,
        detail:
          match.status === "scheduled"
            ? `${kickoff(match)} · ${match.pitch}`
            : match.pitch,
      },
      ...(potm
        ? [
            {
              name: "Player of the Match",
              detail: playerName(data, potm.player_id),
            },
          ]
        : []),
      ...(!totals.manual
        ? goals.map((event) => ({
            name: `${eventTimeLabel(event)} ${event.player_id ? playerName(data, event.player_id) : "Goal"}${event.is_own_goal ? " (own goal)" : event.is_penalty ? " (penalty)" : ""}`,
            detail: [
              teamFor(data, event.team_id)?.name,
              event.assist_player_id
                ? `Assist: ${playerName(data, event.assist_player_id)}`
                : undefined,
            ]
              .filter(Boolean)
              .join(" · "),
          }))
        : []),
    ],
    note: totals.manual
      ? "Manual score. Individual goal totals are excluded."
      : undefined,
  };
}
