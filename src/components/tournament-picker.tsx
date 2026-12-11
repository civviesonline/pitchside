import { useRef, useState } from "react";
import { View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import { selectTournament, useApp } from "../state/store";
import type { Tournament } from "../domain/types";
import { Body, Button, Card, Label, Sheet } from "./ui";

export function TournamentPicker({
  exhibition = false,
  onFollow,
}: {
  exhibition?: boolean;
  onFollow?: () => void;
} = {}) {
  const active = useApp((state) => state.base.tournament);
  const ready = useApp((state) => state.ready);
  const online = useApp((state) => state.online);
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState("");
  const [message, setMessage] = useState("");
  const switching = useRef(false);
  const query = useQuery({
    queryKey: ["tournament-list"],
    enabled: open && Boolean(supabase),
    queryFn: async () => {
      const { data, error } = await supabase!
        .from("tournaments")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw Error(error.message);
      return data as Tournament[];
    },
  });
  if (!supabase) return null;
  const following =
    active.id !== "" && Boolean(active.is_sunday_match) === exhibition;
  const tournaments = (query.data ?? []).filter(
    (tournament) =>
      tournament.id !== active.id &&
      Boolean(tournament.is_sunday_match) === exhibition,
  );
  const label = exhibition
    ? "Follow an exhibition match"
    : "Follow a tournament";
  const kind = exhibition ? "exhibition matches" : "tournaments";

  async function follow(tournament: Tournament) {
    if (switching.current) return;
    switching.current = true;
    setTarget(tournament.id);
    setMessage("");
    try {
      await selectTournament(tournament);
      setOpen(false);
      onFollow?.();
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not switch tournaments.",
      );
    } finally {
      switching.current = false;
      setTarget("");
    }
  }

  return (
    <>
      <Button
        secondary
        disabled={!ready}
        onPress={() => {
          setMessage("");
          setOpen(true);
        }}
      >
        {label}
      </Button>
      <Sheet title={label} visible={open} onClose={() => setOpen(false)}>
        {following && (
          <Card accent>
            <Label>Following</Label>
            <Body>{active.name}</Body>
            {active.season !== "" && <Body muted>{active.season}</Body>}
          </Card>
        )}
        {!online ? (
          <Body muted>Reconnect to switch tournaments.</Body>
        ) : query.isPending ? (
          <Body muted>Loading {kind}…</Body>
        ) : query.isError ? (
          <>
            <Body muted>Could not load {kind}.</Body>
            <Button secondary onPress={() => void query.refetch()}>
              Try again
            </Button>
          </>
        ) : (
          tournaments.length === 0 && (
            <Body muted>
              {following ? `No other ${kind} yet.` : `No public ${kind} yet.`}
            </Body>
          )
        )}
        {tournaments.map((tournament) => (
          <Card key={tournament.id}>
            <Body>{tournament.name}</Body>
            {tournament.season !== "" && <Body muted>{tournament.season}</Body>}
            <Button
              secondary
              disabled={!online || target !== ""}
              label={`Follow ${tournament.name}`}
              onPress={() => void follow(tournament)}
            >
              {target === tournament.id ? "Opening…" : "Follow"}
            </Button>
          </Card>
        ))}
        {message !== "" && (
          <View accessibilityLiveRegion="polite">
            <Body>{message}</Body>
          </View>
        )}
      </Sheet>
    </>
  );
}
