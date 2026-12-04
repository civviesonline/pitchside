import type { TournamentShareCard } from "./tournament-share";
import { C, F } from "./theme";

export async function tournamentShareImage(
  card: TournamentShareCard,
  status?: string,
) {
  await document.fonts.ready;
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error("Image export is unavailable in this browser.");
  ctx.scale(3, 3);
  ctx.textBaseline = "top";
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, 360, 450);
  ctx.fillStyle = C.lime;
  ctx.fillRect(0, 0, 360, 6);

  function text(
    value: string,
    x: number,
    y: number,
    size: number,
    color = C.text,
    font = F.body,
    width = 310,
    align: CanvasTextAlign = "left",
  ) {
    ctx!.fillStyle = color;
    ctx!.font = `${size}px "${font}", system-ui, sans-serif`;
    ctx!.textAlign = align;
    const letters = Array.from(value);
    if (ctx!.measureText(value).width > width) {
      while (
        letters.length &&
        ctx!.measureText(letters.join("") + "…").width > width
      )
        letters.pop();
      value = letters.join("") + "…";
    }
    ctx!.fillText(value, x, y);
  }

  text(
    `PITCHSIDE / ${card.category.toUpperCase()}`,
    24,
    24,
    10,
    C.lime,
    F.bold,
  );
  text(card.title, 24, 46, 27, C.text, F.display);
  text(card.tournament, 24, 80, 12, C.muted);
  if (status) text(status, 24, 100, 10, C.amber, F.bold);
  const visible = card.rows.slice(0, 7);
  visible.forEach((row, index) => {
    const top = 124 + index * 38;
    ctx.fillStyle = index % 2 === 0 ? C.surface : C.bg;
    ctx.fillRect(24, top, 312, 37);
    text(
      row.name,
      33,
      top + (row.detail ? 5 : 10),
      13,
      C.text,
      F.bold,
      row.value ? 205 : 288,
    );
    if (row.detail)
      text(
        row.detail,
        33,
        top + 21,
        10,
        C.muted,
        F.body,
        row.value ? 205 : 288,
      );
    if (row.value)
      text(row.value, 327, top + 10, 12, C.lime, F.bold, 76, "right");
  });
  if (visible.length < card.rows.length)
    text(
      `+${card.rows.length - visible.length} more in the text update`,
      24,
      397,
      10,
      C.muted,
    );
  else if (card.note) text(card.note, 24, 397, 10, C.muted);
  text("Pitchside", 24, 423, 12, C.lime, F.bold);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (value) =>
        value
          ? resolve(value)
          : reject(Error("Could not generate the share card.")),
      "image/png",
    );
  });
  return new File([blob], "pitchside-tournament-update.png", {
    type: "image/png",
  });
}
