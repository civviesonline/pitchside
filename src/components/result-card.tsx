import { forwardRef, type ElementRef } from "react";
import { View, Text } from "react-native";
import type { Match, Snapshot } from "../domain/types";
import { score, playerName, teamFor } from "../domain/football";
import { C, F } from "../lib/theme";
// 360 × 450 logical pixels, captured at 3× for a 1080 × 1350 share image.
export const ResultCard = forwardRef<
  ElementRef<typeof View>,
  { data: Snapshot; match: Match }
>(function ResultCard({ data: d, match: m }, ref) {
  const s = score(m, d.events),
    potm = d.potm.find((v) => v.match_id === m.id),
    goals = d.events
      .filter((e) => e.match_id === m.id && e.type === "goal" && !e.deleted_at)
      .sort((a, b) => a.minute - b.minute);
  return (
    <View
      ref={ref}
      collapsable={false}
      style={{
        width: 360,
        height: 450,
        backgroundColor: C.bg,
        padding: 26,
        borderRadius: 24,
        borderWidth: 1,
        borderColor: C.border,
        justifyContent: "space-between",
      }}
    >
      <View style={{ gap: 7 }}>
        <Text
          style={{
            fontFamily: F.bold,
            color: C.lime,
            fontSize: 10,
            letterSpacing: 2,
          }}
        >
          PITCHSIDE · FULL TIME
        </Text>
        <Text
          numberOfLines={2}
          style={{
            fontFamily: F.display,
            fontSize: 23,
            lineHeight: 27,
            color: C.text,
          }}
        >
          {d.tournament.name}
        </Text>
        <Text style={{ fontFamily: F.body, color: C.muted, fontSize: 10 }}>
          {new Date(m.kickoff_at).toLocaleDateString()} · {m.pitch}
        </Text>
      </View>
      <View style={{ gap: 10 }}>
        <Text
          style={{
            fontFamily: F.display,
            fontSize: 66,
            color: C.text,
            textAlign: "center",
          }}
        >
          {s.home} : {s.away}
        </Text>
        <View style={{ flexDirection: "row", gap: 16 }}>
          {[m.home_team_id, m.away_team_id].map((t) => (
            <Text
              key={t}
              numberOfLines={2}
              style={{
                flex: 1,
                textAlign: "center",
                fontFamily: F.bold,
                fontSize: 13,
                color: C.text,
              }}
            >
              {teamFor(d, t)?.name}
            </Text>
          ))}
        </View>
        {s.manual && (
          <Text
            style={{
              color: C.amber,
              fontFamily: F.body,
              fontSize: 10,
              textAlign: "center",
            }}
          >
            Manual score
          </Text>
        )}
      </View>
      <View style={{ gap: 5 }}>
        {goals.slice(0, 5).map((e) => (
          <Text
            key={e.id}
            numberOfLines={1}
            style={{ fontFamily: F.body, fontSize: 11, color: C.muted }}
          >
            {e.minute}′ · {playerName(d, e.player_id)}
            {e.is_own_goal ? " (OG)" : ""}
            {e.assist_player_id
              ? " · A: " + playerName(d, e.assist_player_id)
              : ""}
          </Text>
        ))}
        {goals.length > 5 && (
          <Text style={{ fontFamily: F.body, fontSize: 10, color: C.muted }}>
            + {goals.length - 5} more in the match report
          </Text>
        )}
        {potm && (
          <Text
            numberOfLines={1}
            style={{
              fontFamily: F.bold,
              fontSize: 12,
              color: C.amber,
              marginTop: 7,
            }}
          >
            PLAYER OF THE MATCH · {playerName(d, potm.player_id)}
          </Text>
        )}
      </View>
      <Text style={{ fontFamily: F.bold, color: C.lime, fontSize: 11 }}>
        Every goal. Right here.
      </Text>
    </View>
  );
});
