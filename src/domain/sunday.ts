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
import type { Match } from "./types";

export type SundaySetup = Pick<
  Match,
  "format" | "duration_minutes" | "halftime_minutes" | "pitch"
> & {
  name: string;
  home_name: string;
  away_name: string;
  home_players: string[];
  away_players: string[];
};
