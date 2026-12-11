export function haptic(kind: "goal" | "undo") {
  try {
    navigator.vibrate?.(kind === "goal" ? [65, 45, 85] : 20);
  } catch {
    /* Optional hardware feedback never blocks a score. */
  }
}

let torchBusy = false;

// A short camera stream is needed to control the rear flashlight in a PWA.
// Release every track after probing or pulsing, including after a denial.
export async function goalTorch(pulse: boolean, signal?: AbortSignal) {
  if (
    torchBusy ||
    signal?.aborted ||
    document.hidden ||
    !navigator.mediaDevices?.getUserMedia
  )
    return false;
  torchBusy = true;
  let stream: MediaStream | undefined;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 320 },
        height: { ideal: 240 },
      },
      audio: false,
    });
    const track = stream.getVideoTracks()[0];
    const capabilities = track?.getCapabilities?.() as
      (MediaTrackCapabilities & { torch?: boolean }) | undefined;
    if (!track || signal?.aborted || document.hidden || !capabilities?.torch)
      return false;
    if (pulse) {
      await track.applyConstraints({
        advanced: [{ torch: true } as MediaTrackConstraintSet],
      });
      await new Promise<void>((resolve) => setTimeout(resolve, 210));
      await track.applyConstraints({
        advanced: [{ torch: false } as MediaTrackConstraintSet],
      });
    }
    return true;
  } catch {
    return false;
  } finally {
    stream?.getTracks().forEach((track) => track.stop());
    torchBusy = false;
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
export async function shareFile(file: File, title = "Pitchside result") {
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title });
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
export async function createPdf(
  text: string,
  photos: (string | { url: string; caption: string })[] = [],
  options?: { title: string; filename: string; photoCover?: boolean },
) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(23);
  pdf.text(options?.title ?? "Pitchside | Match report", 16, 22);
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
  for (const [index, photo] of photos.entries()) {
    const url = typeof photo === "string" ? photo : photo.url;
    const caption = typeof photo === "string" ? "" : photo.caption;
    const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!response.ok)
      throw Error(
        `Could not load photo ${index + 1}. Reconnect and try again.`,
      );
    const bytes = new Uint8Array(await response.arrayBuffer());
    const { width, height } = pdf.getImageProperties(bytes);
    const scale = Math.min(178 / width, (caption ? 216 : 236) / height);
    pdf.addPage();
    if (index === 0 && options?.photoCover)
      pdf.movePage(pdf.getNumberOfPages(), 1);
    pdf.setFontSize(13);
    pdf.text(
      index === 0 && options?.photoCover
        ? "Pitchside | Match photo book"
        : `Match photos | ${index + 1} of ${photos.length}`,
      16,
      21,
    );
    pdf.addImage(
      bytes,
      "JPEG",
      (210 - width * scale) / 2,
      30,
      width * scale,
      height * scale,
    );
    if (caption) {
      pdf.setFontSize(11);
      pdf.text(
        pdf.splitTextToSize(caption.replace(/–/g, "-"), 178),
        16,
        36 + height * scale,
      );
    }
  }
  const filename =
    options?.filename ??
    (photos.length ? "pitchside-photo-book.pdf" : "pitchside-match-report.pdf");
  return new File([pdf.output("arraybuffer")], filename, {
    type: "application/pdf",
  });
}
