import { LastChanges } from "../../src/components/audit";
import { useEffect, useState, useCallback, useRef, useMemo } from "react";
import { View, Text, Pressable } from "react-native";
import { router, useLocalSearchParams, useFocusEffect } from "expo-router";
import SlidersHorizontal from "lucide-react-native/icons/sliders-horizontal";
import Camera from "lucide-react-native/icons/camera";
import { goalTorch, haptic, keepScreenAwake } from "../../src/lib/browser";

import {
  Page,
  Back,
  Label,
  Title,
  Body,
  Button,
  Card,
  Chip,
  Sheet,
  Input,
  IconButton,
  styles,
  useNow,
} from "../../src/components/ui";
import { Scoreboard, EventRow } from "../../src/components/match";
import { MatchGallery } from "../../src/components/media";
import { VoiceGoal } from "../../src/components/voice-goal";
import { FullTimeResult } from "../../src/components/full-time-result";
import { TournamentShare } from "../../src/components/tournament-share";
import { matchShare } from "../../src/lib/tournament-share";
import { useMatchTournament } from "../../src/lib/match-tournament";
import {
  GoalEditor,
  OtherEventEditor,
} from "../../src/components/event-editor";
import {
  useData,
  useApp,
  dataNow,
  dispatch,
  newId,
  canEdit,
} from "../../src/state/store";
import { clock, clockAction, teamFor, score } from "../../src/domain/football";
import { attempt, confirm } from "../../src/lib/actions";
import { C, F } from "../../src/lib/theme";
export default function LiveScorer() {
  const { id } = useLocalSearchParams<{ id: string }>(),
    d = useData(),
    m = d.matches.find((x) => x.id === id);
  const shared = useMatchTournament(id, Boolean(m));
  useApp((s) => s.role);
  useApp((s) => s.demoScorer);
  const now = useNow(),
    [goal, setGoal] = useState<string | null>(null),
    [other, setOther] = useState<"yellow" | "red" | "sub" | null>(null),
    [countUp, setCountUp] = useState(false),
    [override, setOverride] = useState(false),
    [home, setHome] = useState(""),
    [away, setAway] = useState(""),
    [toast, setToast] = useState<string | null>(null);
  const [alertSettings, setAlertSettings] = useState(false);
  const [photosOpen, setPhotosOpen] = useState(false);
  const [fullTime, setFullTime] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [vibration, setVibration] = useState(true);
  const [flashlight, setFlashlight] = useState(false);
  const [checkingTorch, setCheckingTorch] = useState(false);
  const [torchMessage, setTorchMessage] = useState("");
  const [celebration, setCelebration] = useState("");
  const camera = useRef<AbortController | null>(null);
  const edit = canEdit();
  const share = useMemo(() => m && matchShare(d, m), [d, m]);
  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      camera.current = controller;
      const release = keepScreenAwake();
      return () => {
        controller.abort();
        release();
      };
    }, []),
  );
  useEffect(() => {
    if (!celebration) return;
    const timeout = setTimeout(() => setCelebration(""), 1200);
    return () => clearTimeout(timeout);
  }, [celebration, toast]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 8000);
    return () => clearTimeout(t);
  }, [toast]);
  if (!m)
    return (
      <Page>
        <Back />
        <Title>{shared.loading ? "Opening match…" : "Match not found"}</Title>
        {!shared.loading && (
          <Body muted>
            {shared.error ?? "Reconnect or choose a match from the match list."}
          </Body>
        )}
      </Page>
    );
  const t = clock(m, now),
    events = d.events
      .filter((e) => e.match_id === id && !e.deleted_at)
      .sort((a, b) => b.created_at.localeCompare(a.created_at)),
    s = score(m, d.events);
  const changeClock = (a: Parameters<typeof clockAction>[1]) =>
    attempt(() =>
      dispatch("match.patch", { id: m.id, ...clockAction(m, a, now) }),
    );
  const addGoal = async (
    team: string,
    voice?: { player: string; minute: number },
  ) => {
    if (s.manual)
      throw Error("Clear the manual score override before logging goals.");
    const eventId = newId();
    await dispatch("event.add", {
      id: eventId,
      match_id: m.id,
      team_id: team,
      type: "goal",
      minute: voice?.minute ?? t.minute,
      period: m.half,
      ...(voice?.player ? { player_id: voice.player } : {}),
    });
    if (!voice) setGoal(eventId);
    setToast(eventId);
    if (m.status === "live") {
      setCelebration(teamFor(d, team)?.name ?? "Goal");
      if (vibration) haptic("goal");
      if (flashlight) void goalTorch(true, camera.current?.signal);
    }
  };
  const undo = (eventId: string) =>
    attempt(async () => {
      await dispatch("event.delete", { id: eventId, match_id: m.id });
      setToast(null);
      setCelebration("");
      if (vibration) haptic("undo");
    });
  return (
    <Page>
      <View style={styles.row}>
        <Back />
        <Label color={edit ? C.lime : C.muted}>
          {edit ? "SCORER" : "LIVE VIEW"}
        </Label>
        {m.status === "live" && (
          <IconButton
            icon={Camera}
            label="Open live match photos"
            onPress={() => setPhotosOpen(true)}
          />
        )}
        {edit && m.status === "live" && (
          <IconButton
            icon={SlidersHorizontal}
            label="Goal alerts"
            onPress={() => setAlertSettings(true)}
          />
        )}
      </View>
      <Label>{d.tournament.name}</Label>
      <Scoreboard
        data={d}
        match={m}
        large
        celebration={celebration}
        countUp={countUp}
      />
      {d.tournament.is_sunday_match && m.status !== "finished" && (
        <View style={styles.wrap}>
          <Chip selected={!countUp} onPress={() => setCountUp(false)}>
            Countdown
          </Chip>
          <Chip selected={countUp} onPress={() => setCountUp(true)}>
            Stopwatch
          </Chip>
        </View>
      )}
      {m.status === "live" && (
        <Sheet
          title="Live match photos"
          visible={photosOpen}
          onClose={() => setPhotosOpen(false)}
        >
          <MatchGallery tournament={m.tournament_id} match={m.id} live />
        </Sheet>
      )}
      <Sheet
        title="Goal alerts"
        visible={alertSettings}
        onClose={() => setAlertSettings(false)}
      >
        <Body muted>
          Pitchside highlights every live goal. Vibration and the rear
          flashlight depend on your device and browser.
        </Body>
        <Chip selected={vibration} onPress={() => setVibration(!vibration)}>
          {vibration ? "Goal vibration on" : "Goal vibration off"}
        </Chip>
        <Button
          secondary
          disabled={checkingTorch}
          onPress={() => {
            if (flashlight) {
              setFlashlight(false);
              setTorchMessage("");
              return;
            }
            setCheckingTorch(true);
            setTorchMessage("");
            void goalTorch(false, camera.current?.signal).then((supported) => {
              setFlashlight(supported);
              setTorchMessage(
                supported
                  ? "Flashlight enabled for this scoring screen."
                  : "The rear flashlight is unavailable in this browser or camera access was declined.",
              );
              setCheckingTorch(false);
            });
          }}
        >
          {checkingTorch
            ? "Checking flashlight…"
            : flashlight
              ? "Turn off goal flashlight"
              : "Enable goal flashlight"}
        </Button>
        <Body muted>
          Enabling the flashlight briefly uses the rear camera to check support.
          Pitchside takes no pictures.
        </Body>
        {torchMessage !== "" && <Body>{torchMessage}</Body>}
      </Sheet>
      {m.status === "finished" && (
        <Button onPress={() => router.push(`/report/${m.id}`)}>
          Match report & share
        </Button>
      )}
      {m.status !== "finished" && share && (
        <TournamentShare
          label={m.status === "live" ? "Share live score" : "Share fixture"}
          card={share}
        />
      )}
      {edit && (
        <>
          {m.status === "scheduled" ? (
            <>
              <Button onPress={() => changeClock("start")}>
                Kick off · start clock
              </Button>
              <Button secondary onPress={() => router.push(`/lineup/${m.id}`)}>
                Set lineups or skip
              </Button>
              <Button secondary onPress={() => setFullTime(true)}>
                Record result
              </Button>
            </>
          ) : m.status === "live" ? (
            <>
              {m.timer_state === "halftime" ? (
                <Button onPress={() => changeClock("second")}>
                  Start second half
                </Button>
              ) : (
                <View style={styles.row}>
                  <Button
                    secondary
                    style={{ flex: 1, borderColor: C.amber }}
                    onPress={() =>
                      changeClock(
                        m.timer_state === "running" ? "pause" : "resume",
                      )
                    }
                  >
                    {m.timer_state === "running"
                      ? "Pause clock"
                      : "Resume clock"}
                  </Button>
                  <Button secondary onPress={() => changeClock("add")}>
                    +1 min
                  </Button>
                </View>
              )}
              {t.timeUp && m.timer_state !== "halftime" && (
                <Card accent>
                  <Body>
                    {t.addedTimeRemaining > 0
                      ? "Added time is being played."
                      : "Clock and added time finished."}
                  </Body>
                  <Body muted>
                    Keep logging until the referee blows the whistle.
                  </Body>
                </Card>
              )}
              {m.format === "two_halves" &&
                m.half === 1 &&
                m.timer_state !== "halftime" && (
                  <Button secondary onPress={() => changeClock("half")}>
                    End first half
                  </Button>
                )}
            </>
          ) : null}
          {m.status !== "scheduled" && (
            <>
              <View style={{ flexDirection: "row", gap: 10 }}>
                {[m.home_team_id, m.away_team_id].map((team, i) => (
                  <Pressable
                    key={team}
                    accessibilityRole="button"
                    accessibilityLabel={"Goal for " + teamFor(d, team)?.name}
                    onPress={() => attempt(() => addGoal(team))}
                    style={({ pressed }) => ({
                      flex: 1,
                      minHeight: 82,
                      borderRadius: 22,
                      borderWidth: 1,
                      borderColor: C.lime,
                      backgroundColor: i ? C.bg : C.lime,
                      alignItems: "center",
                      justifyContent: "center",
                      padding: 10,
                      opacity: pressed ? 0.7 : 1,
                      gap: 4,
                    })}
                  >
                    <Text
                      style={{
                        fontFamily: F.bold,
                        fontSize: 19,
                        color: i ? C.lime : C.bg,
                      }}
                    >
                      + Goal
                    </Text>
                    <Text
                      numberOfLines={2}
                      style={{
                        fontFamily: F.body,
                        fontSize: 11,
                        color: i ? C.lime : C.bg,
                        textAlign: "center",
                      }}
                    >
                      {teamFor(d, team)?.name}
                    </Text>
                  </Pressable>
                ))}
              </View>
              {m.status === "live" && !s.manual && (
                <Button secondary onPress={() => setVoiceOpen(true)}>
                  Voice scoring
                </Button>
              )}
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Button
                  secondary
                  style={{ flex: 1, paddingHorizontal: 5 }}
                  disabled={!events.some((e) => e.type === "goal")}
                  onPress={() =>
                    setGoal(events.find((e) => e.type === "goal")!.id)
                  }
                >
                  Add assist
                </Button>
                <Button
                  secondary
                  style={{ flex: 1 }}
                  onPress={() => setOther("yellow")}
                >
                  Card
                </Button>
                <Button
                  secondary
                  style={{ flex: 1 }}
                  onPress={() => setOther("sub")}
                >
                  Sub
                </Button>
              </View>
            </>
          )}
          {toast && events.some((e) => e.id === toast) && (
            <Card accent>
              <View style={styles.row}>
                <Body>Goal saved on phone</Body>
                <Button secondary onPress={() => undo(toast)}>
                  Undo
                </Button>
              </View>
            </Card>
          )}
          <View style={styles.row}>
            <Button
              secondary
              disabled={!events.length}
              onPress={() =>
                events[0] &&
                confirm(
                  "Undo last event?",
                  "The event will be removed from the score and statistics.",
                  async () => undo(events[0].id),
                )
              }
            >
              Undo last event
            </Button>
            <Button
              secondary
              onPress={() => {
                setHome(String(s.home));
                setAway(String(s.away));
                setOverride(true);
              }}
            >
              Edit score
            </Button>
          </View>
        </>
      )}
      <View>
        <Label>Timeline · {events.length} events</Label>
        {events.map((e) => (
          <EventRow
            key={e.id}
            data={d}
            event={e}
            onPress={
              edit
                ? () =>
                    e.type === "goal"
                      ? setGoal(e.id)
                      : confirm(
                          "Remove " + e.type + "?",
                          "Undo the latest substitution first when correcting substitutions.",
                          async () => {
                            await dispatch("event.delete", {
                              id: e.id,
                              match_id: m.id,
                            });
                          },
                        )
                : undefined
            }
          />
        ))}
        {!events.length && <Body muted>No events yet.</Body>}
      </View>
      {(m.status !== "scheduled" || !edit) && (
        <Button secondary onPress={() => router.push(`/lineup/${m.id}`)}>
          {edit && m.status === "live"
            ? "Lineups · drag to sub"
            : "View match lineups"}
        </Button>
      )}
      {edit && m.status === "live" && !s.manual && voiceOpen && (
        <VoiceGoal
          data={d}
          match={m}
          minute={t.minute}
          close={() => setVoiceOpen(false)}
          onGoal={(team, player, minute) => addGoal(team, { player, minute })}
        />
      )}
      {edit && m.status === "live" && (
        <Button onPress={() => setFullTime(true)}>
          Referee whistle · end match
        </Button>
      )}
      {edit && fullTime && m.status !== "finished" && (
        <FullTimeResult
          data={d}
          match={m}
          onClose={() => setFullTime(false)}
          onFinish={() => {
            setFullTime(false);
            router.replace(`/report/${m.id}`);
          }}
        />
      )}
      {edit && d.audit.some((a) => a.match_id === id) && (
        <Card>
          <Label>Recent corrections · server audit</Label>
          {d.audit
            .filter((a) => a.match_id === id)
            .slice(0, 5)
            .map((a) => (
              <Body key={a.id} muted>
                {a.action} · {new Date(a.created_at).toLocaleTimeString()}
              </Body>
            ))}
        </Card>
      )}
      {edit && (
        <>
          <GoalEditor id={goal} match={m} onClose={() => setGoal(null)} />
          {other && (
            <OtherEventEditor
              key={other}
              match={m}
              type={other}
              minute={t.minute}
              onClose={() => setOther(null)}
            />
          )}
          <Sheet
            title="Correct the score"
            visible={override}
            onClose={() => setOverride(false)}
          >
            <Body muted>
              A manual score is labelled and excluded from player goal and
              assist totals. Clear it to use the event timeline again.
            </Body>
            <LastChanges data={d} matchId={m.id} />
            <Input
              label="Home score"
              value={home}
              onChangeText={setHome}
              keyboardType="numeric"
            />
            <Input
              label="Away score"
              value={away}
              onChangeText={setAway}
              keyboardType="numeric"
            />
            <Button
              onPress={() =>
                attempt(async () => {
                  if (!/^\d{1,2}$/.test(home) || !/^\d{1,2}$/.test(away))
                    throw Error("Use scores from 0 to 99");
                  await dispatch("match.patch", {
                    id: m.id,
                    score_override_home: +home,
                    score_override_away: +away,
                  });
                  setOverride(false);
                })
              }
            >
              Set manual score
            </Button>
            <Button
              secondary
              onPress={() =>
                attempt(async () => {
                  await dispatch("match.patch", {
                    id: m.id,
                    score_override_home: null,
                    score_override_away: null,
                  });
                  setOverride(false);
                })
              }
            >
              Clear override · use event totals
            </Button>
          </Sheet>
        </>
      )}
    </Page>
  );
}
