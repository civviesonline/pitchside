import { useRef, useState } from "react";
import { View } from "react-native";
import { duplicateRosterNames, rosterNames } from "../domain/matchday-assist";
import { fileBase64, matchdayAssist } from "../lib/matchday-assist";
import { Body, Button, styles } from "./ui";

async function rosterImage(file: File) {
  if (!file.type.startsWith("image/") || file.size > 12_000_000)
    throw Error("Choose an image up to 12 MB.");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(
      1,
      1600 / Math.max(image.naturalWidth, image.naturalHeight),
    );
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw Error("Could not prepare the image.");
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const jpeg = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) =>
          blob ? resolve(blob) : reject(Error("Could not prepare the image.")),
        "image/jpeg",
        0.8,
      ),
    );
    return await fileBase64(jpeg);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function RosterImport({
  tournament,
  names,
  onChange,
  existing = [],
}: {
  tournament: string;
  names: string;
  onChange: (names: string) => void;
  existing?: string[];
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const duplicates = duplicateRosterNames(rosterNames(names), existing);

  async function extract(photo?: File) {
    setBusy(true);
    setFeedback("");
    try {
      const result = await matchdayAssist(
        photo
          ? { kind: "roster", image: await rosterImage(photo) }
          : { kind: "roster", text: names },
        tournament,
      );
      const extracted = rosterNames(result)
        .filter((name) => name.length <= 80)
        .slice(0, 50);
      if (!extracted.length) throw Error("No player names were detected.");
      onChange(extracted.join("\n"));
      setFeedback(
        "Check spellings and add any names the import missed before saving.",
      );
    } catch (error) {
      setFeedback(
        error instanceof Error ? error.message : "Could not import names.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <input
        hidden
        type="file"
        accept="image/*"
        ref={input}
        onChange={(event) => {
          const photo = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (photo) void extract(photo);
        }}
      />
      <View style={styles.wrap}>
        <Button
          secondary
          disabled={busy || !names.trim()}
          onPress={() => void extract()}
        >
          Extract names from pasted text
        </Button>
        <Button
          secondary
          disabled={busy}
          onPress={() => input.current?.click()}
        >
          Import roster photo
        </Button>
      </View>
      <View accessibilityLiveRegion="polite">
        {busy && <Body muted>Reading the roster…</Body>}
        {feedback && <Body muted>{feedback}</Body>}
        {duplicates.length > 0 && (
          <Body muted>Check repeated names · {duplicates.join(", ")}</Body>
        )}
      </View>
    </>
  );
}
