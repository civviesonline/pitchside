import { useRef, useState } from "react";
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
import { standings, playerStats, teamFor } from "../../src/domain/football";
import { attempt } from "../../src/lib/actions";
import { C } from "../../src/lib/theme";
import { TeamCrestControls } from "../../src/components/media";
import { RosterImport } from "../../src/components/roster-import";
import { rosterNames } from "../../src/domain/matchday-assist";
import { TournamentShare } from "../../src/components/tournament-share";

const emptySlots = () => Array.from({ length: 15 }, () => "");
const lineupOrder = { live: 0, scheduled: 1, finished: 2 };

export default function Squad() {
  const { id } = useLocalSearchParams<{ id: string }>(),
    d = useData(),
    team = d.teams.find((t) => t.id === id);
  useApp((s) => s.role);
  useApp((s) => s.demoScorer);
  const [edit, setEdit] = useState(false),
    [lineupPicker, setLineupPicker] = useState(false),
    [register, setRegister] = useState(false),
    [paste, setPaste] = useState(false),
    [slots, setSlots] = useState(emptySlots),
    [names, setNames] = useState(""),
    [saving, setSaving] = useState(false),
    [name, setName] = useState(team?.name ?? ""),
    [code, setCode] = useState(team?.short_code ?? ""),
    [color, setColor] = useState(team?.crest_color ?? "#327561"),
    [slogan, setSlogan] = useState(team?.slogan ?? "");
  const savingRef = useRef(false);
  if (!team)
    return (
      <Page>
        <Back />
        <Title>Team not found</Title>
      </Page>
    );
  const stats = playerStats(d),
    table = standings(d),
    standing = table.find((t) => t.id === id),
    squad = d.players
      .filter((p) => p.team_id === id)
      .sort((a, b) => a.sort_order - b.sort_order);
  const fixtures = d.matches
    .filter((match) => match.home_team_id === id || match.away_team_id === id)
    .sort(
      (a, b) =>
        lineupOrder[a.status] - lineupOrder[b.status] ||
        (a.status === "finished"
          ? b.kickoff_at.localeCompare(a.kickoff_at)
          : a.kickoff_at.localeCompare(b.kickoff_at)),
    );
  const move = (index: number, delta: number) =>
    attempt(async () => {
      const a = squad[index],
        b = squad[index + delta];
      if (!b) return;
      await dispatch("player.save", { ...a, sort_order: b.sort_order });
      await dispatch("player.save", { ...b, sort_order: a.sort_order });
    });
  const entries = paste
    ? rosterNames(names)
    : slots.map((slot) => slot.trim()).filter(Boolean);
  const saveSquad = () =>
    attempt(async () => {
      if (savingRef.current) return;
      if (
        !entries.length ||
        entries.length > 50 ||
        entries.some((entry) => entry.length > 80)
      )
        throw Error("Enter 1–50 names, up to 80 characters each.");
      savingRef.current = true;
      setSaving(true);
      try {
        await dispatch("squad.add", {
          id: team.id,
          players: entries.map((entry) => ({ id: newId(), name: entry })),
        });
        setSlots(emptySlots());
        setNames("");
        setPaste(false);
        setRegister(false);
      } finally {
        savingRef.current = false;
        setSaving(false);
      }
    });
  return (
    <Page>
      <Back label="Teams" />
      <View style={styles.row}>
        <Crest team={team} size={70} />
        <View style={{ flex: 1, gap: 5 }}>
          <Title>{team.name}</Title>
          {team.slogan && <Body>{team.slogan}</Body>}
          {standing && (
            <Label color={C.lime}>
              {table.indexOf(standing) + 1} in the table
            </Label>
          )}
        </View>
      </View>
      <Button secondary onPress={() => setLineupPicker(true)}>
        View match lineups
      </Button>
      <Sheet
        title="Match lineups"
        visible={lineupPicker}
        onClose={() => setLineupPicker(false)}
      >
        {!fixtures.length && (
          <Body muted>Lineups appear when this team has a fixture.</Body>
        )}
        {fixtures.map((match) => {
          const opponent = teamFor(
            d,
            match.home_team_id === id ? match.away_team_id : match.home_team_id,
          );
          const status =
            match.status === "live"
              ? "Live"
              : match.status === "finished"
                ? "Full time"
                : "Upcoming";
          return (
            <Card key={match.id}>
              <Label>
                {status} · {new Date(match.kickoff_at).toLocaleDateString()}
              </Label>
              <Button
                secondary
                onPress={() => {
                  setLineupPicker(false);
                  router.push({
                    pathname: "/lineup/[id]",
                    params: { id: match.id, team: id },
                  });
                }}
              >
                View lineup versus {opponent?.name ?? "opponent"}
              </Button>
            </Card>
          );
        })}
      </Sheet>
      {standing && (
        <Card>
          <View style={[styles.row, { justifyContent: "space-between" }]}>
            {[
              ["Goals scored", standing.gf],
              ["Goals conceded", standing.ga],
            ].map(([key, value]) => (
              <View key={key} style={{ flex: 1 }}>
                <Title>{value}</Title>
                <Label>{key}</Label>
              </View>
            ))}
          </View>
        </Card>
      )}
      <TeamCrestControls
        tournament={team.tournament_id}
        team={team.id}
        registered={team.registration_crest}
      />
      {standing && (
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
      )}
      {canEdit() && (
        <View style={styles.wrap}>
          <Button
            secondary
            onPress={() => {
              setName(team.name);
              setCode(team.short_code);
              setColor(team.crest_color);
              setSlogan(team.slogan ?? "");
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
          <Button secondary onPress={() => setRegister(true)}>
            Register squad
          </Button>
        </View>
      )}
      <View style={[styles.row, { justifyContent: "space-between" }]}>
        <Label>Squad · {squad.length} players</Label>
        {squad.length > 0 && (
          <TournamentShare
            compact
            label="Share squad"
            card={{
              category: "Teams",
              title: `${team.name} squad`,
              tournament: d.tournament.name,
              rows: squad.map((player) => ({
                name:
                  player.shirt_number === null
                    ? player.name
                    : `${player.shirt_number}. ${player.name}`,
                detail: [
                  player.position,
                  player.is_captain ? "Captain" : undefined,
                ]
                  .filter(Boolean)
                  .join(" · "),
              })),
            }}
          />
        )}
      </View>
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
        <Input
          label="Team slogan (optional)"
          value={slogan}
          onChangeText={setSlogan}
          maxLength={100}
        />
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
                id: team.id,
                name: name.trim(),
                short_code: code.trim().toUpperCase(),
                crest_color: color,
                slogan: slogan.trim() || null,
              });
              setEdit(false);
            })
          }
        >
          Save team
        </Button>
      </Sheet>
      <Sheet
        title="Register squad"
        visible={register}
        onClose={() => {
          if (!savingRef.current) setRegister(false);
        }}
        footer={
          <Button disabled={saving || !entries.length} onPress={saveSquad}>
            {saving
              ? "Saving squad…"
              : `Add ${entries.length} ${entries.length === 1 ? "player" : "players"}`}
          </Button>
        }
      >
        <Body muted>
          {paste
            ? "Paste one name per line, up to 50 players."
            : "Enter up to 15 names. Skip empty slots and add shirt numbers and positions later."}
        </Body>
        <Button secondary disabled={saving} onPress={() => setPaste(!paste)}>
          {paste ? "Enter names individually" : "Paste a list of names"}
        </Button>
        {paste ? (
          <>
            <Input
              multiline
              label="Player names"
              value={names}
              onChangeText={setNames}
            />
            <RosterImport
              tournament={team.tournament_id}
              names={names}
              onChange={setNames}
              existing={squad.map((player) => player.name)}
            />
          </>
        ) : (
          slots.map((value, slot) => (
            <Input
              key={slot}
              label={`Player ${slot + 1}`}
              value={value}
              maxLength={80}
              onChangeText={(next) =>
                setSlots((current) =>
                  current.map((entry, index) =>
                    index === slot ? next : entry,
                  ),
                )
              }
            />
          ))
        )}
      </Sheet>
    </Page>
  );
}
