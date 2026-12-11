import { useState } from "react";
import { Image, View } from "react-native";
import { createPdf, shareFile } from "../lib/browser";
import { mediaUrl, type MediaItem } from "../lib/media";
import { Body, Button, Chip, Input, Sheet, styles } from "./ui";

export function PhotoBookEditor({
  photos,
  summary,
  scoreLine,
  onClose,
}: {
  photos: MediaItem[];
  summary: string;
  scoreLine: string;
  onClose: () => void;
}) {
  const [selected, setSelected] = useState(() =>
    photos.slice(0, 12).map((photo) => photo.path),
  );
  const [cover, setCover] = useState(photos[0]?.path);
  const [captions, setCaptions] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const chosen = photos.filter((item) => selected.includes(item.path));
  const coverPhoto = chosen.find((item) => item.path === cover) ?? chosen[0];

  async function exportBook() {
    if (busy || !coverPhoto) return;
    setBusy(true);
    setMessage("");
    try {
      const ordered = [
        coverPhoto,
        ...chosen.filter((item) => item !== coverPhoto),
      ];
      const file = await createPdf(
        summary,
        ordered.map((photo) => ({
          url: mediaUrl(photo),
          caption: captions[photo.path] ?? scoreLine,
        })),
        {
          title: "Pitchside | Match photo book",
          filename: "pitchside-photo-book.pdf",
          photoCover: true,
        },
      );
      const outcome = await shareFile(file, "Match photo book");
      if (outcome !== "cancelled") setMessage("Photo book ready.");
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not export the photo book.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      title="Customize photo book"
      visible
      onClose={() => {
        if (!busy) onClose();
      }}
      footer={
        <Button
          disabled={!coverPhoto || busy}
          onPress={() => void exportBook()}
        >
          {busy ? "Preparing photo book…" : "Share or download photo book"}
        </Button>
      }
    >
      <Body muted>
        Choose up to 12 photos and a cover. Captions start with the match score
        and can be edited.
      </Body>
      {photos.map((photo, index) => {
        const included = selected.includes(photo.path);
        return (
          <View key={photo.path} style={{ gap: 8 }}>
            <Image
              source={{ uri: mediaUrl(photo) }}
              style={{ height: 144, width: "100%", borderRadius: 10 }}
              resizeMode="cover"
              accessibilityLabel={`Match photo ${index + 1}`}
            />
            <View style={styles.wrap}>
              <Chip
                selected={included}
                onPress={() => {
                  if (busy) return;
                  setSelected((current) =>
                    included
                      ? current.filter((path) => path !== photo.path)
                      : current.length < 12
                        ? [...current, photo.path]
                        : current,
                  );
                }}
              >
                {included ? "Included" : "Include photo"}
              </Chip>
              {included && (
                <Chip
                  selected={coverPhoto?.path === photo.path}
                  onPress={() => {
                    if (!busy) setCover(photo.path);
                  }}
                >
                  Cover
                </Chip>
              )}
            </View>
            {included && (
              <Input
                label={`Caption for photo ${index + 1}`}
                value={captions[photo.path] ?? scoreLine}
                onChangeText={(caption) =>
                  setCaptions((current) => ({
                    ...current,
                    [photo.path]: caption,
                  }))
                }
                maxLength={150}
              />
            )}
          </View>
        );
      })}
      {message && <Body muted>{message}</Body>}
    </Sheet>
  );
}
