import type { Lineup, Position } from "./types";

export type PitchPoint = { x: number; y: number };
type TacticalPlayer = { id: string; position: Position; point?: PitchPoint };

const rowDepth: Record<Position, number> = { FW: 14, MF: 38, DF: 62, GK: 88 };

export function pitchPointFor(line: Lineup): PitchPoint | undefined {
  if (typeof line.pitch_x === "number" && typeof line.pitch_y === "number")
    return { x: line.pitch_x, y: line.pitch_y };
}

export function constrainPitchPoint(
  point: PitchPoint,
  position: Position,
): PitchPoint {
  const keeper = position === "GK";
  return {
    x: Math.round(
      Math.max(keeper ? 29 : 0, Math.min(keeper ? 71 : 100, point.x)),
    ),
    y: Math.round(
      Math.max(keeper ? 81 : 0, Math.min(keeper ? 96 : 100, point.y)),
    ),
  };
}

export function positionLineup<T extends TacticalPlayer>(players: T[]) {
  return players.map((player) => {
    const row = players.filter((item) => item.position === player.position);
    const point = player.point ?? {
      x: (100 * (row.indexOf(player) + 1)) / (row.length + 1),
      y: rowDepth[player.position],
    };
    return { ...player, point: constrainPitchPoint(point, player.position) };
  });
}

export function suggestTactics(players: TacticalPlayer[]) {
  const outfield = positionLineup(players).filter(
    (player) => player.position !== "GK",
  );
  if (!outfield.length) return null;
  const widths = outfield.map(({ point }) => point.x);
  const depths = outfield.map(({ point }) => point.y);
  const averageDepth =
    depths.reduce((sum, depth) => sum + depth, 0) / depths.length;
  const rows = [
    depths.filter((depth) => depth > 57).length,
    depths.filter((depth) => depth >= 32 && depth <= 57).length,
    depths.filter((depth) => depth < 32).length,
  ];
  const style =
    averageDepth > 59
      ? "Compact defence"
      : averageDepth < 33
        ? "Front-foot attack"
        : Math.max(...widths) - Math.min(...widths) >= 49
          ? "Wide build-up"
          : "Balanced play";
  return { formation: `${rows.join("-")} ${style}`, style };
}
