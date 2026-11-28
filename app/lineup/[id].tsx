import { useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import {
  Page,
  Back,
  Title,
  Label,
  Body,
  Chip,
  Button,
  styles,
} from "../../src/components/ui";
import { Pitch } from "../../src/components/pitch";
import { useData, useApp, dispatch, canEdit } from "../../src/state/store";
import { teamFor } from "../../src/domain/football";
import type { Lineup } from "../../src/domain/types";
import { attempt } from "../../src/lib/actions";
export default function LineupScreen() {
  const { id } = useLocalSearchParams<{ id: string }>(),
    d = useData(),
    m = d.matches.find((m) => m.id === id);
  useApp((s) => s.role);
  useApp((s) => s.demoScorer);
  const [side, setSide] = useState(m?.home_team_id ?? ""),
    [selected, setSelected] = useState<Lineup[]>(
      d.lineups.filter((l) => l.match_id === id && l.team_id === side),
    ),
    [formation, setFormation] = useState(selected[0]?.formation ?? "4-3-3"),
    [pitch, setPitch] = useState(false),
    [message, setMessage] = useState("");
  if (!m)
    return (
      <Page>
        <Back />
        <Title>Match not found</Title>
      </Page>
    );
  const squad = d.players
      .filter((p) => p.team_id === side)
      .sort((a, b) => a.sort_order - b.sort_order),
    locked = d.events.some((e) => e.match_id === id && !e.deleted_at),
    edit = canEdit() && !locked;
  const cycle = (pid: string) => {
    const existing = selected.find((l) => l.player_id === pid),
      p = squad.find((p) => p.id === pid)!;
    setSelected(
      existing
        ? existing.role === "starter"
          ? selected.map((l) =>
              l.player_id === pid ? { ...l, role: "sub" } : l,
            )
          : selected.filter((l) => l.player_id !== pid)
        : [
            ...selected,
            {
              match_id: id,
              team_id: side,
              player_id: pid,
              role: "starter",
              slot: null,
              formation,
              shirt_number: p.shirt_number,
              played: true,
              is_captain: p.is_captain,
            },
          ],
    );
  };
  return (
    <Page>
      <Back />
      <Title>{edit ? "Your lineup" : "Match lineups"}</Title>
      <View style={styles.wrap}>
        {[m.home_team_id, m.away_team_id].map((t) => (
          <Chip
            key={t}
            selected={side === t}
            onPress={() => {
              setSide(t);
              const ls = d.lineups.filter(
                (l) => l.match_id === id && l.team_id === t,
              );
              setSelected(ls);
              setFormation(ls[0]?.formation ?? "4-3-3");
              setMessage("");
            }}
          >
            {teamFor(d, t)?.name}
          </Chip>
        ))}
      </View>
      <View style={styles.wrap}>
        {["4-3-3", "4-4-2", "3-2-1"].map((f) => (
          <Chip
            key={f}
            selected={formation === f}
            onPress={() => edit && setFormation(f)}
          >
            {f}
          </Chip>
        ))}
      </View>
      <Button secondary onPress={() => setPitch(!pitch)}>
        {pitch ? "Show lineup list" : "Show pitch view"}
      </Button>
      {pitch ? (
        <Pitch
          data={d}
          slots={selected
            .filter((l) => l.role === "starter")
            .map((l) => ({
              player_id: l.player_id,
              position:
                d.players.find((p) => p.id === l.player_id)?.position ?? "MF",
            }))}
        />
      ) : (
        <>
          <Label>
            {selected.filter((l) => l.role === "starter").length} starters ·{" "}
            {selected.filter((l) => l.role === "sub").length} substitutes
          </Label>
          {edit && (
            <Body muted>
              Tap a player: starter → substitute → not selected. Tap Captain to
              nominate.
            </Body>
          )}
          {squad.map((p) => {
            const l = selected.find((x) => x.player_id === p.id);
            return (
              <View key={p.id} style={styles.row}>
                <Chip selected={Boolean(l)} onPress={() => edit && cycle(p.id)}>
                  {p.shirt_number ?? "–"} · {p.name}
                  {l ? " · " + l.role : ""}
                </Chip>
                {l && (
                  <Chip
                    selected={l.is_captain}
                    onPress={() =>
                      edit &&
                      setSelected(
                        selected.map((x) => ({
                          ...x,
                          is_captain: x.player_id === p.id,
                        })),
                      )
                    }
                  >
                    Captain
                  </Chip>
                )}
              </View>
            );
          })}
        </>
      )}
      {locked && (
        <Body muted>
          Lineups are locked after events are logged. Substitutions update the
          on-pitch players.
        </Body>
      )}
      {edit && (
        <>
          <Button
            onPress={() =>
              attempt(async () => {
                if (!selected.some((l) => l.role === "starter"))
                  throw Error("Choose at least one starter, or skip");
                await dispatch("lineup.save", {
                  match_id: id,
                  team_id: side,
                  formation,
                  players: selected,
                });
                setMessage(
                  "Lineup saved. Set the other team or go back to kick off.",
                );
              })
            }
          >
            Confirm lineup
          </Button>
          <Button
            secondary
            onPress={() =>
              attempt(async () => {
                await dispatch("lineup.save", {
                  match_id: id,
                  team_id: side,
                  formation,
                  players: [],
                });
                setSelected([]);
                setMessage(
                  "Lineup skipped. The full squad is available in event pickers.",
                );
              })
            }
          >
            Skip · use full squad
          </Button>
        </>
      )}
      {message !== "" && <Body>{message}</Body>}
    </Page>
  );
}
