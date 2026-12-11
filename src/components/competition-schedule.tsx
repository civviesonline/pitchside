import { useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { score, teamFor } from "../domain/football";
import type {
  Competition,
  CompetitionFixture,
  Snapshot,
} from "../domain/types";
import { queryClient } from "../lib/query";
import { supabase } from "../lib/supabase";
import { C, F } from "../lib/theme";
import { actor, newId, useApp } from "../state/store";
import {
  Body,
  Button,
  Card,
  Chip,
  Crest,
  Input,
  Label,
  Title,
  styles,
} from "./ui";

const formatKickoff = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

function roundName(plan: Competition, round: number, lastRound: number) {
  if (plan.format === "league") return `Round ${round}`;
  if (round === lastRound) return "Final";
  if (round === lastRound - 1) return "Semifinals";
  if (round === lastRound - 2) return "Quarterfinals";
  return `Round of ${2 ** (lastRound - round + 1)}`;
}

export function CompetitionSchedule({
  data,
  plan,
  preview = false,
  onMatch,
}: {
  data: Snapshot;
  plan: Competition;
  preview?: boolean;
  onMatch?: (id: string) => void;
}) {
  const rounds = new Map<number, CompetitionFixture[]>();
  for (const fixture of plan.fixtures) {
    const group = rounds.get(fixture.round);
    if (group) group.push(fixture);
    else rounds.set(fixture.round, [fixture]);
  }
  const lastRound = rounds.size;
  const final = rounds.get(lastRound)?.[0];
  const champion =
    plan.format === "knockout" && final?.winner_team_id
      ? teamFor(data, final.winner_team_id)
      : undefined;
  return (
    <View style={{ gap: 14 }}>
      {champion && (
        <Card accent>
          <Label color={C.lime}>Champion</Label>
          <View style={styles.row}>
            <Crest team={champion} size={36} />
            <Title>{champion.name}</Title>
          </View>
        </Card>
      )}
      <Card>
        <Label color={C.lime}>
          {preview ? "Schedule preview" : "Competition schedule"}
        </Label>
        <Title>
          {plan.format === "knockout" ? "Knockout bracket" : "League schedule"}
        </Title>
        <Body muted>
          {plan.team_ids.length} teams · {lastRound}{" "}
          {lastRound === 1 ? "round" : "rounds"}
          {plan.format === "league"
            ? plan.legs === 2
              ? " · Home and away"
              : " · Single round robin"
            : " · Single elimination"}
        </Body>
      </Card>
      {[...rounds].map(([round, fixtures]) => (
        <View key={round} style={scheduleStyles.round}>
          <Label color={C.lime}>{roundName(plan, round, lastRound)}</Label>
          {fixtures.map((fixture) => (
            <ScheduleMatch
              key={fixture.position}
              data={data}
              plan={plan}
              fixture={fixture}
              onMatch={preview ? undefined : onMatch}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

function ScheduleMatch({
  data,
  plan,
  fixture,
  onMatch,
}: {
  data: Snapshot;
  plan: Competition;
  fixture: CompetitionFixture;
  onMatch?: (id: string) => void;
}) {
  const match = data.matches.find((entry) => entry.id === fixture.match_id);
  const result =
    match && match.status !== "scheduled" ? score(match, data.events) : null;
  const bye = fixture.match_id === null;
  const ready = fixture.home_team_id && fixture.away_team_id;
  const state = bye
    ? "Bye · advances"
    : match?.status === "live"
      ? "Live"
      : match?.status === "finished"
        ? "Full time"
        : ready
          ? "Scheduled"
          : "Awaiting winners";
  const canOpen = match && onMatch;
  const home = teamFor(data, fixture.home_team_id ?? "");
  const away = teamFor(data, fixture.away_team_id ?? "");
  const displaySides = bye
    ? [{ team: home ?? away, goals: null, side: 0 }]
    : [
        { team: home, goals: result?.home, side: 0 },
        { team: away, goals: result?.away, side: 1 },
      ];
  const kickoff = match?.kickoff_at ?? fixture.kickoff_at;
  return (
    <Pressable
      accessibilityRole={canOpen ? "button" : undefined}
      accessibilityLabel={
        canOpen ? `Open ${home?.name} vs ${away?.name}` : undefined
      }
      onPress={canOpen ? () => onMatch(match.id) : undefined}
      style={scheduleStyles.match}
    >
      <View style={[styles.row, { justifyContent: "space-between" }]}>
        <Label color={match?.status === "live" ? C.lime : C.muted}>
          {state}
        </Label>
        {kickoff && <Label>{formatKickoff.format(new Date(kickoff))}</Label>}
      </View>
      {displaySides.map(({ team, goals, side }) => {
        const winner = Boolean(team && team.id === fixture.winner_team_id);
        return (
          <View key={side} style={styles.row}>
            {team && <Crest team={team} size={25} />}
            <Text style={[scheduleStyles.team, winner && { color: C.lime }]}>
              {team?.name ??
                `Winner of match ${2 * fixture.position - 1 + side}`}
            </Text>
            {goals != null && (
              <Label color={winner ? C.lime : C.text}>{goals}</Label>
            )}
          </View>
        );
      })}
      {fixture.decided_on_penalties &&
        result &&
        result.home === result.away && (
          <Body muted>
            {teamFor(data, fixture.winner_team_id ?? "")?.name} win on penalties
          </Body>
        )}
      {kickoff && <Body muted>{match?.pitch ?? plan.pitch}</Body>}
    </Pressable>
  );
}

export function CompetitionSetup({ data }: { data: Snapshot }) {
  const { tournament, teams } = data;
  const online = useApp((state) => state.online);
  const hasPending = useApp((state) =>
    state.ops.some(
      (op) => op.tournamentId === tournament.id && op.owner === state.userId,
    ),
  );
  const busy = useRef(false);
  const [requestId, setRequestId] = useState(newId);
  const [format, setFormat] = useState<Competition["format"]>("league");
  const [legs, setLegs] = useState(1);
  const [shuffled, setShuffled] = useState(false);
  const [selected, setSelected] = useState<string[]>(() =>
    teams.map((team) => team.id),
  );
  const [date, setDate] = useState(
    tournament.details?.start_date ?? new Date().toLocaleDateString("en-CA"),
  );
  const [time, setTime] = useState("15:00");
  const [pitch, setPitch] = useState(tournament.details?.venue || "Pitch 1");
  const [days, setDays] = useState("7");
  const [breakMinutes, setBreakMinutes] = useState("10");
  const [message, setMessage] = useState("");
  const [progress, setProgress] = useState("");
  const [preview, setPreview] = useState<{ key: string; plan: Competition }>();
  const [published, setPublished] = useState<Competition>();

  const teamIds = teams
    .filter((team) => selected.includes(team.id))
    .map((team) => team.id)
    .sort();
  const setup = {
    format,
    team_ids: teamIds,
    first_kickoff: `${date}T${time}:00`,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    pitch: pitch.trim(),
    round_days: Number(days),
    turnaround_minutes: Number(breakMinutes),
    legs: format === "league" ? legs : 1,
    shuffled: format === "knockout" && shuffled,
  };
  const key = JSON.stringify(setup);
  const valid =
    teamIds.length >= 2 &&
    teamIds.length <= 32 &&
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    /^([01]\d|2[0-3]):[0-5]\d$/.test(time) &&
    /^\d{1,2}$/.test(days) &&
    +days <= 60 &&
    /^\d{1,3}$/.test(breakMinutes) &&
    +breakMinutes <= 120 &&
    Boolean(setup.pitch);
  const disabled = !valid || !online || hasPending || Boolean(progress);

  async function generate(publish: boolean) {
    if (busy.current || disabled || !supabase || !actor()) return;
    if (!publish) setPreview(undefined);
    busy.current = true;
    setProgress(publish ? "Publishing…" : "Generating…");
    setMessage("");
    try {
      const { data: response, error } = await supabase.rpc(
        "schedule_competition",
        {
          p_tournament: tournament.id,
          p_id: requestId,
          p_setup: setup,
          p_publish: publish,
        },
      );
      if (error) throw new Error(error.message);
      if (publish) {
        setPublished(response as Competition);
        void queryClient.invalidateQueries({
          queryKey: ["snapshot", tournament.id],
        });
        void queryClient.invalidateQueries({
          queryKey: ["fan-hub", tournament.id],
        });
      } else setPreview({ key, plan: response as Competition });
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not generate the schedule.",
      );
    } finally {
      busy.current = false;
      setProgress("");
    }
  }

  if (published) return <CompetitionSchedule data={data} plan={published} />;
  return (
    <>
      <Card>
        <Label color={C.lime}>Set up competition</Label>
        <View style={styles.wrap}>
          <Chip
            selected={format === "league"}
            onPress={() => setFormat("league")}
          >
            League
          </Chip>
          <Chip
            selected={format === "knockout"}
            onPress={() => setFormat("knockout")}
          >
            Knockout
          </Chip>
        </View>
        {format === "league" ? (
          <>
            <Body muted>
              Every team plays every other team. Matching fixtures already on
              the calendar are included in the schedule.
            </Body>
            <View style={styles.wrap}>
              <Chip selected={legs === 1} onPress={() => setLegs(1)}>
                Play once
              </Chip>
              <Chip selected={legs === 2} onPress={() => setLegs(2)}>
                Home and away
              </Chip>
            </View>
          </>
        ) : (
          <>
            <Body muted>
              Winners advance after full time. Teams with a first-round bye
              advance automatically.
            </Body>
            <View style={styles.wrap}>
              <Chip selected={!shuffled} onPress={() => setShuffled(false)}>
                Seed by team name
              </Chip>
              <Chip selected={shuffled} onPress={() => setShuffled(true)}>
                Random draw
              </Chip>
              {shuffled && (
                <Chip
                  onPress={() => {
                    if (busy.current) return;
                    setRequestId(newId());
                    setPreview(undefined);
                  }}
                >
                  Reshuffle
                </Chip>
              )}
            </View>
          </>
        )}
        <Label>Registered teams · {teamIds.length} selected</Label>
        <View style={styles.wrap}>
          {teams.map((team) => (
            <Chip
              key={team.id}
              selected={selected.includes(team.id)}
              onPress={() =>
                setSelected((current) =>
                  current.includes(team.id)
                    ? current.filter((id) => id !== team.id)
                    : [...current, team.id],
                )
              }
            >
              {team.name}
            </Chip>
          ))}
        </View>
        {(teamIds.length < 2 || teamIds.length > 32) && (
          <Body muted>Select 2 to 32 registered teams.</Body>
        )}
        {teams.length < 2 && (
          <Button secondary onPress={() => router.push("/teams")}>
            Register teams
          </Button>
        )}
      </Card>
      <Card>
        <Label>Kickoffs</Label>
        <Input
          label="First match date (YYYY-MM-DD)"
          value={date}
          onChangeText={setDate}
          maxLength={10}
        />
        <Input
          label="First kickoff (24-hour time)"
          value={time}
          onChangeText={setTime}
          maxLength={5}
        />
        <Input
          label="Pitch"
          value={pitch}
          onChangeText={setPitch}
          maxLength={80}
        />
        <Input
          label="Days between rounds"
          value={days}
          onChangeText={setDays}
          keyboardType="numeric"
          maxLength={2}
        />
        <Input
          label="Minutes between games on the pitch"
          value={breakMinutes}
          onChangeText={setBreakMinutes}
          keyboardType="numeric"
          maxLength={3}
        />
        <Body muted>
          Use 0 days for same-day rounds. Times use {setup.timezone}. Fixtures
          use the tournament’s default match clock.
        </Body>
      </Card>
      <View accessibilityLiveRegion="polite">
        {progress || message || !online || hasPending ? (
          <Body>
            {progress ||
              message ||
              (!online
                ? "Reconnect to generate a schedule."
                : "Sync pending changes before generating a schedule.")}
          </Body>
        ) : null}
      </View>
      {preview?.key === key && valid ? (
        <>
          <CompetitionSchedule data={data} plan={preview.plan} preview />
          <Button disabled={disabled} onPress={() => void generate(true)}>
            Publish{" "}
            {format === "league" ? "league schedule" : "knockout bracket"}
          </Button>
        </>
      ) : (
        <Button disabled={disabled} onPress={() => void generate(false)}>
          Preview schedule
        </Button>
      )}
    </>
  );
}

const scheduleStyles = StyleSheet.create({
  round: {
    borderLeftWidth: 2,
    borderLeftColor: C.border,
    paddingLeft: 12,
    gap: 8,
  },
  match: {
    gap: 7,
    backgroundColor: C.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
    padding: 12,
  },
  team: { color: C.text, fontFamily: F.bold, flex: 1, fontSize: 15 },
});
