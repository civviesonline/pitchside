import { View, Text } from "react-native";
import { router } from "expo-router";
import Settings from "lucide-react-native/icons/settings";
import Users from "lucide-react-native/icons/users";
import Plus from "lucide-react-native/icons/plus";
import {
  Page,
  Title,
  Label,
  Body,
  Button,
  IconButton,
  Card,
  styles,
} from "../../src/components/ui";
import { Scoreboard, Fixture, EventRow } from "../../src/components/match";
import { MatchdayRoundup } from "../../src/components/matchday-roundup";
import { TournamentShare } from "../../src/components/tournament-share";
import { TournamentPicker } from "../../src/components/tournament-picker";
import { fixturesShare } from "../../src/lib/tournament-share";
import { useData, useApp, canEdit } from "../../src/state/store";
export default function Matches() {
  const d = useData();
  useApp((s) => s.role);
  const base = useApp((state) => state.base);
  const demo = useApp((state) => state.mode === "demo");
  const confirmed = demo ? d : base;
  useApp((s) => s.demoScorer);
  const live = d.matches.filter((m) => m.status === "live"),
    later = d.matches
      .filter((m) => m.status === "scheduled")
      .sort((a, b) => a.kickoff_at.localeCompare(b.kickoff_at)),
    finished = d.matches.filter((m) => m.status === "finished");
  const feed = d.events
    .filter((e) => !e.deleted_at)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 8);
  return (
    <Page>
      <View style={styles.row}>
        <View style={{ flex: 1, gap: 6 }}>
          {d.tournament.id !== "" && <Label>Matchday</Label>}
          <Title>{d.tournament.id ? d.tournament.name : "Matchday"}</Title>
          {d.tournament.season !== "" && <Label>{d.tournament.season}</Label>}
        </View>
        <IconButton
          icon={Users}
          label="Teams and squads"
          onPress={() => router.push("/teams")}
        />
        <IconButton
          icon={Settings}
          label="Settings and scorer sign in"
          onPress={() => router.push("/settings")}
        />
      </View>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Button secondary onPress={() => router.push("/sunday")}>
            Exhibition match
          </Button>
        </View>
        <View style={{ flex: 1 }}>
          <Button secondary onPress={() => router.push("/tournament")}>
            Tournament
          </Button>
        </View>
      </View>
      {d.tournament.id && !d.tournament.is_sunday_match ? (
        <Button
          secondary
          onPress={() => router.push(`/follow/${d.tournament.id}`)}
        >
          Open fan hub
        </Button>
      ) : null}
      <TournamentPicker />
      {live.map((m) => (
        <View key={m.id} style={{ gap: 12 }}>
          <Scoreboard data={d} match={m} />
          <Button onPress={() => router.push(`/match/${m.id}`)}>
            {canEdit() ? "Open live scorer" : "Follow live match"}
          </Button>
        </View>
      ))}
      {!d.matches.length && (
        <Card>
          <Title>Your next match starts here.</Title>
          <Body muted>
            {canEdit()
              ? "Add teams, then create your first fixture."
              : "Scores and events will appear here when the tournament is ready."}
          </Body>
          <Button
            secondary
            onPress={() => router.push(canEdit() ? "/teams" : "/tournament")}
          >
            {canEdit() ? "Add teams" : "Browse tournaments"}
          </Button>
        </Card>
      )}
      {canEdit() &&
        !d.tournament.is_sunday_match &&
        confirmed.matches.some((match) => match.status === "finished") && (
          <MatchdayRoundup key={confirmed.tournament.id} data={confirmed} />
        )}
      {later.length > 0 && (
        <>
          <View style={[styles.row, { justifyContent: "space-between" }]}>
            <Label>Later today & upcoming</Label>
            <TournamentShare
              compact
              label="Share upcoming fixtures"
              card={fixturesShare(d, later)}
            />
          </View>
          {later.map((m) => (
            <Fixture key={m.id} data={d} match={m} />
          ))}
        </>
      )}
      {canEdit() && !d.tournament.is_sunday_match && (
        <Button secondary onPress={() => router.push("/fixture")}>
          Create fixture
        </Button>
      )}
      {feed.length > 0 && (
        <View>
          <Label>Just happened</Label>
          {feed.map((e) => (
            <EventRow
              key={e.id}
              data={d}
              event={e}
              onPress={() => router.push(`/match/${e.match_id}`)}
            />
          ))}
        </View>
      )}
      {finished.length > 0 && (
        <>
          <Label>Full time</Label>
          {finished.map((m) => (
            <Fixture key={m.id} data={d} match={m} />
          ))}
        </>
      )}
    </Page>
  );
}
