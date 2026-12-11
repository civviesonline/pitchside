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

type FormationPreset = {
  name: string;
  rows: readonly number[];
};

const classicShapes: Record<number, readonly (readonly number[])[]> = {
  4: [
    [2, 1, 1],
    [1, 2, 1],
    [2, 2],
  ],
  5: [
    [2, 2, 1],
    [2, 1, 2],
    [1, 3, 1],
    [3, 1, 1],
  ],
  6: [
    [3, 2, 1],
    [2, 3, 1],
    [2, 2, 2],
  ],
  7: [
    [3, 3, 1],
    [3, 2, 2],
    [2, 3, 2],
  ],
  8: [
    [3, 3, 2],
    [3, 2, 3],
    [4, 3, 1],
  ],
  10: [
    [4, 3, 3],
    [4, 2, 3, 1],
    [4, 4, 2],
    [3, 5, 2],
    [3, 4, 3],
  ],
};

export function formationPresets(outfield: number): FormationPreset[] {
  const middle = Math.floor(outfield / 3);
  const balanced = [outfield - middle * 2, middle, middle].filter(Boolean);
  return (classicShapes[outfield] ?? [balanced]).map((rows) => ({
    name: rows.join("-"),
    rows,
  }));
}

const roleRank: Record<Position, number> = { GK: 0, DF: 1, MF: 2, FW: 3 };

export function arrangeFormation<T extends TacticalPlayer>(
  players: T[],
  preset: FormationPreset,
  preservePlaced = false,
): (Omit<T, "position" | "point"> & {
  position: Position;
  point?: PitchPoint;
})[] {
  const slots = preset.rows.flatMap((count, row) => {
    const last = preset.rows.length - 1;
    const position: Position =
      row === 0 ? (last === 0 ? "MF" : "DF") : row === last ? "FW" : "MF";
    const depth = last ? 66 - (50 * row) / last : 41;
    return Array.from({ length: count }, (_, index) => ({
      position,
      point: constrainPitchPoint(
        { x: (100 * (index + 1)) / (count + 1), y: depth },
        position,
      ),
    }));
  });

  slots.sort((a, b) => Math.abs(a.point.x - 50) - Math.abs(b.point.x - 50));

  if (preservePlaced) {
    for (const player of players) {
      const point = player.point;
      if (!point) continue;
      const taken = slots.findIndex(
        (slot) => slot.point.x === point.x && slot.point.y === point.y,
      );
      if (taken >= 0) slots.splice(taken, 1);
    }
  }

  const arranged = new Map<T, (typeof slots)[number]>();
  const unplaced = players.filter(
    (player) => player.position !== "GK" && (!preservePlaced || !player.point),
  );
  // Keep natural roles where possible before filling any remaining positions.
  const assign = (player: T, index: number) => {
    const [slot] = slots.splice(index, 1);
    arranged.set(player, slot);
  };
  for (const player of unplaced) {
    const index = slots.findIndex((slot) => slot.position === player.position);
    if (index >= 0) assign(player, index);
  }
  for (const player of unplaced) {
    if (arranged.has(player) || slots.length === 0) continue;
    const rank = roleRank[player.position];
    const index = slots.reduce(
      (best, slot, index) =>
        Math.abs(roleRank[slot.position] - rank) <
        Math.abs(roleRank[slots[best].position] - rank)
          ? index
          : best,
      0,
    );
    assign(player, index);
  }
  return players.map((player) => {
    if (preservePlaced && player.point) return player;
    const slot = arranged.get(player);
    if (slot) return { ...player, ...slot };
    return player.position === "GK"
      ? { ...player, point: { x: 50, y: 88 } }
      : player;
  });
}

export function pitchRole(position: Position, point?: PitchPoint) {
  if (!point || position === "GK") return position;
  const flank = point.x < 34 ? "L" : point.x > 66 ? "R" : "";
  if (position === "DF") return flank ? flank + "B" : "CB";
  if (position === "FW")
    return point.x < 30 ? "LW" : point.x > 70 ? "RW" : "CF";
  if (point.y < 34) return "AM";
  if (point.y > 48) return "DM";
  return flank ? flank + "M" : "CM";
}
