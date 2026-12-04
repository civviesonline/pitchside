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
import { TournamentShare } from "../../src/components/tournament-share";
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
        ? d.serverStandings.flatMap((s) => {
            const team = local.find((t) => t.id === s.team_id);
            return team
              ? [
                  {
                    ...team,
                    played: s.played,
                    gf: s.goals_for ?? team.gf,
                    ga: s.goals_against ?? team.ga,
                    gd: s.goal_difference,
                    points: s.points,
                  },
                ]
              : [];
          })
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
      <View style={[styles.row, { justifyContent: "space-between" }]}>
        <Title>Table</Title>
        {!d.tournament.is_sunday_match &&
          (tab === "Standings" ? table.length > 0 : leaders.length > 0) && (
            <TournamentShare
              compact
              label={`Share ${tab.toLowerCase()}`}
              card={{
                category: "Table",
                title: tab,
                tournament: d.tournament.name,
                rows:
                  tab === "Standings"
                    ? table.map((team, index) => ({
                        name: `${index + 1}. ${team.name}`,
                        detail: `P ${team.played} · GF ${team.gf} · GA ${team.ga} · GD ${signed(team.gd)}`,
                        value: `${team.points} pts`,
                      }))
                    : leaders.map((player, index) => ({
                        name: `${index + 1}. ${player.name}`,
                        detail: teamFor(d, player.team_id)?.name,
                        value:
                          tab === "Assists"
                            ? `${player.assists} assists`
                            : `${player.goals} goals`,
                      })),
              }}
            />
          )}
      </View>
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
          <View style={[styles.row, { paddingHorizontal: 10 }]}>
            <Text style={rank}>#</Text>
            <Label>Team</Label>
            <View style={{ flex: 1 }} />
            <View style={numbers}>
              {["P", "GF", "GA", "GD", "PTS"].map((label) => (
                <Text key={label} style={[cell, { color: C.muted }]}>
                  {label}
                </Text>
              ))}
            </View>
          </View>
          {table.map((t, i) => (
            <Pressable
              key={t.id}
              accessibilityRole="button"
              accessibilityLabel={`${t.name}, ${t.points} points, goals scored ${t.gf}, goals conceded ${t.ga}, goal difference ${signed(t.gd)}`}
              onPress={() => router.push(`/team/${t.id}`)}
              style={[
                styles.row,
                {
                  paddingHorizontal: 10,
                  minHeight: 70,
                  borderRadius: 18,
                  backgroundColor: C.surface,
                  borderWidth: 1,
                  borderColor: i === 0 ? C.lime : C.border,
                },
              ]}
            >
              <Text style={[rank, i === 0 && { color: C.lime }]}>{i + 1}</Text>
              <Crest team={t} size={24} />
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
              <View style={numbers}>
                <Text style={cell}>{t.played}</Text>
                <Text style={cell}>{t.gf}</Text>
                <Text style={cell}>{t.ga}</Text>
                <Text style={cell}>{signed(t.gd)}</Text>
                <Text style={[cell, { color: C.lime }]}>{t.points}</Text>
              </View>
            </Pressable>
          ))}
          <Body muted>
            GF: goals scored · GA: goals conceded · GD: goal difference.
          </Body>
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
  fontSize: 11,
  flex: 1,
  fontVariant: ["tabular-nums"] as const,
  textAlign: "right" as const,
};
const numbers = { flexDirection: "row" as const, width: 131, gap: 4 };
const rank = { width: 19, color: C.text, fontFamily: F.bold, fontSize: 12 };
const signed = (value: number) => (value > 0 ? `+${value}` : String(value));
