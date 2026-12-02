import { useState } from "react";
import { View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import {
  Page,
  Back,
  Title,
  Body,
  Label,
  Card,
  Button,
  Input,
  Chip,
  styles,
} from "../../src/components/ui";
import {
  useData,
  useApp,
  canEdit,
  dispatch,
  newId,
} from "../../src/state/store";
import { playerStats, score, teamFor } from "../../src/domain/football";
import type { Position } from "../../src/domain/types";
import { attempt } from "../../src/lib/actions";
import { PlayerPhoto } from "../../src/components/media";
export default function PlayerProfile() {
  const { id, team } = useLocalSearchParams<{ id: string; team?: string }>(),
    d = useData(),
    player = d.players.find((p) => p.id === id);
  useApp((s) => s.role);
  useApp((s) => s.demoScorer);
  const [edit, setEdit] = useState(id === "new"),
    [name, setName] = useState(player?.name ?? ""),
    [shirt, setShirt] = useState(player?.shirt_number?.toString() ?? ""),
    [position, setPosition] = useState<Position | null>(
      player?.position ?? null,
    ),
    [captain, setCaptain] = useState(player?.is_captain ?? false);
  const st = playerStats(d).find((p) => p.id === id);
  if (!player && id !== "new")
    return (
      <Page>
        <Back label="Teams" />
        <Title>Player not found</Title>
      </Page>
    );
  return (
    <Page>
      <Back
        label={teamFor(d, player?.team_id ?? team ?? "")?.name ?? "Teams"}
      />
      <Title>{id === "new" ? "Add player" : player?.name}</Title>
      {player && !edit && (
        <PlayerPhoto
          tournament={d.tournament.id}
          player={player.id}
          name={player.name}
        />
      )}
      {st && !edit && (
        <>
          <Body muted>
            {teamFor(d, st.team_id)?.name} · {st.position ?? "Position unset"}
            {st.is_captain ? " · Captain" : ""}
          </Body>
          <View style={styles.row}>
            {[
              ["Goals", st.goals],
              ["Assists", st.assists],
              ["POTM", st.potm],
            ].map(([k, v]) => (
              <Card key={k}>
                <Title>{v}</Title>
                <Label>{k}</Label>
              </Card>
            ))}
          </View>
          <Body muted>
            {st.appearances} appearances · {st.points} award points
          </Body>
          <Label>Match log</Label>
          {d.matches
            .filter(
              (m) =>
                m.status === "finished" &&
                [m.home_team_id, m.away_team_id].includes(st.team_id),
            )
            .map((m) => {
              const s = score(m, d.events);
              return (
                <Button
                  secondary
                  key={m.id}
                  onPress={() => router.push(`/report/${m.id}`)}
                >
                  Week {m.week} · {s.home}:{s.away} · {m.pitch}
                </Button>
              );
            })}
        </>
      )}
      {canEdit() && !edit && (
        <Button
          secondary
          onPress={() => {
            setName(player!.name);
            setShirt(player!.shirt_number?.toString() ?? "");
            setPosition(player!.position);
            setCaptain(player!.is_captain);
            setEdit(true);
          }}
        >
          Edit player
        </Button>
      )}
      {canEdit() && edit && (
        <>
          <Input label="Player name" value={name} onChangeText={setName} />
          <Input
            label="Shirt number (optional)"
            value={shirt}
            onChangeText={setShirt}
            keyboardType="numeric"
          />
          <Label>Position</Label>
          <View style={styles.wrap}>
            {(["GK", "DF", "MF", "FW"] as Position[]).map((pos) => (
              <Chip
                selected={position === pos}
                key={pos}
                onPress={() => setPosition(pos)}
              >
                {pos}
              </Chip>
            ))}
            <Chip
              selected={position === null}
              onPress={() => setPosition(null)}
            >
              Unset
            </Chip>
          </View>
          <Chip selected={captain} onPress={() => setCaptain(!captain)}>
            Captain
          </Chip>
          <Button
            onPress={() =>
              attempt(async () => {
                if (
                  !name.trim() ||
                  name.length > 80 ||
                  (shirt !== "" && !/^\d{1,2}$/.test(shirt))
                )
                  throw Error(
                    "Enter a name and optional shirt number from 0 to 99",
                  );
                const tid = player?.team_id ?? team;
                if (!tid) throw Error("Choose a team first");
                const pid = player?.id ?? newId();
                await dispatch("player.save", {
                  id: pid,
                  team_id: tid,
                  name: name.trim(),
                  shirt_number: shirt === "" ? null : +shirt,
                  position,
                  is_captain: captain,
                  sort_order:
                    player?.sort_order ??
                    d.players.filter((p) => p.team_id === tid).length,
                });
                if (id === "new") router.replace(`/player/${pid}`);
                else setEdit(false);
              })
            }
          >
            Save player
          </Button>
        </>
      )}
    </Page>
  );
}
