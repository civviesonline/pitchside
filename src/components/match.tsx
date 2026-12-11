import { View, Text, Pressable, StyleSheet } from "react-native";
import { router } from "expo-router";
import CircleDot from "lucide-react-native/icons/circle-dot";
import ArrowLeftRight from "lucide-react-native/icons/arrow-left-right";
import RectangleVertical from "lucide-react-native/icons/rectangle-vertical";
import { Body, Card, Crest, Label, RollNumber, styles, useNow } from "./ui";
import {
  clock,
  eventTimeLabel,
  playerName,
  score,
  teamFor,
} from "../domain/football";
import type { Match, MatchEvent, Snapshot } from "../domain/types";
import { C, F } from "../lib/theme";
export function Scoreboard({
  data,
  match,
  large = false,
  celebration = "",
  countUp = false,
  clockSource,
}: {
  data: Snapshot;
  match: Match;
  large?: boolean;
  celebration?: string;
  countUp?: boolean;
  clockSource?: { offset: number; frozenAt?: number };
}) {
  const now = useNow(
      clockSource?.offset,
      match.status === "live" && clockSource?.frozenAt === undefined,
    ),
    s = score(match, data.events),
    t = clock(match, clockSource?.frozenAt ?? now);
  const halfTime = match.timer_state === "halftime";
  const addedCountdown =
    match.status === "live" &&
    !halfTime &&
    t.timeUp &&
    t.addedTimeRemaining > 0;
  const remaining = addedCountdown ? t.addedTimeRemaining : t.remaining;
  const duration =
    (addedCountdown
      ? match.added_time_minutes
      : halfTime
        ? match.halftime_minutes
        : match.duration_minutes) * 60000;
  const progress =
    duration > 0 ? Math.round(Math.min(1, remaining / duration) * 100) : 0;
  const showElapsed = countUp && !halfTime && match.status !== "finished";
  const elapsed =
    t.elapsed +
    (match.format === "two_halves" && match.half === 2
      ? match.duration_minutes * 60000
      : 0);
  const seconds = showElapsed
    ? Math.floor(elapsed / 1000)
    : Math.ceil(remaining / 1000);
  const display = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  return (
    <Card accent={Boolean(celebration)}>
      <View style={styles.row}>
        <Label color={match.status === "live" ? C.lime : C.muted}>
          {match.status === "live"
            ? "● LIVE"
            : match.status === "finished"
              ? "FULL TIME"
              : "SCHEDULED"}
        </Label>
        <Label>{match.pitch}</Label>
      </View>
      {celebration !== "" && (
        <View accessibilityLiveRegion="polite">
          <Label color={C.lime}>Goal · {celebration}</Label>
        </View>
      )}
      <View style={styles.row}>
        {[match.home_team_id, "score", match.away_team_id].map((id, i) =>
          i === 1 ? (
            <View
              key={id}
              style={{ flexDirection: "row", alignItems: "center" }}
            >
              <RollNumber value={s.home} />
              <Text
                style={{ fontFamily: F.display, fontSize: 40, color: C.muted }}
              >
                :
              </Text>
              <RollNumber value={s.away} />
            </View>
          ) : (
            <View key={id} style={{ flex: 1, gap: 8, alignItems: "center" }}>
              <Crest team={teamFor(data, id)} size={48} />
              <Text
                numberOfLines={2}
                style={{
                  fontFamily: F.bold,
                  fontSize: 11,
                  color: C.text,
                  textAlign: "center",
                }}
              >
                {teamFor(data, id)?.name}
              </Text>
            </View>
          ),
        )}
      </View>
      {s.manual && <Label color={C.amber}>MANUAL SCORE OVERRIDE</Label>}
      {large && (
        <>
          <View style={styles.divider} />
          <View style={[styles.row, { alignItems: "baseline" }]}>
            <Text
              accessibilityLabel={`${showElapsed ? "Elapsed time" : "Time remaining"} ${display}`}
              style={{
                fontFamily: F.display,
                fontSize: 42,
                color:
                  remaining <= 60000 && match.status === "live"
                    ? C.amber
                    : C.text,
              }}
            >
              {display}
            </Text>
            {t.overtime > 0 &&
              !showElapsed &&
              !addedCountdown &&
              !halfTime &&
              match.status !== "finished" && (
                <Text
                  style={{ fontFamily: F.display, color: C.lime, fontSize: 26 }}
                >
                  +{t.added}
                </Text>
              )}
            <Text
              style={[styles.body, { fontSize: 11, color: C.muted, flex: 1 }]}
            >
              {match.status === "finished"
                ? "Full time"
                : match.timer_state === "halftime"
                  ? "Half-time"
                  : match.timer_state === "paused"
                    ? "Clock paused"
                    : showElapsed
                      ? "Elapsed time"
                      : addedCountdown
                        ? "Added time remaining"
                        : match.format === "single"
                          ? "Time remaining"
                          : `Time left · ${match.half === 1 ? "1st" : "2nd"} half`}
              {match.added_time_minutes && !addedCountdown && !halfTime
                ? ` · +${match.added_time_minutes} min`
                : ""}
            </Text>
          </View>
          {match.status === "live" && (
            <View
              accessibilityRole="progressbar"
              accessibilityLabel="Time remaining"
              accessibilityValue={{ now: progress, min: 0, max: 100 }}
              style={{
                height: 5,
                borderRadius: 3,
                backgroundColor: C.raised,
                overflow: "hidden",
              }}
            >
              <View
                style={{
                  width: `${progress}%`,
                  height: 5,
                  backgroundColor: remaining <= 60000 ? C.amber : C.lime,
                }}
              />
            </View>
          )}
        </>
      )}
      {!large && match.status === "live" && (
        <Label>
          {halfTime
            ? "Half-time"
            : addedCountdown
              ? "Added time"
              : match.format === "single"
                ? "Live clock"
                : `${match.half === 1 ? "1st" : "2nd"} half`}{" "}
          · {display} left
        </Label>
      )}
    </Card>
  );
}
export function EventRow({
  data,
  event,
  onPress,
}: {
  data: Snapshot;
  event: MatchEvent;
  onPress?: () => void;
}) {
  const Icon =
    event.type === "goal"
      ? CircleDot
      : event.type === "sub"
        ? ArrowLeftRight
        : RectangleVertical;
  return (
    <Pressable
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={
        onPress
          ? "Edit " + event.type + " at " + event.minute + " minutes"
          : undefined
      }
      onPress={onPress}
      disabled={!onPress}
      style={{
        flexDirection: "row",
        gap: 12,
        paddingVertical: 12,
        minHeight: 54,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: C.border,
      }}
    >
      <Icon
        size={20}
        color={
          event.type === "goal"
            ? C.lime
            : event.type === "red"
              ? C.red
              : C.amber
        }
        strokeWidth={1.8}
      />
      <View style={{ flex: 1, gap: 2 }}>
        <Body>
          {event.type === "goal"
            ? "Goal"
            : event.type === "sub"
              ? "Substitution"
              : event.type === "yellow"
                ? "Yellow card"
                : "Red card"}{" "}
          · {playerName(data, event.player_id)}
          {event.is_own_goal ? " (OG)" : event.is_penalty ? " (PEN)" : ""}
        </Body>
        <Text style={[styles.body, { color: C.muted, fontSize: 11 }]}>
          {event.type === "sub"
            ? `On: ${playerName(data, event.player_on_id)}`
            : event.assist_player_id
              ? `Assist: ${playerName(data, event.assist_player_id)} · ${teamFor(data, event.team_id)?.name}`
              : teamFor(data, event.team_id)?.name}
        </Text>
      </View>
      <Body muted>{eventTimeLabel(event)}</Body>
    </Pressable>
  );
}
export function Fixture({
  data,
  match,
  onOpen,
}: {
  data: Snapshot;
  match: Match;
  onOpen?: () => void;
}) {
  const s = score(match, data.events);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        "Open " +
        teamFor(data, match.home_team_id)?.name +
        " versus " +
        teamFor(data, match.away_team_id)?.name
      }
      onPress={onOpen ?? (() => router.push(`/match/${match.id}`))}
      style={{
        backgroundColor: C.surface,
        borderWidth: 1,
        borderColor: C.border,
        borderRadius: 20,
        padding: 16,
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        minHeight: 78,
      }}
    >
      <Text
        style={{
          fontFamily: F.bold,
          color: match.status === "finished" ? C.lime : C.text,
          fontSize: 16,
        }}
      >
        {match.status === "finished"
          ? `${s.home}:${s.away}`
          : new Date(match.kickoff_at).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            })}
      </Text>
      <View style={{ flex: 1, gap: 4 }}>
        <Body>
          {teamFor(data, match.home_team_id)?.name} vs{" "}
          {teamFor(data, match.away_team_id)?.name}
        </Body>
        <Label>
          {match.status === "finished"
            ? "Full time"
            : new Date(match.kickoff_at).toLocaleDateString([], {
                weekday: "short",
                day: "numeric",
                month: "short",
              })}{" "}
          · {match.pitch}
        </Label>
      </View>
    </Pressable>
  );
}
