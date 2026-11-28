export function haptic(kind: "goal" | "undo") {
  try {
    navigator.vibrate?.(kind === "goal" ? [25, 35, 25] : 20);
  } catch {
    /* Optional hardware feedback never blocks a score. */
  }
}
export function keepScreenAwake() {
  let stopped = false,
    lock: WakeLockSentinel | null = null;
  const request = async () => {
    if (
      stopped ||
      document.visibilityState !== "visible" ||
      !navigator.wakeLock
    )
      return;
    try {
      const next = await navigator.wakeLock.request("screen");
      if (stopped) await next.release();
      else lock = next;
    } catch {
      /* Browser/OS may decline; the scorer remains usable. */
    }
  };
  void request();
  const visible = () => {
    if (document.visibilityState === "visible") void request();
  };
  document.addEventListener("visibilitychange", visible);
  return () => {
    stopped = true;
    document.removeEventListener("visibilitychange", visible);
    if (lock) void lock.release().catch(() => {});
  };
}
export async function shareText(text: string, title = "Pitchside") {
  if (navigator.share) {
    try {
      await navigator.share({ text, title });
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError")
        return "cancelled";
      throw error;
    }
  }
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return "copied";
  }
  throw Error(
    "Sharing is unavailable in this browser. Open Pitchside in Safari or Chrome.",
  );
}
export function downloadFile(file: File) {
  const url = URL.createObjectURL(file),
    link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.rel = "noopener";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
export async function shareFile(file: File) {
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: "Pitchside result" });
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError")
        return "cancelled";
      throw error;
    }
  }
  downloadFile(file);
  return "downloaded";
}
export async function createPdf(text: string) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(23);
  pdf.text("Pitchside | Match report", 16, 22);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(11);
  let y = 34;
  for (const line of pdf.splitTextToSize(
    text
      .replace(/′/g, "'")
      .replace(/×/g, "x")
      .replace(/→/g, " > ")
      .replace(/—/g, "-"),
    178,
  )) {
    if (y > 278) {
      pdf.addPage();
      y = 20;
    }
    pdf.text(line, 16, y);
    y += 6;
  }
  return new File([pdf.output("arraybuffer")], "pitchside-match-report.pdf", {
    type: "application/pdf",
  });
}
