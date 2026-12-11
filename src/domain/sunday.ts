export function playerNames(text: string) {
  return text
    .split(/\r?\n/)
    .map((name) => name.trim())
    .filter(Boolean);
}

export function drawSundayTeams(names: string[], random = Math.random) {
  const shuffled = [...names];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return [
    shuffled.filter((_, i) => i % 2 === 0),
    shuffled.filter((_, i) => i % 2 === 1),
  ] as const;
}
import type { Match, Position } from "./types";

export type SundaySetup = Pick<
  Match,
  "format" | "duration_minutes" | "halftime_minutes" | "pitch"
> & {
  name: string;
  home_name: string;
  away_name: string;
  home_players: string[];
  away_players: string[];
  home_registered: string[];
  away_registered: string[];
  home_sunday_players?: string[];
  away_sunday_players?: string[];
  side_size: number;
};

export function exhibitionStarters<T extends { position: Position | null }>(
  players: T[],
  sideSize: number,
) {
  const keeper = players.find((player) => player.position === "GK");
  const outfield = players.filter((player) => player.position !== "GK");
  return { keeper, outfield: outfield.slice(0, sideSize - 1) };
}

export function defaultOutfield(count: number): Position[] {
  const rows: Position[] = ["DF", "MF", "FW", "DF", "MF"];
  return Array.from({ length: count }, (_, index) => rows[index % rows.length]);
}
