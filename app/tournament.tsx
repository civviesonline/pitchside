import { useRef, useState } from "react";
import { View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import {
  Back,
  Body,
  Button,
  Card,
  Chip,
  Input,
  Label,
  Page,
  Title,
  styles,
} from "../src/components/ui";
import {
  CompetitionSchedule,
  CompetitionSetup,
} from "../src/components/competition-schedule";
import { FanHubShare } from "../src/components/fan-hub-share";
import { SideSizePicker } from "../src/components/side-size-picker";
import { TournamentPicker } from "../src/components/tournament-picker";
import type { Snapshot, Tournament } from "../src/domain/types";
import { queryClient } from "../src/lib/query";
import { supabase } from "../src/lib/supabase";
import {
  acceptSnapshot,
  actor,
  newId,
  queue,
  useApp,
  useData,
} from "../src/state/store";

export default function TournamentScreen() {
  const { create, edit, schedule } = useLocalSearchParams<{
    create?: string;
    edit?: string;
    schedule?: string;
  }>();
  const data = useData();
  const { tournament } = data;
  const user = useApp((s) => s.userId);
  const demo = useApp((s) => s.mode === "demo");
  const role = useApp((s) => s.role);
  const ready = useApp((s) => s.ready);
  const active = Boolean(tournament.id && !tournament.is_sunday_match);
  const creating = create === "1";
  const editing = edit === "1";
  const scheduling = schedule === "1";
  const admin = Boolean(user && role === "admin" && !demo);
  const details = tournament.details ?? {};
  return (
    <Page>
      <Back />
      <Title>
        {creating
          ? "Host a tournament"
          : editing
            ? "Edit tournament profile"
            : scheduling
              ? tournament.name
              : "Tournament"}
      </Title>
      {!ready ? (
        <Body muted>Loading Pitchside…</Body>
      ) : scheduling ? (
        active && tournament.competition ? (
          <CompetitionSchedule
            data={data}
            plan={tournament.competition}
            onMatch={(id) => router.push(`/match/${id}`)}
          />
        ) : active && admin ? (
          <CompetitionSetup key={tournament.id} data={data} />
        ) : (
          <Body muted>
            A tournament admin can publish a league schedule or knockout bracket
            here.
          </Body>
        )
      ) : creating || editing ? (
        creating && !user ? (
          <Button onPress={() => router.push("/settings")}>
            Sign in to host
          </Button>
        ) : editing && (!active || role !== "admin" || !user) ? (
          <Body>Only the active tournament’s admin can edit its profile.</Body>
        ) : (
          <TournamentForm
            key={creating ? "new" : tournament.id}
            tournament={creating ? undefined : tournament}
          />
        )
      ) : (
        <>
          {active && (
            <Card accent>
              <View style={[styles.row, { justifyContent: "space-between" }]}>
                <Label>Tournament profile</Label>
                {!demo && (
                  <FanHubShare id={tournament.id} name={tournament.name} />
                )}
              </View>
              <Title>{tournament.name}</Title>
              <Body muted>
                {[tournament.season, details.venue].filter(Boolean).join(" · ")}
              </Body>
              {details.organizer && <Body>Hosted by {details.organizer}</Body>}
              {details.start_date && (
                <Body>
                  {details.start_date}
                  {details.end_date && ` to ${details.end_date}`}
                </Body>
              )}
              {details.description && <Body>{details.description}</Body>}
              <Body>
                {data.teams.length}
                {details.team_target ? ` of ${details.team_target}` : ""} teams
                · {data.players.length} players
              </Body>
              <Body muted>
                {tournament.default_format === "two_halves"
                  ? `${tournament.default_duration_minutes} min per half · ${tournament.halftime_minutes} min break`
                  : `${tournament.default_duration_minutes} min continuous`}
                {details.players_per_side
                  ? ` · ${details.players_per_side} per side including goalkeeper`
                  : ""}
              </Body>
              {details.rules && (
                <>
                  <Label>Competition rules</Label>
                  <Body>{details.rules}</Body>
                </>
              )}
              {(admin || tournament.competition) && (
                <Button onPress={() => router.push("/tournament?schedule=1")}>
                  {tournament.competition?.format === "knockout"
                    ? "View knockout bracket"
                    : tournament.competition
                      ? "View league schedule"
                      : "Set up competition schedule"}
                </Button>
              )}
              <Button
                secondary={Boolean(admin || tournament.competition)}
                onPress={() => router.push(`/follow/${tournament.id}`)}
              >
                Open fan hub
              </Button>
              <Button secondary onPress={() => router.replace("/")}>
                Open matchday
              </Button>
              <Button secondary onPress={() => router.push("/teams")}>
                {user && role === "admin"
                  ? "Manage teams and squads"
                  : "View teams and squads"}
              </Button>
              {user && role === "admin" && (
                <Button
                  secondary
                  onPress={() => router.replace("/tournament?edit=1")}
                >
                  Edit tournament profile
                </Button>
              )}
            </Card>
          )}
          <TournamentPicker />
          <Button onPress={() => router.replace("/tournament?create=1")}>
            Host a tournament
          </Button>
        </>
      )}
    </Page>
  );
}

function TournamentForm({ tournament }: { tournament?: Tournament }) {
  const online = useApp((s) => s.online);
  const details = tournament?.details;
  const year = new Date().getFullYear();
  const [fields, setFields] = useState({
    name: tournament?.name ?? "",
    season: tournament?.season ?? `${year}/${String(year + 1).slice(-2)}`,
    organizer: details?.organizer ?? "",
    venue: details?.venue ?? "",
    start_date: details?.start_date ?? "",
    end_date: details?.end_date ?? "",
    description: details?.description ?? "",
    rules: details?.rules ?? "",
    team_target: details?.team_target?.toString() ?? "",
    players_per_side: details?.players_per_side?.toString() ?? "6",
    default_duration_minutes: String(
      tournament?.default_duration_minutes ?? 25,
    ),
    halftime_minutes: String(tournament?.halftime_minutes ?? 5),
  });
  const [format, setFormat] = useState(
    tournament?.default_format ?? "two_halves",
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const request = useRef<string | null>(null);
  const submitting = useRef(false);

  function input(
    key: keyof typeof fields,
    label: string,
    maxLength: number,
    options: {
      multiline?: boolean;
      keyboardType?: "numeric";
      placeholder?: string;
    } = {},
  ) {
    return (
      <Input
        label={label}
        value={fields[key]}
        onChangeText={(value) =>
          setFields((previous) => ({ ...previous, [key]: value }))
        }
        maxLength={maxLength}
        {...options}
      />
    );
  }

  async function save() {
    if (submitting.current || !online) return;
    const owner = actor();
    const state = useApp.getState();
    const pending = () =>
      useApp.getState().ops.some((op) => op.owner === owner);
    if (!supabase || !owner) {
      setMessage("Sign in to manage a tournament.");
      return;
    }
    if (!tournament && pending()) {
      setMessage("Sync pending actions before creating a tournament.");
      return;
    }
    if (!fields.name.trim() || !fields.season.trim()) {
      setMessage("Enter a tournament name and season.");
      return;
    }
    const dateFields = [fields.start_date, fields.end_date].filter(Boolean);
    if (
      dateFields.some((date) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith("0000"))
          return true;
        const parsed = new Date(date);
        return (
          !Number.isFinite(parsed.getTime()) ||
          parsed.toISOString().slice(0, 10) !== date
        );
      }) ||
      (fields.end_date &&
        (!fields.start_date || fields.end_date < fields.start_date))
    ) {
      setMessage(
        "Use valid dates in YYYY-MM-DD format. The end date must follow the start date.",
      );
      return;
    }
    const players = Number(fields.players_per_side);
    const teams = fields.team_target === "" ? null : Number(fields.team_target);
    const minutes = Number(fields.default_duration_minutes);
    const breakMinutes =
      format === "single" ? 0 : Number(fields.halftime_minutes);
    const between = (value: number, low: number, high: number) =>
      Number.isInteger(value) && value >= low && value <= high;
    if (
      !between(players, 2, 20) ||
      (teams !== null && !between(teams, 2, 128)) ||
      !between(minutes, 1, 120) ||
      !between(breakMinutes, 0, 30)
    ) {
      setMessage(
        "Use 2 to 20 starters, 2 to 128 planned teams, 1 to 120 match minutes and 0 to 30 break minutes.",
      );
      return;
    }
    submitting.current = true;
    setBusy(true);
    setMessage("");
    const id = tournament?.id ?? (request.current ??= newId());
    try {
      const { data, error } = await supabase.rpc("save_tournament_profile", {
        p_id: id,
        p_create: !tournament,
        p_profile: {
          ...fields,
          team_target: teams,
          players_per_side: players,
          default_format: format,
          default_duration_minutes: minutes,
          halftime_minutes: breakMinutes,
        },
      });
      if (error) throw Error(error.message);
      const snapshot = data as Snapshot;
      if (actor() !== owner) return;
      if (tournament) {
        await acceptSnapshot(snapshot, state.revision);
      } else {
        const accepted = await queue.replaceBase(
          snapshot,
          () =>
            actor() === owner &&
            !pending() &&
            useApp.getState().base.tournament.id === state.base.tournament.id,
        );
        if (!accepted)
          throw Error("Tournament saved. Open it from the tournament list.");
        if (actor() === owner && useApp.getState().base.tournament.id === id)
          useApp.setState({ role: "admin", error: "" });
      }
      router.replace("/tournament");
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not save the tournament.",
      );
    } finally {
      void queryClient.invalidateQueries({ queryKey: ["snapshot", id] });
      void queryClient.invalidateQueries({ queryKey: ["tournament-list"] });
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <Card>
        <Label>Competition details</Label>
        {input("name", "Tournament name", 100)}
        {input("season", "Season", 40)}
        {input("organizer", "Organizer", 80)}
        {input("venue", "Venue", 80)}
        {input("start_date", "Start date", 10, { placeholder: "YYYY-MM-DD" })}
        {input("end_date", "End date", 10, { placeholder: "YYYY-MM-DD" })}
        {input("description", "Description", 500, { multiline: true })}
      </Card>
      <Card>
        <Label>Team setup and rules</Label>
        {input("team_target", "Planned teams", 3, { keyboardType: "numeric" })}
        <SideSizePicker
          value={fields.players_per_side}
          onChange={(value) =>
            setFields((previous) => ({ ...previous, players_per_side: value }))
          }
        />
        {input("rules", "Competition rules", 2000, { multiline: true })}
      </Card>
      <Card>
        <Label>Default match clock</Label>
        <View style={styles.wrap}>
          <Chip
            selected={format === "two_halves"}
            onPress={() => setFormat("two_halves")}
          >
            Two halves
          </Chip>
          <Chip
            selected={format === "single"}
            onPress={() => setFormat("single")}
          >
            Continuous
          </Chip>
        </View>
        {input(
          "default_duration_minutes",
          format === "single" ? "Match length (minutes)" : "Minutes per half",
          3,
          { keyboardType: "numeric" },
        )}
        {format === "two_halves" &&
          input("halftime_minutes", "Halftime (minutes)", 2, {
            keyboardType: "numeric",
          })}
      </Card>
      <View accessibilityLiveRegion="polite">
        {(message || !online) && (
          <Body>{message || "Reconnect to save the tournament."}</Body>
        )}
      </View>
      <Button disabled={busy || !online} onPress={() => void save()}>
        {busy
          ? "Saving…"
          : tournament
            ? "Save tournament profile"
            : "Create tournament"}
      </Button>
    </>
  );
}
