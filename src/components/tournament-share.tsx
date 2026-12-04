import { memo, useRef, useState } from "react";
import { View } from "react-native";
import Share2 from "lucide-react-native/icons/share-2";
import MessageCircle from "lucide-react-native/icons/message-circle";
import { downloadFile, shareFile } from "../lib/browser";
import {
  tournamentShareText,
  whatsappUrl,
  type TournamentShareCard,
} from "../lib/tournament-share";
import { useApp } from "../state/store";
import { Body, Button, Card, IconButton, Label, Sheet, styles } from "./ui";

export const TournamentShare = memo(function TournamentShare({
  card,
  label,
  compact = false,
  imageFor,
}: {
  card: TournamentShareCard;
  label: string;
  compact?: boolean;
  imageFor?: (status?: string) => Promise<File>;
}) {
  const status = useApp((state) =>
    state.mode === "demo"
      ? "Sample data"
      : state.ops.some(
            (op) =>
              op.tournamentId === state.base.tournament.id &&
              op.owner === state.userId,
          )
        ? "Pending sync · may change"
        : undefined,
  );
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [prepared, setPrepared] = useState<{ message: string; file: File }>();
  const preparing = useRef(false);
  const message = tournamentShareText(card, status);
  const image = prepared?.message === message ? prepared.file : undefined;

  function show() {
    setNotice("");
    setExpanded(false);
    setOpen(true);
  }

  async function prepare() {
    if (preparing.current) return;
    preparing.current = true;
    setBusy(true);
    setNotice("");
    try {
      const file = imageFor
        ? await imageFor(status)
        : await import("../lib/tournament-share-image").then((module) =>
            module.tournamentShareImage(card, status),
          );
      setPrepared({ message, file });
      setNotice("Image ready. Choose WhatsApp from the share menu or save it.");
    } catch {
      setNotice(
        "Could not prepare the image. You can still share the message.",
      );
    } finally {
      preparing.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      {compact ? (
        <IconButton icon={Share2} label={label} onPress={show} />
      ) : (
        <Button secondary label={label} onPress={show}>
          <Share2 size={15} /> {label}
        </Button>
      )}
      <Sheet
        title={label}
        visible={open}
        onClose={() => setOpen(false)}
        footer={
          <Button
            label="Open WhatsApp"
            onPress={() =>
              window.open(whatsappUrl(message), "_blank", "noopener,noreferrer")
            }
          >
            <MessageCircle size={17} /> Open WhatsApp
          </Button>
        }
      >
        <Card>
          <Label>{card.tournament}</Label>
          <Body>{card.title}</Body>
          {status && <Body muted>{status}</Body>}
          {(expanded ? card.rows : card.rows.slice(0, 3)).map((row, i) => (
            <Body key={i} muted>
              {[row.name, row.value, row.detail].filter(Boolean).join(" · ")}
            </Body>
          ))}
          {card.note && <Body muted>{card.note}</Body>}
          {card.rows.length > 3 && (
            <Button secondary onPress={() => setExpanded(!expanded)}>
              {expanded ? "Show less" : "Preview full message"}
            </Button>
          )}
        </Card>
        <Button
          secondary
          onPress={() => {
            void navigator.clipboard?.writeText(message).then(
              () => setNotice("Message copied."),
              () =>
                setNotice("Clipboard unavailable. Use Open WhatsApp to share."),
            );
            if (!navigator.clipboard)
              setNotice("Clipboard unavailable. Use Open WhatsApp to share.");
          }}
        >
          Copy message
        </Button>
        {image ? (
          <View style={styles.wrap}>
            <Button
              secondary
              onPress={() => {
                void shareFile(image, "Pitchside tournament update").then(
                  (result) => {
                    if (result === "downloaded")
                      setNotice("Image saved. Attach it in WhatsApp.");
                  },
                  () =>
                    setNotice(
                      "Sharing failed. Save the image and attach it in WhatsApp.",
                    ),
                );
              }}
            >
              Share image
            </Button>
            <Button secondary onPress={() => downloadFile(image)}>
              Save image
            </Button>
          </View>
        ) : (
          <Button secondary disabled={busy} onPress={() => void prepare()}>
            {busy ? "Preparing image…" : "Prepare share image"}
          </Button>
        )}
        <View accessibilityLiveRegion="polite">
          {notice !== "" && <Body muted>{notice}</Body>}
        </View>
      </Sheet>
    </>
  );
});
