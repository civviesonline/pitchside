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
import { useData, useApp, canEdit } from "../../src/state/store";
export default function Matches() {
  const d = useData();
  useApp((s) => s.role);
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
          <Label>
            {d.tournament.name} · {d.tournament.season}
          </Label>
          <Title>Matchday</Title>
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
            onPress={() => router.push(canEdit() ? "/teams" : "/settings")}
          >
            {canEdit() ? "Add teams" : "Tournament settings"}
          </Button>
        </Card>
      )}
      {later.length > 0 && (
        <>
          <Label>Later today & upcoming</Label>
          {later.map((m) => (
            <Fixture key={m.id} data={d} match={m} />
          ))}
        </>
      )}
      {canEdit() && (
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
