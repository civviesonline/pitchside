import { useRef, useState } from "react";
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
import { RosterImport } from "../src/components/roster-import";
import { rosterNames } from "../src/domain/matchday-assist";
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
    [code, setCode] = useState(""),
    [names, setNames] = useState(""),
    [saving, setSaving] = useState(false);
  const submitting = useRef(false);
  const standingsByTeam = new Map(standings(d).map((team) => [team.id, team]));
  const allTeams = [
    ...standingsByTeam.values(),
    ...d.teams
      .filter((team) => !standingsByTeam.has(team.id))
      .sort((first, second) => first.name.localeCompare(second.name)),
  ];
  const entries = rosterNames(names);

  function saveTeam() {
    if (submitting.current) return;
    void attempt(async () => {
      const teamName = name.trim();
      const shortCode = code.trim().toUpperCase();
      if (
        !teamName ||
        teamName.length > 80 ||
        !shortCode ||
        shortCode.length > 5
      )
        throw Error("Enter a team name and 1–5 character code");
      if (entries.length > 50 || entries.some((entry) => entry.length > 80))
        throw Error("Enter up to 50 names, with up to 80 characters per name.");
      submitting.current = true;
      setSaving(true);
      try {
        const id = newId();
        const team = {
          id,
          name: teamName,
          short_code: shortCode,
          crest_color: "#327561",
        };
        if (entries.length > 0) {
          await dispatch("team.register", {
            ...team,
            players: entries.map((entry) => ({ id: newId(), name: entry })),
          });
        } else await dispatch("team.save", team);
        setName("");
        setCode("");
        setNames("");
        setOpen(false);
        router.push(`/team/${id}`);
      } finally {
        submitting.current = false;
        setSaving(false);
      }
    });
  }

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
      {allTeams
        .filter((t) => t.name.toLowerCase().includes(search.toLowerCase()))
        .map((t) => {
          const standing = standingsByTeam.get(t.id);
          return (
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
                  {d.players.filter((p) => p.team_id === t.id).length} players
                  {standing &&
                    ` · W${standing.won} D${standing.drawn} L${standing.lost}`}
                </Body>
              </View>
              {standing && <Label color={C.lime}>{standing.points} PTS</Label>}
            </Pressable>
          );
        })}
      {!d.teams.length && (
        <Body muted>Add at least two teams to create a fixture.</Body>
      )}
      <Sheet
        title="Add team and squad"
        visible={open}
        onClose={() => {
          if (!submitting.current) setOpen(false);
        }}
        footer={
          <Button disabled={saving} onPress={saveTeam}>
            {saving
              ? "Saving…"
              : entries.length
                ? `Add team and ${entries.length} ${entries.length === 1 ? "player" : "players"}`
                : "Add team"}
          </Button>
        }
      >
        <Input
          label="Team name"
          value={name}
          onChangeText={setName}
          maxLength={80}
        />
        <Input
          label="Short code (1–5 characters)"
          value={code}
          onChangeText={setCode}
          maxLength={5}
        />
        <Input
          label="Player names (optional)"
          value={names}
          onChangeText={setNames}
          multiline
          placeholder="One name per line"
        />
        <RosterImport
          tournament={d.tournament.id}
          names={names}
          onChange={setNames}
        />
        <Body muted>
          Paste up to 50 names. You can add players and upload a logo from the
          team profile after saving.
        </Body>
      </Sheet>
    </Page>
  );
}
