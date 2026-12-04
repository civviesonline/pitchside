import { useState } from "react";
import { View } from "react-native";
import {
  Page,
  Title,
  Label,
  Body,
  Card,
  Button,
  Chip,
  Sheet,
  styles,
} from "../../src/components/ui";
import { Pitch } from "../../src/components/pitch";
import { TournamentShare } from "../../src/components/tournament-share";
import {
  useData,
  useApp,
  canEdit,
  dispatch,
  newId,
} from "../../src/state/store";
import {
  playerName,
  suggestTeam,
  playerStats,
  teamFor,
} from "../../src/domain/football";
import type { AwardSlot, Position } from "../../src/domain/types";
import { attempt } from "../../src/lib/actions";
import { C } from "../../src/lib/theme";
function positions(formation: string): AwardSlot[] {
  const [d, m, f] = formation.split("-").map(Number);
  return (
    [
      ["GK", 1],
      ["DF", d],
      ["MF", m],
      ["FW", f],
    ] as [Position, number][]
  ).flatMap(([position, n]) =>
    Array.from({ length: n }, () => ({ position, player_id: "" })),
  );
}
export default function Awards() {
  const d = useData();
  useApp((s) => s.role);
  useApp((s) => s.demoScorer);
  const maxWeek = Math.max(
      1,
      ...d.matches.filter((m) => m.status === "finished").map((m) => m.week),
    ),
    [week, setWeek] = useState(maxWeek),
    [formation, setFormation] = useState("4-3-3"),
    [draft, setDraft] = useState<AwardSlot[] | null>(null),
    [pick, setPick] = useState<number | null>(null),
    [message, setMessage] = useState("");
  const published = d.weeklyTeams.find((t) => t.week === week),
    form = draft ? formation : (published?.formation ?? formation);
  const suggest = suggestTeam(d, form, week === 0 ? undefined : week);
  const slots =
    draft ??
    published?.slots ??
    positions(form).map((slot) => {
      const index = suggest.findIndex((s) => s.position === slot.position);
      if (index < 0) return slot;
      return suggest.splice(index, 1)[0];
    });
  const points = playerStats(d, week === 0 ? undefined : week);
  return (
    <Page>
      <Label>{d.tournament.name}</Label>
      <Title>Awards</Title>
      {d.potm
        .slice(-3)
        .reverse()
        .map((v) => {
          const m = d.matches.find((m) => m.id === v.match_id);
          return (
            <Card key={v.id}>
              <View style={[styles.row, { justifyContent: "space-between" }]}>
                <Label color={C.amber}>
                  Player of the Match · Week {m?.week}
                </Label>
                {m && (
                  <TournamentShare
                    compact
                    label="Share Player of the Match"
                    card={{
                      category: "Awards",
                      title: "Player of the Match",
                      tournament: d.tournament.name,
                      rows: [
                        {
                          name: playerName(d, v.player_id),
                          detail: `${teamFor(d, m.home_team_id)?.name} vs ${teamFor(d, m.away_team_id)?.name} · Week ${m.week}`,
                        },
                      ],
                    }}
                  />
                )}
              </View>
              <Title>{playerName(d, v.player_id)}</Title>
              <Body muted>
                {m && teamFor(d, m.home_team_id)?.name} vs{" "}
                {m && teamFor(d, m.away_team_id)?.name}
              </Body>
            </Card>
          );
        })}
      <View style={styles.wrap}>
        <Chip
          selected={week !== 0}
          onPress={() => {
            setWeek(maxWeek);
            setDraft(null);
            setPick(null);
          }}
        >
          Team of the Week
        </Chip>
        <Chip
          selected={week === 0}
          onPress={() => {
            setWeek(0);
            setDraft(null);
            setPick(null);
          }}
        >
          Tournament team
        </Chip>
      </View>
      {week > 0 && (
        <View style={styles.wrap}>
          {Array.from(
            new Set(
              d.matches
                .filter((m) => m.status === "finished")
                .map((m) => m.week),
            ),
          )
            .sort((a, b) => a - b)
            .map((w) => (
              <Chip
                key={w}
                selected={week === w}
                onPress={() => {
                  setWeek(w);
                  setDraft(null);
                  setPick(null);
                }}
              >
                Week {w}
              </Chip>
            ))}
        </View>
      )}
      <Label>
        {published && !draft
          ? "Published selection"
          : canEdit()
            ? "Suggested selection · not published"
            : "Auto-suggested selection · not published"}
      </Label>
      <View style={styles.wrap}>
        {["4-3-3", "4-4-2", "3-2-1"].map((f) => (
          <Chip
            key={f}
            selected={form === f}
            onPress={() => {
              setFormation(f);
              setDraft(null);
              if (published) {
                const picks = suggestTeam(d, f, week === 0 ? undefined : week);
                setDraft(
                  positions(f).map((slot) => {
                    const i = picks.findIndex(
                      (x) => x.position === slot.position,
                    );
                    return i < 0 ? slot : picks.splice(i, 1)[0];
                  }),
                );
              }
            }}
          >
            {f}
          </Chip>
        ))}
      </View>
      <Pitch
        data={d}
        slots={slots}
        onPick={
          canEdit()
            ? (index) => {
                setFormation(form);
                setDraft(slots);
                setPick(index);
              }
            : undefined
        }
      />
      <Body muted>
        Goal 3 · assist 2 · POTM 3 · clean sheet for GK/DF 2. Position and
        played matches guide each suggestion.
      </Body>
      {published &&
        !draft &&
        published.slots.some((slot) => slot.player_id) && (
          <TournamentShare
            label="Share published selection"
            card={{
              category: "Awards",
              title:
                week === 0
                  ? "Team of the Tournament"
                  : `Team of the Week · Week ${week}`,
              tournament: d.tournament.name,
              note: `Formation: ${published.formation}`,
              rows: published.slots
                .filter((slot) => slot.player_id)
                .map((slot) => ({
                  name: playerName(d, slot.player_id),
                  detail: slot.position,
                })),
            }}
          />
        )}
      {canEdit() && (
        <>
          <Button
            secondary
            onPress={() => {
              setDraft(null);
              setFormation(form);
              if (published) {
                const suggested = suggestTeam(
                  d,
                  form,
                  week === 0 ? undefined : week,
                );
                setDraft(
                  positions(form).map((s) => {
                    const i = suggested.findIndex(
                      (p) => p.position === s.position,
                    );
                    return i < 0 ? s : suggested.splice(i, 1)[0];
                  }),
                );
              }
            }}
          >
            Refresh suggestions
          </Button>
          <Button
            onPress={() =>
              attempt(async () => {
                const full = slots.filter((s) => s.player_id);
                if (!full.length) throw Error("Choose at least one player");
                await dispatch("awards.save", {
                  id: published?.id ?? newId(),
                  week,
                  formation: form,
                  slots: full,
                });
                setDraft(null);
                setMessage("Selection saved. It will publish when synced.");
              })
            }
          >
            Publish selection
          </Button>
        </>
      )}
      {message !== "" && <Body>{message}</Body>}
      <Sheet
        visible={pick !== null}
        title="Swap player"
        onClose={() => setPick(null)}
      >
        <View style={styles.wrap}>
          {points
            .filter(
              (p) =>
                !slots.some((s) => s.player_id === p.id) ||
                p.id === (pick === null ? "" : slots[pick]?.player_id),
            )
            .sort(
              (a, b) =>
                Number(b.position === slots[pick ?? 0]?.position) -
                  Number(a.position === slots[pick ?? 0]?.position) ||
                b.points - a.points,
            )
            .map((p) => (
              <Chip
                key={p.id}
                onPress={() => {
                  if (pick === null) return;
                  setDraft(
                    slots.map((s, i) =>
                      i === pick ? { ...s, player_id: p.id } : s,
                    ),
                  );
                  setPick(null);
                }}
              >
                {p.name} · {p.points} pts
              </Chip>
            ))}
        </View>
        <Body muted>
          Players for this position appear first. You can choose any available
          player.
        </Body>
      </Sheet>
    </Page>
  );
}
