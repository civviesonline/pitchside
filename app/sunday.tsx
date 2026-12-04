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
import { drawSundayTeams, playerNames } from "../src/domain/sunday";
import { createSundayMatch, newId, useApp } from "../src/state/store";

export default function SundayMatch() {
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
      [homePlayers, awayPlayers].some(
        (side) =>
          side.length < 1 ||
          side.length > 50 ||
          side.some((n) => n.length > 80),
      )
    ) {
      setMessage(
        "Enter one to 50 names for each team, up to 80 characters each.",
      );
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
      <Title>Sunday match</Title>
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
            <Label>Players and teams</Label>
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
              label="Home team name"
              value={homeName}
              onChangeText={setHomeName}
              maxLength={80}
            />
            <Input
              label="Home players (one name per line)"
              value={home}
              onChangeText={setHome}
              multiline
              maxLength={4050}
            />
            <Input
              label="Away team name"
              value={awayName}
              onChangeText={setAwayName}
              maxLength={80}
            />
            <Input
              label="Away players (one name per line)"
              value={away}
              onChangeText={setAway}
              multiline
              maxLength={4050}
            />
            <Body muted>
              {homePlayers.length} home · {awayPlayers.length} away
            </Body>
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
            {busy ? "Creating match…" : "Create Sunday match"}
          </Button>
        </>
      )}
    </Page>
  );
}
