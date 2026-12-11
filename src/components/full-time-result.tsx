import { useRef, useState } from "react";
import { View } from "react-native";
import { Body, Button, Chip, Input, Label, Sheet, styles } from "./ui";
import {
  clockAction,
  eligible,
  score,
  teamFor,
  trackedScore,
} from "../domain/football";
import type { Match, Snapshot } from "../domain/types";
import { dispatch, newId, useApp } from "../state/store";
import { C, F } from "../lib/theme";

function goalCount(value: string) {
  return /^\d{1,2}$/.test(value) ? Number(value) : null;
}

export function FullTimeResult({
  data,
  match,
  onClose,
  onFinish,
}: {
  data: Snapshot;
  match: Match;
  onClose: () => void;
  onFinish: () => void;
}) {
  const current = score(match, data.events);
  const [home, setHome] = useState(String(current.home));
  const [away, setAway] = useState(String(current.away));
  const [shootoutWinner, setShootoutWinner] = useState("");
  const [assignNames, setAssignNames] = useState(false);
  const [scorers, setScorers] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const recorded = trackedScore(match, data.events);
  const sides = [
    {
      id: match.home_team_id,
      total: goalCount(home),
      tracked: recorded.home,
      set: setHome,
    },
    {
      id: match.away_team_id,
      total: goalCount(away),
      tracked: recorded.away,
      set: setAway,
    },
  ];
  const valid = sides.every((side) => side.total !== null);
  const tiedKnockout =
    valid &&
    home !== "" &&
    sides[0].total === sides[1].total &&
    data.tournament.competition?.format === "knockout" &&
    data.tournament.competition.fixtures.some(
      (fixture) => fixture.match_id === match.id,
    );
  const canFinish = valid && (!tiedKnockout || Boolean(shootoutWinner));
  const manualOnly = valid && sides.some((side) => side.total! < side.tracked);
  const sections = sides.map((side) => ({
    ...side,
    name: teamFor(data, side.id)?.name ?? "Team",
    missing: Math.max(0, (side.total ?? 0) - side.tracked),
    unassigned: data.events.filter(
      (event) =>
        event.match_id === match.id &&
        event.team_id === side.id &&
        event.type === "goal" &&
        !event.is_own_goal &&
        !event.deleted_at &&
        !event.player_id,
    ),
  }));
  const canAssign =
    valid &&
    !manualOnly &&
    sections.some(
      (side) =>
        (side.missing > 0 || side.unassigned.length > 0) &&
        eligible(data, match, side.id).length > 0,
    );

  async function save() {
    if (!canFinish || saving.current) return;
    saving.current = true;
    setBusy(true);
    setMessage("");
    try {
      const now = Date.now() + useApp.getState().offset;
      const result = clockAction(match, "end", now);
      await dispatch("match.finish", {
        id: match.id,
        home_score: sides[0].total,
        away_score: sides[1].total,
        elapsed_ms: result.elapsed_ms,
        added_played_ms: result.added_played_ms,
        manual_only: manualOnly,
        ...(tiedKnockout ? { shootout_winner_id: shootoutWinner } : {}),
        goals: manualOnly
          ? []
          : sections.flatMap((side) =>
              Array.from({ length: side.missing }, (_, index) => ({
                id: newId(),
                team_id: side.id,
                player_id: assignNames
                  ? scorers[`${side.id}:${index}`] || null
                  : null,
              })),
            ),
        attributions:
          manualOnly || !assignNames
            ? []
            : sections.flatMap((side) =>
                side.unassigned.flatMap((event) =>
                  scorers[event.id]
                    ? [{ id: event.id, player_id: scorers[event.id] }]
                    : [],
                ),
              ),
      });
      onFinish();
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not save the result.",
      );
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return (
    <Sheet title="Full-time result" visible onClose={() => !busy && onClose()}>
      <View style={styles.row}>
        {sections.map((side) => (
          <View key={side.id} style={{ flex: 1 }}>
            <Input
              label={`${side.name} goals`}
              value={side.id === match.home_team_id ? home : away}
              onChangeText={side.set}
              keyboardType="numeric"
              maxLength={2}
            />
          </View>
        ))}
      </View>
      {tiedKnockout && (
        <View style={{ gap: 8 }}>
          <Label>Penalty shootout winner</Label>
          <Body muted>
            The shootout winner advances. Tie goals stay as entered.
          </Body>
          <View style={styles.wrap}>
            {sections.map((side) => (
              <Chip
                key={side.id}
                selected={shootoutWinner === side.id}
                onPress={() => setShootoutWinner(side.id)}
              >
                {side.name}
              </Chip>
            ))}
          </View>
        </View>
      )}
      {manualOnly && (
        <Body muted>
          The final score is lower than the goal log. It will count in the
          standings as a manual result. Correct the goal log first to include
          players in the scorer chart.
        </Body>
      )}
      {canAssign && (
        <Button secondary onPress={() => setAssignNames(!assignNames)}>
          {assignNames ? "Hide goalscorers" : "Add goalscorers"}
        </Button>
      )}
      {canAssign &&
        assignNames &&
        sections.map((side) => {
          const players = eligible(data, match, side.id);
          const goals = [
            ...side.unassigned.map((event) => ({
              id: event.id,
              label: `${event.minute}′ goal`,
            })),
            ...Array.from({ length: side.missing }, (_, index) => ({
              id: `${side.id}:${index}`,
              label: `Additional goal ${index + 1}`,
            })),
          ];
          if (!goals.length || !players.length) return null;
          return (
            <View key={side.id} style={{ gap: 8 }}>
              <Label>{side.name}</Label>
              {goals.map((goal) => (
                <label
                  key={goal.id}
                  style={{
                    display: "grid",
                    gap: 4,
                    fontFamily: F.body,
                    fontSize: 13,
                    color: C.text,
                  }}
                >
                  {goal.label}
                  <select
                    aria-label={`${side.name} · ${goal.label}`}
                    value={scorers[goal.id] ?? ""}
                    disabled={busy}
                    onChange={(event) =>
                      setScorers({ ...scorers, [goal.id]: event.target.value })
                    }
                    style={{
                      minHeight: 44,
                      borderRadius: 8,
                      padding: "0 10px",
                      color: C.text,
                      background: C.surface,
                      border: `1px solid ${C.border}`,
                    }}
                  >
                    <option value="">Unassigned</option>
                    {players.map((player) => (
                      <option key={player.id} value={player.id}>
                        {player.name}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </View>
          );
        })}
      {message && <Body>{message}</Body>}
      <Button disabled={!canFinish || busy} onPress={() => void save()}>
        {busy ? "Saving result…" : "Confirm full time"}
      </Button>
    </Sheet>
  );
}
