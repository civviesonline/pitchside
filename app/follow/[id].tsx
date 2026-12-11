import { useState } from "react";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import Radio from "lucide-react-native/icons/radio";
import { CompetitionSchedule } from "../../src/components/competition-schedule";
import { FanHubShare } from "../../src/components/fan-hub-share";
import { EventRow, Fixture, Scoreboard } from "../../src/components/match";
import {
  Body,
  Button,
  Card,
  Chip,
  Crest,
  Label,
  Page,
  Title,
  styles,
} from "../../src/components/ui";
import {
  scoringLeaders,
  teamFor,
  tournamentStandings,
} from "../../src/domain/football";
import type { Match, Snapshot } from "../../src/domain/types";
import { useFanHub } from "../../src/lib/fan-hub";
import { C, F } from "../../src/lib/theme";

type FanSection =
  "Matches" | "Standings" | "Schedule" | "Bracket" | "Top scorers";

export default function FanHubRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const hub = useFanHub(typeof id === "string" ? id.toLowerCase() : "");
  return (
    <Page showStatus={false}>
      <View style={fanStyles.frame}>
        {hub.snapshot ? (
          <FanHub
            key={hub.snapshot.tournament.id}
            hub={hub}
            data={hub.snapshot}
          />
        ) : (
          <Card>
            <Label color={C.lime}>Pitchside</Label>
            <Title>
              {hub.unavailable
                ? "Tournament unavailable"
                : hub.loading && !hub.stale
                  ? "Opening fan hub…"
                  : "Could not load the fan hub"}
            </Title>
            {hub.unavailable ? (
              <Button secondary onPress={() => router.replace("/")}>
                Open Pitchside
              </Button>
            ) : hub.stale ? (
              <Body muted>
                Reconnect to see the latest scores and fixtures.
              </Body>
            ) : !hub.loading ? (
              <Button secondary onPress={() => void hub.refresh()}>
                Try again
              </Button>
            ) : null}
          </Card>
        )}
      </View>
    </Page>
  );
}

function FanHub({
  data,
  hub,
}: {
  data: Snapshot;
  hub: ReturnType<typeof useFanHub>;
}) {
  const { tournament } = data;
  const [section, setSection] = useState<FanSection>("Matches");
  const plan = tournament.competition;
  const sections: FanSection[] =
    plan?.format === "knockout"
      ? ["Matches", "Bracket", "Top scorers"]
      : plan
        ? ["Matches", "Schedule", "Standings", "Top scorers"]
        : ["Matches", "Standings", "Top scorers"];
  const [opened, setOpened] = useState("");
  const current = data.matches.find((match) => match.id === opened);
  const live = data.matches.filter((match) => match.status === "live");
  const lastUpdate = hub.receivedAt
    ? new Date(hub.receivedAt).toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit",
      })
    : "";
  const details = [tournament.season, tournament.details?.venue]
    .filter(Boolean)
    .join(" · ");
  const clockSource = {
    offset: hub.offset,
    frozenAt:
      hub.stale && hub.receivedAt ? hub.receivedAt + hub.offset : undefined,
  };

  return (
    <>
      <Stack.Screen options={{ title: `${tournament.name} | Pitchside` }} />
      <View style={fanStyles.masthead}>
        <View
          pointerEvents="none"
          importantForAccessibility="no-hide-descendants"
          style={fanStyles.pitchLines}
        >
          <View style={fanStyles.pitchCircle} />
        </View>
        <View style={[styles.row, { justifyContent: "space-between" }]}>
          <View style={[styles.row, { gap: 8 }]}>
            <Radio size={16} color={C.lime} />
            <Label color={C.lime}>Pitchside · Fan hub</Label>
          </View>
          {!hub.demo && (
            <FanHubShare id={tournament.id} name={tournament.name} />
          )}
        </View>
        <Text accessibilityRole="header" style={fanStyles.heroTitle}>
          {tournament.name}
        </Text>
        {details !== "" && <Body muted>{details}</Body>}
        <View style={styles.row} accessibilityLiveRegion="polite">
          {live.length > 0 && !hub.stale && (
            <Label color={C.lime}>● {live.length} live</Label>
          )}
          {hub.demo ? (
            <Label>Sample tournament</Label>
          ) : (
            lastUpdate !== "" && (
              <Label>
                {hub.stale ? "Last updated" : "Updated"} {lastUpdate}
              </Label>
            )
          )}
        </View>
      </View>
      {hub.stale && !hub.demo && (
        <Card>
          <Body>
            Showing the last update. Scores will refresh when Pitchside
            reconnects.
          </Body>
          <Button secondary onPress={() => void hub.refresh()}>
            Refresh scores
          </Button>
        </Card>
      )}
      <View style={fanStyles.tabs} accessibilityLabel="Fan hub sections">
        {sections.map((label) => (
          <View style={{ flex: 1 }} key={label}>
            <Chip
              selected={section === label}
              style={fanStyles.tab}
              onPress={() => {
                setSection(label);
                setOpened("");
              }}
            >
              {label}
            </Chip>
          </View>
        ))}
      </View>
      {section === "Standings" ? (
        <FanStandings data={data} />
      ) : (section === "Schedule" || section === "Bracket") && plan ? (
        <CompetitionSchedule
          data={data}
          plan={plan}
          onMatch={(id) => {
            setOpened(id);
            setSection("Matches");
          }}
        />
      ) : section === "Top scorers" ? (
        <FanScorers data={data} />
      ) : current ? (
        <FanMatch
          data={data}
          match={current}
          clockSource={clockSource}
          onClose={() => setOpened("")}
        />
      ) : (
        <FanFixtures
          data={data}
          live={live}
          clockSource={clockSource}
          onOpen={setOpened}
        />
      )}
    </>
  );
}

type ClockSource = NonNullable<Parameters<typeof Scoreboard>[0]["clockSource"]>;

function FanFixtures({
  data,
  live,
  clockSource,
  onOpen,
}: {
  data: Snapshot;
  live: Match[];
  clockSource: ClockSource;
  onOpen: (id: string) => void;
}) {
  const upcoming = data.matches
    .filter((match) => match.status === "scheduled")
    .sort((a, b) => a.kickoff_at.localeCompare(b.kickoff_at));
  const results = data.matches
    .filter((match) => match.status === "finished")
    .sort((a, b) => b.kickoff_at.localeCompare(a.kickoff_at));
  return (
    <>
      {live.length > 0 && (
        <View style={fanStyles.group}>
          <Title>Live matches</Title>
          {live.map((match) => (
            <View key={match.id} style={{ gap: 8 }}>
              <Scoreboard data={data} match={match} clockSource={clockSource} />
              <Button
                secondary
                label={`Match events for ${teamFor(data, match.home_team_id)?.name} versus ${teamFor(data, match.away_team_id)?.name}`}
                onPress={() => onOpen(match.id)}
              >
                Match events
              </Button>
            </View>
          ))}
        </View>
      )}
      <View style={fanStyles.group}>
        <Title>Upcoming fixtures</Title>
        {upcoming.length === 0 && <Body muted>No upcoming fixtures.</Body>}
        {upcoming.map((match) => (
          <Fixture
            key={match.id}
            data={data}
            match={match}
            onOpen={() => onOpen(match.id)}
          />
        ))}
      </View>
      {results.length > 0 && (
        <View style={fanStyles.group}>
          <Title>Results</Title>
          {results.map((match) => (
            <Fixture
              key={match.id}
              data={data}
              match={match}
              onOpen={() => onOpen(match.id)}
            />
          ))}
        </View>
      )}
    </>
  );
}

function FanMatch({
  data,
  match,
  clockSource,
  onClose,
}: {
  data: Snapshot;
  match: Match;
  clockSource: ClockSource;
  onClose: () => void;
}) {
  const events = data.events
    .filter((event) => event.match_id === match.id && !event.deleted_at)
    .sort(
      (a, b) => b.minute - a.minute || b.created_at.localeCompare(a.created_at),
    );
  const schedule = new Date(match.kickoff_at).toLocaleString([], {
    weekday: "long",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
  return (
    <View style={fanStyles.group}>
      <Button secondary onPress={onClose}>
        Back to fixtures
      </Button>
      {match.status === "scheduled" ? (
        <Card>
          <Title>
            {teamFor(data, match.home_team_id)?.name} vs{" "}
            {teamFor(data, match.away_team_id)?.name}
          </Title>
          <Body>
            {schedule} · {match.pitch}
          </Body>
        </Card>
      ) : (
        <>
          <Scoreboard
            large={match.status === "live"}
            data={data}
            match={match}
            clockSource={clockSource}
          />
          <Title>
            {match.status === "finished" ? "Full-time summary" : "Match events"}
          </Title>
          {match.report_note !== "" && <Body>{match.report_note}</Body>}
          {events.length === 0 && (
            <Body muted>No match events recorded yet.</Body>
          )}
          {events.map((event) => (
            <EventRow key={event.id} data={data} event={event} />
          ))}
        </>
      )}
    </View>
  );
}

function FanStandings({ data }: { data: Snapshot }) {
  const rows = tournamentStandings(data);
  const columns = [
    ["P", "Played"],
    ["GF", "Goals for"],
    ["GA", "Goals against"],
    ["GD", "Goal difference"],
    ["Pts", "Points"],
  ];
  return (
    <View style={fanStyles.group}>
      <Title>Standings</Title>
      {rows.length === 0 ? (
        <Body muted>No teams registered yet.</Body>
      ) : (
        <>
          <View style={[styles.row, { paddingHorizontal: 10 }]}>
            <Text style={fanStyles.rank}>#</Text>
            <View style={{ flex: 1 }}>
              <Label>Team</Label>
            </View>
            <View style={fanStyles.columns}>
              {columns.map(([text, label]) => (
                <Text
                  key={text}
                  accessibilityLabel={label}
                  style={[fanStyles.number, { color: C.muted }]}
                >
                  {text}
                </Text>
              ))}
            </View>
          </View>
          {rows.map((team, index) => (
            <View
              key={team.id}
              accessible
              accessibilityLabel={`${index + 1}, ${team.name}, played ${team.played}, goals for ${team.gf}, goals against ${team.ga}, goal difference ${team.gd}, ${team.points} points`}
              style={[
                fanStyles.tableRow,
                index === 0 && { borderColor: C.lime },
              ]}
            >
              <Text style={fanStyles.rank}>{index + 1}</Text>
              <Crest team={team} size={22} />
              <Text style={fanStyles.team}>{team.name}</Text>
              <View style={fanStyles.columns}>
                {[
                  team.played,
                  team.gf,
                  team.ga,
                  team.gd > 0 ? `+${team.gd}` : team.gd,
                  team.points,
                ].map((value, i) => (
                  <Text
                    key={i}
                    style={[fanStyles.number, i === 4 && { color: C.lime }]}
                  >
                    {value}
                  </Text>
                ))}
              </View>
            </View>
          ))}
          <Body muted>
            GF goals for · GA goals against · GD goal difference
          </Body>
        </>
      )}
    </View>
  );
}

function FanScorers({ data }: { data: Snapshot }) {
  const [metric, setMetric] = useState<"goals" | "assists">("goals");
  const leaders = scoringLeaders(data, metric);
  const max = leaders[0]?.[metric] ?? 1;
  return (
    <View style={fanStyles.group}>
      <Title>{metric === "goals" ? "Top scorers" : "Top assists"}</Title>
      <View style={styles.wrap}>
        <Chip selected={metric === "goals"} onPress={() => setMetric("goals")}>
          Goals
        </Chip>
        <Chip
          selected={metric === "assists"}
          onPress={() => setMetric("assists")}
        >
          Assists
        </Chip>
      </View>
      {leaders.length === 0 && (
        <Body muted>No {metric} recorded in finished matches yet.</Body>
      )}
      {leaders.map((player, index) => (
        <Card key={player.id}>
          <View style={styles.row}>
            <Label color={C.lime}>{index + 1}</Label>
            <View style={{ flex: 1, gap: 2 }}>
              <Body>{player.name}</Body>
              <Body muted>{teamFor(data, player.team_id)?.name}</Body>
            </View>
            <Text style={fanStyles.total}>{player[metric]}</Text>
            <Label>{metric}</Label>
          </View>
          <View style={fanStyles.track}>
            <View
              style={[
                fanStyles.bar,
                { width: `${(player[metric] / max) * 100}%` },
              ]}
            />
          </View>
        </Card>
      ))}
    </View>
  );
}

const fanStyles = StyleSheet.create({
  frame: { width: "100%", maxWidth: 880, alignSelf: "center", gap: 20 },
  masthead: {
    position: "relative",
    overflow: "hidden",
    borderRadius: 26,
    borderWidth: 1,
    borderColor: "#365D44",
    backgroundColor: "#182E23",
    padding: 18,
    gap: 10,
  },
  pitchLines: {
    position: "absolute",
    width: 220,
    height: 142,
    right: -44,
    bottom: -52,
    opacity: 0.33,
    borderWidth: 1,
    borderColor: "#7BA38C",
    transform: [{ rotate: "-23deg" }],
    alignItems: "center",
    justifyContent: "center",
  },
  pitchCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderColor: "#7BA38C",
    borderWidth: 1,
  },
  heroTitle: {
    fontFamily: F.display,
    fontSize: 38,
    lineHeight: 42,
    color: C.text,
  },
  group: { gap: 10 },
  tabs: {
    flexDirection: "row",
    backgroundColor: C.surface,
    borderRadius: 20,
    padding: 4,
    gap: 4,
  },
  tab: { paddingHorizontal: 4 },
  tableRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    minHeight: 58,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 15,
    backgroundColor: C.surface,
  },
  rank: { width: 17, color: C.muted, fontFamily: F.bold, fontSize: 11 },
  team: { flex: 1, color: C.text, fontFamily: F.bold, fontSize: 13 },
  columns: { flexDirection: "row", width: 126, gap: 3 },
  number: {
    flex: 1,
    color: C.text,
    fontFamily: F.bold,
    fontSize: 11,
    textAlign: "right",
    fontVariant: ["tabular-nums"],
  },
  total: {
    color: C.lime,
    fontFamily: F.display,
    fontSize: 24,
    fontVariant: ["tabular-nums"],
  },
  track: {
    height: 5,
    borderRadius: 3,
    backgroundColor: C.border,
    overflow: "hidden",
  },
  bar: { height: 5, backgroundColor: C.lime, borderRadius: 3 },
});
