import { useRef, useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import Shuffle from "lucide-react-native/icons/shuffle";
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
  ExhibitionPlayers,
  type AssignedPlayer,
} from "../src/components/exhibition-players";
import { TournamentPicker } from "../src/components/tournament-picker";
import {
  drawSundayTeams,
  exhibitionStarters,
  playerNames,
} from "../src/domain/sunday";
import { createSundayMatch, newId, useApp } from "../src/state/store";

export default function SundayMatch() {
  const user = useApp((s) => s.userId);
  return <SundaySetupForm key={user ?? "signed-out"} />;
}
function SundaySetupForm() {
  const ready = useApp((s) => s.ready);
  const mode = useApp((s) => s.mode);
  const online = useApp((s) => s.online);
  const canHost = useApp((s) =>
    s.mode === "demo" ? s.demoScorer : Boolean(s.userId),
  );
  const [name, setName] = useState("Sunday match");
  const [pitch, setPitch] = useState("Pitch 1");
  const [homeName, setHomeName] = useState("Team A");
  const [awayName, setAwayName] = useState("Team B");
  const [assigned, setAssigned] = useState<AssignedPlayer[]>([]);
  const [sideSize, setSideSize] = useState("6");
  const [home, setHome] = useState("");
  const [away, setAway] = useState("");
  const [pool, setPool] = useState("");
  const [draw, setDraw] = useState(true);
  const [halves, setHalves] = useState(false);
  const [minutes, setMinutes] = useState("60");
  const [breakTime, setBreakTime] = useState("5");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const request = useRef<{ id: string; matchId: string } | null>(null);
  const submitting = useRef(false);
  const homePlayers = playerNames(home);
  const awayPlayers = playerNames(away);
  const homeRegistered = assigned.filter((player) => player.side === "home");
  const awayRegistered = assigned.filter((player) => player.side === "away");
  const size = Number(sideSize);
  const validSize = /^\d+$/.test(sideSize) && size >= 2 && size <= 20;
  function defaultSlots(registered: AssignedPlayer[], manual: string[]) {
    const { keeper, outfield } = exhibitionStarters(registered, size);
    return (
      size -
      Number(Boolean(keeper)) -
      Math.min(size - 1, outfield.length + manual.length)
    );
  }

  function shuffle() {
    const names = playerNames(pool);
    if (
      names.length < 2 ||
      names.length > 100 ||
      names.some((n) => n.length > 80)
    ) {
      setMessage(
        "Enter 2 to 100 player names, one per line, up to 80 characters each.",
      );
      return;
    }
    const [left, right] = drawSundayTeams(names);
    setHome(left.join("\n"));
    setAway(right.join("\n"));
    setMessage("");
  }

  async function save() {
    if (submitting.current) return;
    const duration = Number(minutes);
    const halftime = halves ? Number(breakTime) : 0;
    if (
      !name.trim() ||
      !pitch.trim() ||
      !homeName.trim() ||
      !awayName.trim() ||
      homeName.trim().toLowerCase() === awayName.trim().toLowerCase()
    ) {
      setMessage("Enter a match name, pitch and two different team names.");
      return;
    }
    if (
      homePlayers.length + homeRegistered.length > 50 ||
      awayPlayers.length + awayRegistered.length > 50 ||
      [...homePlayers, ...awayPlayers].some((name) => name.length > 80)
    ) {
      setMessage(
        "Enter up to 50 players per team, with names up to 80 characters each.",
      );
      return;
    }
    if (!validSize) {
      setMessage("Enter 2 to 20 starters per side, including the goalkeeper.");
      return;
    }
    if (
      !/^\d+$/.test(minutes) ||
      duration < 1 ||
      duration > 120 ||
      (halves && (!/^\d+$/.test(breakTime) || halftime > 30))
    ) {
      setMessage(
        "Use 1 to 120 minutes for the match period and 0 to 30 for halftime.",
      );
      return;
    }
    submitting.current = true;
    setBusy(true);
    setMessage("");
    const { id, matchId } = (request.current ??= {
      id: newId(),
      matchId: newId(),
    });
    try {
      await createSundayMatch(id, matchId, {
        name: name.trim(),
        pitch: pitch.trim(),
        home_name: homeName.trim(),
        away_name: awayName.trim(),
        home_players: homePlayers,
        away_players: awayPlayers,
        home_registered: homeRegistered
          .filter((player) => player.source === "tournament")
          .map((player) => player.id),
        away_registered: awayRegistered
          .filter((player) => player.source === "tournament")
          .map((player) => player.id),
        home_sunday_players: homeRegistered
          .filter((player) => player.source === "sunday")
          .map((player) => player.id),
        away_sunday_players: awayRegistered
          .filter((player) => player.source === "sunday")
          .map((player) => player.id),
        side_size: size,
        format: halves ? "two_halves" : "single",
        duration_minutes: duration,
        halftime_minutes: halftime,
      });
      router.replace(`/match/${matchId}`);
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "The match could not be saved.",
      );
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <Page>
      <Back />
      <Title>Exhibition match</Title>
      {mode === "cloud" && (
        <Button secondary onPress={() => router.push("/sunday-league")}>
          Sunday League players and dues
        </Button>
      )}
      <TournamentPicker exhibition onFollow={() => router.replace("/")} />
      {!ready ? (
        <Body muted>Loading Pitchside…</Body>
      ) : !canHost ? (
        <Button onPress={() => router.push("/settings")}>
          {mode === "demo" ? "Enable scorer controls" : "Sign in to host"}
        </Button>
      ) : (
        <>
          <Card>
            <Input
              label="Match name"
              value={name}
              onChangeText={setName}
              maxLength={100}
            />
            <Input
              label="Pitch or venue"
              value={pitch}
              onChangeText={setPitch}
              maxLength={80}
            />
          </Card>
          <Card>
            <Label>Teams and lineup size</Label>
            <Input
              label="Home team name"
              value={homeName}
              onChangeText={setHomeName}
              maxLength={80}
            />
            <Input
              label="Away team name"
              value={awayName}
              onChangeText={setAwayName}
              maxLength={80}
            />
            <Input
              label="Starters per side including goalkeeper"
              value={sideSize}
              onChangeText={setSideSize}
              keyboardType="numeric"
              maxLength={2}
            />
            <Body muted>
              Open spots start with unnamed players. A registered goalkeeper
              takes the keeper slot.
            </Body>
          </Card>
          <ExhibitionPlayers
            names={{
              home: homeName.trim() || "Home",
              away: awayName.trim() || "Away",
            }}
            selected={assigned}
            onChange={setAssigned}
          />
          <Card>
            <Label>Enter player names</Label>
            <View style={styles.wrap}>
              <Chip selected={draw} onPress={() => setDraw(true)}>
                Random draw
              </Chip>
              <Chip selected={!draw} onPress={() => setDraw(false)}>
                Pick sides
              </Chip>
            </View>
            {draw && (
              <>
                <Input
                  label="Player pool (one name per line)"
                  value={pool}
                  onChangeText={setPool}
                  multiline
                  maxLength={8100}
                />
                <Button secondary label="Draw teams" onPress={shuffle}>
                  <Shuffle size={17} /> Draw teams
                </Button>
              </>
            )}
            <Input
              label="Home players (one name per line)"
              value={home}
              onChangeText={setHome}
              multiline
              maxLength={4050}
            />
            <Input
              label="Away players (one name per line)"
              value={away}
              onChangeText={setAway}
              multiline
              maxLength={4050}
            />
            <Body muted>
              {homePlayers.length + homeRegistered.length} home ·{" "}
              {awayPlayers.length + awayRegistered.length} away
            </Body>
            {validSize && (
              <Body muted>
                {defaultSlots(homeRegistered, homePlayers)} default home slots ·{" "}
                {defaultSlots(awayRegistered, awayPlayers)} default away slots
              </Body>
            )}
          </Card>
          <Card>
            <Label>Match clock</Label>
            <View style={styles.wrap}>
              <Chip selected={!halves} onPress={() => setHalves(false)}>
                Continuous
              </Chip>
              <Chip selected={halves} onPress={() => setHalves(true)}>
                Two halves
              </Chip>
            </View>
            <Input
              label={halves ? "Minutes per half" : "Match length (minutes)"}
              value={minutes}
              onChangeText={setMinutes}
              keyboardType="numeric"
              maxLength={3}
            />
            {halves && (
              <Input
                label="Halftime (minutes)"
                value={breakTime}
                onChangeText={setBreakTime}
                keyboardType="numeric"
                maxLength={2}
              />
            )}
          </Card>
          {mode === "cloud" && (
            <Body muted>
              {online
                ? "This standalone match and its player lists will be visible in Pitchside."
                : "Reconnect to create this match."}
            </Body>
          )}
          {message !== "" && (
            <View accessibilityLiveRegion="polite">
              <Body>{message}</Body>
            </View>
          )}
          <Button
            disabled={busy || (mode === "cloud" && !online)}
            onPress={() => void save()}
          >
            {busy ? "Creating match…" : "Create exhibition match"}
          </Button>
        </>
      )}
    </Page>
  );
}
