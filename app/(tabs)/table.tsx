import { useState } from "react";
import { View, Text, Pressable } from "react-native";
import { router } from "expo-router";
import {
  Page,
  Title,
  Label,
  Body,
  Chip,
  Crest,
  styles,
} from "../../src/components/ui";
import { useData, useApp, actor } from "../../src/state/store";
import { standings, playerStats, teamFor } from "../../src/domain/football";
import { C, F } from "../../src/lib/theme";
export default function Table() {
  const d = useData(),
    ops = useApp((s) => s.ops),
    [tab, setTab] = useState("Standings");
  const pending = ops.some(
      (o) => o.owner === actor() && o.tournamentId === d.tournament.id,
    ),
    local = standings(d),
    table =
      !pending && d.serverStandings
        ? d.serverStandings.map((s) => ({
            ...d.teams.find((t) => t.id === s.team_id)!,
            played: s.played,
            gd: s.goal_difference,
            points: s.points,
          }))
        : local;
  const stats =
      !pending && d.serverStats
        ? d.serverStats.map((p) => ({
            ...d.players.find((x) => x.id === p.id)!,
            goals: p.goals,
            assists: p.assists,
          }))
        : playerStats(d),
    leaders = [...stats]
      .filter((p) => (tab === "Assists" ? p.assists : p.goals) > 0)
      .sort(
        (a, b) =>
          (tab === "Assists" ? b.assists - a.assists : b.goals - a.goals) ||
          a.name.localeCompare(b.name),
      );
  const max = Math.max(
    1,
    ...leaders.map((p) => (tab === "Assists" ? p.assists : p.goals)),
  );
  return (
    <Page>
      <Label>
        {d.tournament.name} · {d.tournament.season}
      </Label>
      <Title>Table</Title>
      <View
        style={{
          flexDirection: "row",
          backgroundColor: C.surface,
          borderRadius: 20,
          padding: 5,
          gap: 3,
        }}
      >
        {["Standings", "Top scorers", "Assists"].map((x) => (
          <View style={{ flex: 1 }} key={x}>
            <Chip selected={x === tab} onPress={() => setTab(x)}>
              {x}
            </Chip>
          </View>
        ))}
      </View>
      {tab === "Standings" ? (
        <>
          <View style={styles.row}>
            <Label>#</Label>
            <Label>Team</Label>
            <View style={{ flex: 1 }} />
            <Label>P</Label>
            <Label>GD</Label>
            <Label>PTS</Label>
          </View>
          {table.map((t, i) => (
            <Pressable
              key={t.id}
              accessibilityRole="button"
              accessibilityLabel={t.name + " " + t.points + " points"}
              onPress={() => router.push(`/team/${t.id}`)}
              style={[
                styles.row,
                {
                  padding: 14,
                  minHeight: 70,
                  borderRadius: 18,
                  backgroundColor: C.surface,
                  borderWidth: 1,
                  borderColor: i === 0 ? C.lime : C.border,
                },
              ]}
            >
              <Text
                style={{
                  fontFamily: F.bold,
                  color: i === 0 ? C.lime : C.text,
                  width: 16,
                }}
              >
                {i + 1}
              </Text>
              <Crest team={t} size={30} />
              <Text
                numberOfLines={2}
                style={{
                  flex: 1,
                  fontFamily: F.bold,
                  color: C.text,
                  fontSize: 12,
                }}
              >
                {t.name}
              </Text>
              <Text style={cell}>{t.played}</Text>
              <Text style={cell}>
                {t.gd > 0 ? "+" : ""}
                {t.gd}
              </Text>
              <Text style={[cell, { color: C.lime }]}>{t.points}</Text>
            </Pressable>
          ))}
          <Body muted>
            Win 3 · draw 1. Tiebreak: goal difference, then goals scored.
            Finished matches only.
          </Body>
        </>
      ) : (
        <>
          <Label>
            {tab === "Assists" ? "Playmaker race" : "Golden boot race"}
          </Label>
          {leaders.map((p, i) => {
            const total = tab === "Assists" ? p.assists : p.goals;
            return (
              <Pressable
                key={p.id}
                accessibilityRole="button"
                onPress={() => router.push(`/player/${p.id}`)}
                style={{ gap: 8, minHeight: 65, paddingVertical: 8 }}
              >
                <View style={styles.row}>
                  <Label color={C.lime}>{i + 1}</Label>
                  <View style={{ flex: 1 }}>
                    <Body>{p.name}</Body>
                    <Body muted>{teamFor(d, p.team_id)?.name}</Body>
                  </View>
                  <Title>{total}</Title>
                </View>
                <View
                  style={{
                    height: 6,
                    backgroundColor: C.border,
                    borderRadius: 3,
                    overflow: "hidden",
                  }}
                >
                  <View
                    style={{
                      width: `${(total / max) * 100}%`,
                      height: 6,
                      backgroundColor: i === 0 ? C.lime : C.muted,
                      borderRadius: 3,
                    }}
                  />
                </View>
              </Pressable>
            );
          })}
          {!leaders.length && (
            <Body muted>
              No {tab === "Assists" ? "assists" : "goals"} recorded in finished
              matches yet.
            </Body>
          )}
        </>
      )}
    </Page>
  );
}
const cell = {
  fontFamily: F.bold,
  color: C.text,
  fontSize: 13,
  width: 25,
  textAlign: "right" as const,
};
