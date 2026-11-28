import { useRef, useState, type ElementRef } from "react";
import { View, Platform, Share, Text, useWindowDimensions } from "react-native";
import { useLocalSearchParams, router } from "expo-router";
import { captureRef } from "react-native-view-shot";
import * as Sharing from "expo-sharing";
import * as Print from "expo-print";
import {
  Page,
  Back,
  Title,
  Label,
  Body,
  Card,
  Button,
  Input,
  styles,
} from "../../src/components/ui";
import { ResultCard } from "../../src/components/result-card";
import { Scoreboard, EventRow } from "../../src/components/match";
import { useData, useApp, canEdit, dispatch } from "../../src/state/store";
import {
  score,
  playerName,
  teamFor,
  standings,
} from "../../src/domain/football";
import { reportText, reportHtml } from "../../src/lib/report";
import { attempt } from "../../src/lib/actions";
import { C } from "../../src/lib/theme";
export default function Report() {
  const { id } = useLocalSearchParams<{ id: string }>(),
    d = useData(),
    m = d.matches.find((m) => m.id === id);
  useApp((s) => s.role);
  useApp((s) => s.demoScorer);
  const { width } = useWindowDimensions(),
    scale = Math.min(1, (width - 40) / 360);
  const ref = useRef<ElementRef<typeof View>>(null),
    [note, setNote] = useState(m?.report_note ?? ""),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  if (!m)
    return (
      <Page>
        <Back />
        <Title>Report unavailable</Title>
      </Page>
    );
  if (m.status !== "finished")
    return (
      <Page>
        <Back />
        <Title>Match in progress</Title>
        <Button onPress={() => router.replace(`/match/${m.id}`)}>
          Follow the match
        </Button>
      </Page>
    );
  const events = d.events
      .filter((e) => e.match_id === id && !e.deleted_at)
      .sort(
        (a, b) =>
          a.minute - b.minute || a.created_at.localeCompare(b.created_at),
      ),
    s = score(m, d.events),
    potm = d.potm.find((v) => v.match_id === id),
    goals = events.filter((e) => e.type === "goal"),
    table = standings(d);
  const image = () =>
    attempt(async () => {
      setBusy(true);
      try {
        if (Platform.OS === "web") {
          const { toBlob } = await import("html-to-image");
          const blob = await toBlob(ref.current as unknown as HTMLElement, {
            pixelRatio: 3,
            backgroundColor: C.bg,
          });
          if (!blob) throw Error("Could not generate the image");
          const file = new File([blob], "pitchside-result.png", {
            type: "image/png",
          });
          if (navigator.canShare?.({ files: [file] }))
            await navigator.share({ files: [file], title: "Pitchside result" });
          else {
            const url = URL.createObjectURL(blob),
              a = document.createElement("a");
            a.href = url;
            a.download = file.name;
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 10000);
            setMessage("Image saved. Attach it in WhatsApp.");
          }
        } else {
          const uri = await captureRef(ref, {
            format: "png",
            quality: 1,
            width: 1080,
            height: 1350,
          });
          if (!(await Sharing.isAvailableAsync()))
            throw Error("Sharing is unavailable on this device");
          await Sharing.shareAsync(uri, {
            mimeType: "image/png",
            dialogTitle: "Share result to WhatsApp",
          });
        }
      } finally {
        setBusy(false);
      }
    });
  return (
    <Page>
      <Back />
      <Title>Match report</Title>
      <Label>
        {new Date(m.kickoff_at).toLocaleDateString()} · {m.pitch} ·{" "}
        {m.format === "single"
          ? `${m.duration_minutes} min`
          : `2 × ${m.duration_minutes} min`}
      </Label>
      <Scoreboard data={d} match={m} />
      {potm && (
        <Card>
          <Label color={C.amber}>Player of the Match</Label>
          <Title>{playerName(d, potm.player_id)}</Title>
          <Body muted>
            {s.manual
              ? "Manual score: individual goals excluded."
              : `${goals.filter((e) => e.player_id === potm.player_id && !e.is_own_goal).length} goals · ${goals.filter((e) => e.assist_player_id === potm.player_id).length} assists`}
          </Body>
        </Card>
      )}
      {[m.home_team_id, m.away_team_id].map((team) => (
        <Card key={team}>
          <Label>{teamFor(d, team)?.name} · goals & assists</Label>
          {goals
            .filter((e) => (e.team_id === team) !== e.is_own_goal)
            .map((e) => (
              <Body key={e.id}>
                {e.minute}′ {playerName(d, e.player_id)}
                {e.is_own_goal ? " (OG)" : ""}
                {e.is_penalty ? " (PEN)" : ""}
                {e.assist_player_id
                  ? " · assist " + playerName(d, e.assist_player_id)
                  : ""}
              </Body>
            ))}
          {!goals.some((e) => (e.team_id === team) !== e.is_own_goal) && (
            <Body muted>
              {s.manual ? "Manual total; scorers not tracked." : "No goals."}
            </Body>
          )}
        </Card>
      ))}
      <View>
        <Label>Timeline</Label>
        {events.map((e) => (
          <EventRow key={e.id} data={d} event={e} />
        ))}
      </View>
      <Card>
        <Label>Cards & substitutions</Label>
        <Body>
          {events.filter((e) => e.type === "yellow").length} yellow ·{" "}
          {events.filter((e) => e.type === "red").length} red ·{" "}
          {events.filter((e) => e.type === "sub").length} substitutions
        </Body>
        {m.format === "two_halves" && (
          <Body muted>
            Goals by half: {goals.filter((e) => e.period === 1).length} /{" "}
            {goals.filter((e) => e.period === 2).length}
          </Body>
        )}
        <Body muted>
          {Math.floor((m.added_played_ms ?? 0) / 60000)} min added time played
        </Body>
      </Card>
      <Card>
        <Label>Both lineups</Label>
        {[m.home_team_id, m.away_team_id].map((t) => (
          <View key={t} style={{ gap: 6 }}>
            <Body>{teamFor(d, t)?.name}</Body>
            <Body muted>
              {d.lineups
                .filter((l) => l.match_id === id && l.team_id === t)
                .map(
                  (l) =>
                    `${playerName(d, l.player_id)} (${l.role}${l.is_captain ? ", C" : ""})`,
                )
                .join(" · ") || "Lineup skipped · full squad available"}
            </Body>
          </View>
        ))}
        <Button secondary onPress={() => router.push(`/lineup/${m.id}`)}>
          View on pitch
        </Button>
      </Card>
      <Card>
        <Label>Standings impact</Label>
        {[m.home_team_id, m.away_team_id].map((t, i) => {
          const us = i ? s.away : s.home,
            them = i ? s.home : s.away;
          const standing = table.find((x) => x.id === t)!;
          return (
            <View key={t} style={styles.row}>
              <Body>{teamFor(d, t)?.name}</Body>
              <Body>
                +{us > them ? 3 : us === them ? 1 : 0} pts · now{" "}
                {table.indexOf(standing) + 1}
              </Body>
            </View>
          );
        })}
      </Card>
      {canEdit() ? (
        <Card>
          <Input
            label="Admin note · maximum 280 characters"
            value={note}
            onChangeText={(t) => setNote(t.slice(0, 280))}
            multiline
          />
          <Button
            secondary
            onPress={() =>
              attempt(async () => {
                await dispatch("match.patch", { id: m.id, report_note: note });
                setMessage(
                  "Note saved on this device; pending changes sync when connected.",
                );
              })
            }
          >
            Save note
          </Button>
          <Button secondary onPress={() => router.push(`/match/${m.id}`)}>
            Correct events or Player of the Match
          </Button>
        </Card>
      ) : m.report_note ? (
        <Card>
          <Body>{m.report_note}</Body>
        </Card>
      ) : null}
      <Label>Result card preview</Label>
      <View style={{ height: 450 * scale, alignItems: "center" }}>
        <View
          style={{
            width: 360,
            height: 450,
            transform: [{ scale }],
            transformOrigin: "top center",
          }}
        >
          <ResultCard ref={ref} data={d} match={m} />
        </View>
      </View>
      <Button disabled={busy} onPress={image}>
        {busy ? "Preparing image…" : "Share result image"}
      </Button>
      <View style={styles.row}>
        <Button
          secondary
          style={{ flex: 1 }}
          onPress={() =>
            attempt(() => Share.share({ message: reportText(d, m) }))
          }
        >
          Share text
        </Button>
        <Button
          secondary
          style={{ flex: 1 }}
          onPress={() =>
            attempt(async () => {
              if (Platform.OS === "web")
                await Print.printAsync({ html: reportHtml(d, m) });
              else {
                const pdf = await Print.printToFileAsync({
                  html: reportHtml(d, m),
                });
                await Sharing.shareAsync(pdf.uri, {
                  mimeType: "application/pdf",
                  UTI: "com.adobe.pdf",
                });
              }
            })
          }
        >
          Export PDF
        </Button>
      </View>
      {message !== "" && <Body>{message}</Body>}
    </Page>
  );
}
