import { useState } from "react";
import { View, Pressable } from "react-native";
import { router } from "expo-router";
import Plus from "lucide-react-native/icons/plus";
import {
  Page,
  Back,
  Title,
  Label,
  Body,
  Crest,
  IconButton,
  Sheet,
  Input,
  Button,
  styles,
} from "../src/components/ui";
import { useData, useApp, canEdit, dispatch, newId } from "../src/state/store";
import { standings } from "../src/domain/football";
import { attempt } from "../src/lib/actions";
import { C } from "../src/lib/theme";
export default function Teams() {
  const d = useData();
  useApp((s) => s.role);
  useApp((s) => s.demoScorer);
  const canManageRegistrations = useApp(
    (s) => s.ready && s.mode === "cloud" && s.role === "admin",
  );
  const [search, setSearch] = useState(""),
    [open, setOpen] = useState(false),
    [name, setName] = useState(""),
    [code, setCode] = useState("");
  return (
    <Page>
      <Back />
      <View style={styles.row}>
        <Title>Teams</Title>
        {canEdit() && (
          <IconButton
            icon={Plus}
            label="Add team"
            onPress={() => setOpen(true)}
          />
        )}
      </View>
      {canManageRegistrations && (
        <Button secondary onPress={() => router.push("/registrations")}>
          Team registrations
        </Button>
      )}
      <Input
        label="Find a team"
        value={search}
        onChangeText={setSearch}
        placeholder="Search teams"
      />
      {standings(d)
        .filter((t) => t.name.toLowerCase().includes(search.toLowerCase()))
        .map((t) => (
          <Pressable
            accessibilityRole="button"
            key={t.id}
            onPress={() => router.push(`/team/${t.id}`)}
            style={{
              backgroundColor: C.surface,
              borderRadius: 22,
              padding: 16,
              flexDirection: "row",
              gap: 14,
              alignItems: "center",
              minHeight: 86,
            }}
          >
            <Crest team={t} />
            <View style={{ flex: 1 }}>
              <Body>{t.name}</Body>
              <Body muted>
                {d.players.filter((p) => p.team_id === t.id).length} players · W
                {t.won} D{t.drawn} L{t.lost}
              </Body>
            </View>
            <Label color={C.lime}>{t.points} PTS</Label>
          </Pressable>
        ))}
      {!d.teams.length && (
        <Body muted>Add at least two teams to create a fixture.</Body>
      )}
      <Sheet title="New team" visible={open} onClose={() => setOpen(false)}>
        <Input label="Team name" value={name} onChangeText={setName} />
        <Input
          label="Short code (1–5 letters)"
          value={code}
          onChangeText={setCode}
        />
        <Button
          onPress={() =>
            attempt(async () => {
              if (
                !name.trim() ||
                name.length > 80 ||
                !code.trim() ||
                code.trim().length > 5
              )
                throw Error("Enter a team name and 1–5 character code");
              const id = newId();
              await dispatch("team.save", {
                id,
                name: name.trim(),
                short_code: code.trim().toUpperCase(),
                crest_color: "#327561",
              });
              setOpen(false);
              router.push(`/team/${id}`);
            })
          }
        >
          Add team
        </Button>
      </Sheet>
    </Page>
  );
}
