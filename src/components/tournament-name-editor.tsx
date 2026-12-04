import { useState } from "react";
import { View } from "react-native";
import type { Tournament } from "../domain/types";
import { queryClient } from "../lib/query";
import { supabase } from "../lib/supabase";
import { Body, Button, Card, Input, Label, styles } from "./ui";

export function TournamentNameEditor({
  tournament,
  online,
}: {
  tournament: Tournament;
  online: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const name = draft?.trim() ?? "";

  async function save() {
    if (!supabase || !online || busy || !name || name === tournament.name)
      return;
    setBusy(true);
    setMessage("");
    try {
      const { error } = await supabase.rpc("rename_tournament", {
        p_tournament: tournament.id,
        p_name: name,
      });
      if (error) throw Error(error.message);
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["snapshot", tournament.id],
        }),
        queryClient.invalidateQueries({ queryKey: ["tournament-list"] }),
      ]);
      setDraft(null);
      setMessage("Tournament name saved.");
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not save the tournament name.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <Label>Tournament name</Label>
      {draft === null ? (
        <>
          <Body>{tournament.name}</Body>
          <Button
            secondary
            onPress={() => {
              setMessage("");
              setDraft(tournament.name);
            }}
          >
            Rename tournament
          </Button>
        </>
      ) : (
        <>
          <Input
            label="New tournament name"
            value={draft}
            onChangeText={setDraft}
            maxLength={100}
          />
          {!online && <Body muted>Reconnect to publish the new name.</Body>}
          <View style={styles.wrap}>
            <Button
              disabled={!online || !name || name === tournament.name || busy}
              onPress={() => void save()}
            >
              {busy ? "Saving…" : "Save tournament name"}
            </Button>
            <Button
              secondary
              disabled={busy}
              onPress={() => {
                setDraft(null);
                setMessage("");
              }}
            >
              Cancel rename
            </Button>
          </View>
        </>
      )}
      {message !== "" && (
        <View accessibilityLiveRegion="polite">
          <Body>{message}</Body>
        </View>
      )}
    </Card>
  );
}
