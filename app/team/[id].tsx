import { useState } from "react";
import { View, Pressable } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import ArrowUp from "lucide-react-native/icons/arrow-up";
import ArrowDown from "lucide-react-native/icons/arrow-down";
import {
  Page,
  Back,
  Title,
  Body,
  Label,
  Crest,
  Card,
  Button,
  IconButton,
  Sheet,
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
import { standings, playerStats } from "../../src/domain/football";
import { attempt } from "../../src/lib/actions";
import { C } from "../../src/lib/theme";
export default function Squad() {
  const { id } = useLocalSearchParams<{ id: string }>(),
    d = useData(),
    team = d.teams.find((t) => t.id === id);
  useApp((s) => s.role);
  useApp((s) => s.demoScorer);
  const [edit, setEdit] = useState(false),
    [paste, setPaste] = useState(false),
    [names, setNames] = useState(""),
    [name, setName] = useState(team?.name ?? ""),
    [code, setCode] = useState(team?.short_code ?? ""),
    [color, setColor] = useState(team?.crest_color ?? "#327561");
  if (!team)
    return (
      <Page>
        <Back />
        <Title>Team not found</Title>
      </Page>
    );
  const stats = playerStats(d),
    table = standings(d),
    standing = table.find((t) => t.id === id)!,
    squad = d.players
      .filter((p) => p.team_id === id)
      .sort((a, b) => a.sort_order - b.sort_order);
  const move = (index: number, delta: number) =>
    attempt(async () => {
      const a = squad[index],
        b = squad[index + delta];
      if (!b) return;
      await dispatch("player.save", { ...a, sort_order: b.sort_order });
      await dispatch("player.save", { ...b, sort_order: a.sort_order });
    });
  return (
    <Page>
      <Back label="Teams" />
      <View style={styles.row}>
        <Crest team={team} size={70} />
        <View style={{ flex: 1, gap: 5 }}>
          <Title>{team.name}</Title>
          <Label color={C.lime}>
            {table.indexOf(standing) + 1} in the table
          </Label>
        </View>
      </View>
      <View style={styles.row}>
        {[
          ["Played", standing.played],
          ["Goal diff", standing.gd],
          ["Points", standing.points],
        ].map(([key, value]) => (
          <Card key={key}>
            <Title>{value}</Title>
            <Label>{key}</Label>
          </Card>
        ))}
      </View>
      {canEdit() && (
        <View style={styles.wrap}>
          <Button
            secondary
            onPress={() => {
              setName(team.name);
              setCode(team.short_code);
              setColor(team.crest_color);
              setEdit(true);
            }}
          >
            Edit team
          </Button>
          <Button
            secondary
            onPress={() =>
              router.push({
                pathname: "/player/[id]",
                params: { id: "new", team: id },
              })
            }
          >
            Add player
          </Button>
          <Button secondary onPress={() => setPaste(true)}>
            Paste names
          </Button>
        </View>
      )}
      <Label>Squad · {squad.length} players</Label>
      {squad.map((p, i) => {
        const st = stats.find((x) => x.id === p.id)!;
        return (
          <View
            key={p.id}
            style={[
              styles.row,
              {
                borderBottomWidth: 1,
                borderBottomColor: C.border,
                paddingVertical: 8,
              },
            ]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={"View " + p.name}
              onPress={() => router.push(`/player/${p.id}`)}
              style={{
                flex: 1,
                minHeight: 52,
                justifyContent: "center",
                gap: 3,
              }}
            >
              <Body>
                {p.shirt_number ?? "–"} · {p.name}
                {p.is_captain ? " · C" : ""}
              </Body>
              <Body muted>
                {p.position ?? "Position unset"} · {st.goals} G · {st.assists} A
                · {st.potm} POTM
              </Body>
            </Pressable>
            {canEdit() && (
              <>
                <IconButton
                  icon={ArrowUp}
                  label={"Move " + p.name + " up"}
                  onPress={() => move(i, -1)}
                />
                <IconButton
                  icon={ArrowDown}
                  label={"Move " + p.name + " down"}
                  onPress={() => move(i, 1)}
                />
              </>
            )}
          </View>
        );
      })}
      <Sheet title="Edit team" visible={edit} onClose={() => setEdit(false)}>
        <Input label="Team name" value={name} onChangeText={setName} />
        <Input label="Short code" value={code} onChangeText={setCode} />
        <Label>Team colour</Label>
        <View style={styles.wrap}>
          {[
            "#327561",
            "#B44531",
            "#315CA2",
            "#7143A5",
            "#7B5A14",
            "#525F6B",
          ].map((c) => (
            <Chip key={c} selected={color === c} onPress={() => setColor(c)}>
              {c}
            </Chip>
          ))}
        </View>
        <Button
          onPress={() =>
            attempt(async () => {
              if (
                !name.trim() ||
                name.length > 80 ||
                !code.trim() ||
                code.length > 5
              )
                throw Error("Check team name and code");
              await dispatch("team.save", {
                ...team,
                name: name.trim(),
                short_code: code.trim().toUpperCase(),
                crest_color: color,
              });
              setEdit(false);
            })
          }
        >
          Save team
        </Button>
      </Sheet>
      <Sheet
        title="Import squad"
        visible={paste}
        onClose={() => setPaste(false)}
      >
        <Body muted>
          One name per line. Shirt numbers and positions can be added later.
        </Body>
        <Input
          multiline
          label="Player names"
          value={names}
          onChangeText={setNames}
        />
        <Button
          onPress={() =>
            attempt(async () => {
              const rows = names
                .split(/\r?\n/)
                .map((n) => n.trim())
                .filter(Boolean);
              if (
                !rows.length ||
                rows.length > 50 ||
                rows.some((n) => n.length > 80)
              )
                throw Error("Paste 1–50 names, up to 80 characters each");
              for (let i = 0; i < rows.length; i++)
                await dispatch("player.save", {
                  id: newId(),
                  team_id: id,
                  name: rows[i],
                  shirt_number: null,
                  position: null,
                  is_captain: false,
                  sort_order: squad.length + i,
                });
              setNames("");
              setPaste(false);
            })
          }
        >
          Add {names.split(/\r?\n/).filter((n) => n.trim()).length} players
        </Button>
      </Sheet>
    </Page>
  );
}
