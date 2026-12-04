import type { Match, Snapshot } from "../domain/types";
import { score, playerName, teamFor } from "../domain/football";
import { C, F } from "./theme";
// Canvas avoids SVG/foreignObject capture differences in mobile Safari.
export async function resultImage(
  d: Snapshot,
  m: Match,
  status?: string,
): Promise<File> {
  await document.fonts.ready;
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error("Image export is unavailable in this browser");
  ctx.scale(3, 3);
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, 360, 450);
  ctx.strokeStyle = C.border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(0.5, 0.5, 359, 449, 24);
  ctx.stroke();
  ctx.textBaseline = "top";
  const text = (
    value: string,
    x: number,
    y: number,
    size: number,
    color = C.text,
    font = F.body,
    width = 308,
    align: CanvasTextAlign = "left",
  ) => {
    ctx.fillStyle = color;
    ctx.font = `${size}px "${font}"`;
    ctx.textAlign = align;
    let out = value;
    while (ctx.measureText(out).width > width && out.length > 1)
      out = out.slice(0, -2) + "…";
    ctx.fillText(out, x, y);
  };
  const scoreline = score(m, d.events),
    potm = d.potm.find((p) => p.match_id === m.id),
    goals = d.events
      .filter((e) => e.match_id === m.id && e.type === "goal" && !e.deleted_at)
      .sort((a, b) => a.minute - b.minute);
  text("PITCHSIDE · FULL TIME", 26, 27, 10, C.lime, F.bold);
  text(d.tournament.name, 26, 54, 23, C.text, F.display);
  text(
    `${new Date(m.kickoff_at).toLocaleDateString()} · ${m.pitch}`,
    26,
    89,
    10,
    C.muted,
  );
  if (status) text(status, 26, 110, 10, C.amber, F.bold);
  text(
    `${scoreline.home} : ${scoreline.away}`,
    180,
    145,
    66,
    C.text,
    F.display,
    308,
    "center",
  );
  text(
    teamFor(d, m.home_team_id)?.name ?? "",
    100,
    228,
    13,
    C.text,
    F.bold,
    145,
    "center",
  );
  text(
    teamFor(d, m.away_team_id)?.name ?? "",
    260,
    228,
    13,
    C.text,
    F.bold,
    145,
    "center",
  );
  if (scoreline.manual)
    text("Manual score", 180, 252, 10, C.amber, F.body, 308, "center");
  goals
    .slice(0, 5)
    .forEach((e, i) =>
      text(
        `${e.minute}' · ${playerName(d, e.player_id)}${e.is_own_goal ? " (OG)" : ""}${e.assist_player_id ? " · A: " + playerName(d, e.assist_player_id) : ""}`,
        26,
        282 + i * 15,
        11,
        C.muted,
      ),
    );
  if (goals.length > 5)
    text(
      `+ ${goals.length - 5} more in the match report`,
      26,
      358,
      10,
      C.muted,
    );
  if (potm)
    text(
      `PLAYER OF THE MATCH · ${playerName(d, potm.player_id)}`,
      26,
      382,
      12,
      C.amber,
      F.bold,
    );
  text("Every goal. Right here.", 26, 418, 11, C.lime, F.bold);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (value) =>
        value ? resolve(value) : reject(Error("Could not generate image")),
      "image/png",
    ),
  );
  return new File([blob], "pitchside-result.png", { type: "image/png" });
}
