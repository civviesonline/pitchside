import { LastChanges } from "./audit";
import { useState, useEffect } from "react";
import { View, Text } from "react-native";
import { Sheet, Label, Chip, Input, Button, Body, styles } from "./ui";
import { useData, dispatch, dataNow } from "../state/store";
import { eligible, eventTimeLabel, teamFor } from "../domain/football";
import { attempt, confirm } from "../lib/actions";
import type { Match, MatchEvent } from "../domain/types";
import { C } from "../lib/theme";
export function GoalEditor({
  id,
  match,
  onClose,
}: {
  id: string | null;
  match: Match;
  onClose: () => void;
}) {
  const d = useData(),
    e = d.events.find((e) => e.id === id),
    [minute, setMinute] = useState("");
  useEffect(() => setMinute(""), [id]);
  if (!e) return null;
  const patch = (p: Partial<MatchEvent>) =>
    attempt(() =>
      dispatch("event.patch", { id: e.id, match_id: match.id, ...p }),
    );
  const players = eligible(d, match, e.team_id);
  return (
    <Sheet
      visible={Boolean(id)}
      title={
        "Goal for " +
        teamFor(
          d,
          e.is_own_goal
            ? e.team_id === match.home_team_id
              ? match.away_team_id
              : match.home_team_id
            : e.team_id,
        )?.name
      }
      onClose={onClose}
    >
      <Body muted>
        Goal already counts. Tap a scorer, then an assist if needed.
      </Body>
      <Label>Who scored?</Label>
      <View style={styles.wrap}>
        {players.map((p) => (
          <Chip
            key={p.id}
            selected={e.player_id === p.id}
            onPress={() =>
              patch({
                player_id: p.id,
                assist_player_id:
                  e.assist_player_id === p.id ? null : e.assist_player_id,
              })
            }
          >
            {p.name}
          </Chip>
        ))}
        <Chip
          selected={!e.player_id}
          onPress={() => patch({ player_id: null })}
        >
          Unassigned
        </Chip>
      </View>
      {!e.is_own_goal && (
        <>
          <Label>Assist</Label>
          <View style={styles.wrap}>
            {players
              .filter((p) => p.id !== e.player_id)
              .map((p) => (
                <Chip
                  key={p.id}
                  selected={e.assist_player_id === p.id}
                  onPress={() => patch({ assist_player_id: p.id })}
                >
                  {p.name}
                </Chip>
              ))}
            <Chip
              selected={!e.assist_player_id}
              onPress={() => patch({ assist_player_id: null })}
            >
              No assist
            </Chip>
          </View>
        </>
      )}
      <View style={styles.wrap}>
        <Chip
          selected={e.is_penalty}
          onPress={() =>
            patch({
              is_penalty: !e.is_penalty,
              is_own_goal: false,
              ...(e.is_own_goal
                ? {
                    team_id:
                      e.team_id === match.home_team_id
                        ? match.away_team_id
                        : match.home_team_id,
                    player_id: null,
                    assist_player_id: null,
                  }
                : {}),
            })
          }
        >
          Penalty
        </Chip>
        <Chip
          selected={e.is_own_goal}
          onPress={() =>
            patch({
              is_own_goal: !e.is_own_goal,
              is_penalty: false,
              team_id:
                e.team_id === match.home_team_id
                  ? match.away_team_id
                  : match.home_team_id,
              player_id: null,
              assist_player_id: null,
            })
          }
        >
          Own goal
        </Chip>
      </View>
      <Label>Recorded at {eventTimeLabel(e)}</Label>
      <Input
        label="Correct minute (optional)"
        value={minute}
        onChangeText={setMinute}
        keyboardType="numeric"
        placeholder={
          e.recorded_at_full_time ? "Unknown minute" : String(e.minute)
        }
      />
      {minute !== "" && (
        <Button
          secondary
          onPress={() => {
            if (!/^\d+$/.test(minute) || +minute > 300) return;
            patch({ minute: +minute });
            setMinute("");
          }}
        >
          Update minute
        </Button>
      )}
      <View style={styles.wrap}>
        <Chip
          selected={e.team_id === match.home_team_id}
          onPress={() =>
            patch({
              team_id: match.home_team_id,
              player_id: null,
              assist_player_id: null,
            })
          }
        >
          {teamFor(d, match.home_team_id)?.short_code}
        </Chip>
        <Chip
          selected={e.team_id === match.away_team_id}
          onPress={() =>
            patch({
              team_id: match.away_team_id,
              player_id: null,
              assist_player_id: null,
            })
          }
        >
          {teamFor(d, match.away_team_id)?.short_code}
        </Chip>
      </View>
      <LastChanges data={d} matchId={match.id} />
      <Button onPress={onClose}>Done</Button>
      <Button
        secondary
        danger
        onPress={() =>
          confirm(
            "Delete goal?",
            "The score and player statistics will be recalculated.",
            async () => {
              await dispatch("event.delete", { id: e.id, match_id: match.id });
              onClose();
            },
          )
        }
      >
        Delete goal
      </Button>
    </Sheet>
  );
}
export function OtherEventEditor({
  match,
  type,
  onClose,
  minute,
}: {
  match: Match;
  type: "yellow" | "red" | "sub" | null;
  onClose: () => void;
  minute: number;
}) {
  const d = useData(),
    [side, setSide] = useState(match.home_team_id),
    [off, setOff] = useState<string | null>(null),
    [on, setOn] = useState<string | null>(null),
    [card, setCard] = useState<"yellow" | "red">("yellow");
  const list = eligible(d, match, side),
    lineup = d.lineups.filter(
      (l) => l.match_id === match.id && l.team_id === side,
    );
  const save = () =>
    attempt(async () => {
      if (!off || (type === "sub" && !on))
        throw Error("Choose the players first");
      await dispatch("event.add", {
        id: cryptoId(),
        match_id: match.id,
        team_id: side,
        type: type === "sub" ? "sub" : card,
        player_id: off,
        player_on_id: type === "sub" ? on : null,
        minute,
        period: match.half,
      });
      onClose();
    });
  return (
    <Sheet
      visible={Boolean(type)}
      title={type === "sub" ? "Substitution" : "Book a player"}
      onClose={onClose}
    >
      <View style={styles.wrap}>
        {[match.home_team_id, match.away_team_id].map((id) => (
          <Chip
            key={id}
            selected={side === id}
            onPress={() => {
              setSide(id);
              setOff(null);
              setOn(null);
            }}
          >
            {teamFor(d, id)?.name}
          </Chip>
        ))}
      </View>
      {type !== "sub" && (
        <View style={styles.wrap}>
          <Chip
            amber
            selected={card === "yellow"}
            onPress={() => setCard("yellow")}
          >
            Yellow card
          </Chip>
          <Chip selected={card === "red"} onPress={() => setCard("red")}>
            Red card
          </Chip>
        </View>
      )}
      <Label>{type === "sub" ? "Player off" : "Player"}</Label>
      <View style={styles.wrap}>
        {list
          .filter(
            (p) =>
              type !== "sub" ||
              !lineup.length ||
              lineup.some((l) => l.player_id === p.id && l.role === "starter"),
          )
          .map((p) => (
            <Chip
              key={p.id}
              selected={off === p.id}
              onPress={() => setOff(p.id)}
            >
              {p.name}
            </Chip>
          ))}
      </View>
      {type === "sub" && (
        <>
          <Label>Player on</Label>
          <View style={styles.wrap}>
            {list
              .filter(
                (p) =>
                  p.id !== off &&
                  (!lineup.length ||
                    lineup.some(
                      (l) => l.player_id === p.id && l.role === "sub",
                    )),
              )
              .map((p) => (
                <Chip
                  key={p.id}
                  selected={on === p.id}
                  onPress={() => setOn(p.id)}
                >
                  {p.name}
                </Chip>
              ))}
          </View>
        </>
      )}
      <Button disabled={!off || (type === "sub" && !on)} onPress={save}>
        Log {type === "sub" ? "substitution" : "card"}
      </Button>
    </Sheet>
  );
}
import { newId as cryptoId } from "../state/store";
