import { useState } from "react";
import { View } from "react-native";
import { matchdayAssist } from "../lib/matchday-assist";
import { shareText } from "../lib/browser";
import { whatsappUrl } from "../lib/tournament-share";
import { Body, Button, Input, styles } from "./ui";

export function AssistantDraft({
  facts,
  kind,
  path,
  tournament,
}: {
  facts: string;
  kind: "recap" | "roundup";
  path: string;
  tournament: string;
}) {
  const [draft, setDraft] = useState(facts);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");

  async function polish() {
    setBusy(true);
    setStatus("");
    try {
      const text = await matchdayAssist({ kind, text: facts }, tournament);
      // Keep exact tournament facts available alongside the draft for review.
      setDraft(text);
      setStatus("Review the wording and score before sharing.");
    } catch (error) {
      setStatus(
        error instanceof Error ? error.message : "Could not draft the update.",
      );
    } finally {
      setBusy(false);
    }
  }

  const label = kind === "recap" ? "Match recap" : "Matchday roundup";
  const message = () =>
    `${draft.trim()}\n\n${new URL(path, window.location.origin).href}`;
  return (
    <>
      <Input
        label={`${label} draft`}
        value={draft}
        onChangeText={setDraft}
        multiline
      />
      {draft !== facts && <Body muted>{facts}</Body>}
      <View style={styles.wrap}>
        <Button secondary disabled={busy} onPress={() => void polish()}>
          {busy ? "Drafting…" : "Polish with AI"}
        </Button>
        <Button
          disabled={!draft.trim() || busy}
          onPress={() =>
            window.open(whatsappUrl(message()), "_blank", "noopener,noreferrer")
          }
        >
          Open WhatsApp
        </Button>
        <Button
          secondary
          disabled={!draft.trim() || busy}
          onPress={() => {
            void shareText(message(), label)
              .then((result) => {
                if (result === "copied") setStatus("Update copied.");
              })
              .catch(() => setStatus("Could not share this update."));
          }}
        >
          Share update
        </Button>
      </View>
      {status && (
        <View accessibilityLiveRegion="polite">
          <Body muted>{status}</Body>
        </View>
      )}
    </>
  );
}
