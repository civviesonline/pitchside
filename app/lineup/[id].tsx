import { useRef, useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import {
  Page,
  Back,
  Title,
  Label,
  Body,
  Chip,
  Button,
  Card,
  Input,
  styles,
} from "../../src/components/ui";
import {
  MatchLineupBoard,
  type LineupCard,
} from "../../src/components/match-lineup-board";
import {
  useData,
  useApp,
  dataNow,
  dispatch,
  canEdit,
  newId,
} from "../../src/state/store";
import {
  clock,
  hasUnnamedGoalkeeper,
  lineupPosition,
  teamFor,
} from "../../src/domain/football";
import { defaultOutfield } from "../../src/domain/sunday";
import type { Lineup } from "../../src/domain/types";
import {
  arrangeFormation,
  formationPresets,
  pitchPointFor,
  positionLineup,
  suggestTactics,
  type PitchPoint,
} from "../../src/domain/tactics";
import { attempt } from "../../src/lib/actions";
import { useMatchTournament } from "../../src/lib/match-tournament";

type LineupDraft = {
  players: Lineup[];
  formation: string;
  unnamedGoalkeeper: boolean;
  playingStyle: string;
};

export default function LineupScreen() {
  const { id, team } = useLocalSearchParams<{ id: string; team?: string }>(),
    d = useData(),
    m = d.matches.find((m) => m.id === id);
  useApp((s) => s.role);
  useApp((s) => s.demoScorer);
  const shared = useMatchTournament(id, Boolean(m));
  const savingSub = useRef(false);
  const [side, setSide] = useState(""),
    [draft, setDraft] = useState<LineupDraft | null>(null),
    [pitch, setPitch] = useState(true),
    [customize, setCustomize] = useState(false),
    [message, setMessage] = useState("");
  if (!m)
    return (
      <Page>
        <Back />
        <Title>{shared.loading ? "Opening lineup…" : "Match not found"}</Title>
        {shared.error && <Body muted>{shared.error}</Body>}
      </Page>
    );
  const teamId =
    side || (team === m.away_team_id ? m.away_team_id : m.home_team_id);
  const configuredSize = d.tournament.details?.players_per_side;
  const sideSize = d.tournament.is_sunday_match ? configuredSize : undefined;
  const squad = d.players
      .filter((p) => p.team_id === teamId)
      .sort((a, b) => a.sort_order - b.sort_order),
    locked = d.events.some((e) => e.match_id === id && !e.deleted_at),
    edit = canEdit() && !locked && m.status !== "finished",
    liveSwap = canEdit() && m.status === "live";
  const saved = d.lineups.filter(
    (l) => l.match_id === id && l.team_id === teamId,
  );
  const lineup = (edit && draft) || {
    players: saved,
    formation: saved[0]?.formation ?? (sideSize ? "Open lineup" : "4-3-3"),
    playingStyle:
      (teamId === m.home_team_id
        ? m.home_playing_style
        : m.away_playing_style) ?? "",
    unnamedGoalkeeper:
      hasUnnamedGoalkeeper(m, teamId) ||
      (edit && m.status === "scheduled" && saved.length === 0),
  };
  const {
    players: selected,
    formation,
    unnamedGoalkeeper,
    playingStyle,
  } = lineup;
  const starters = selected.filter((line) => line.role === "starter");
  const namedKeeper = starters.some(
    (line) =>
      lineupPosition(
        line,
        squad.find((player) => player.id === line.player_id),
      ) === "GK",
  );
  const showUnnamedKeeper =
    Boolean(sideSize || unnamedGoalkeeper) && !namedKeeper;
  const setSelected = (players: Lineup[]) => setDraft({ ...lineup, players });
  const cards = selected.flatMap((line) => {
    const player = squad.find((item) => item.id === line.player_id);
    if (!player) return [];
    return [
      {
        id: player.id,
        name: player.name,
        position: lineupPosition(line, player),
        number: line.shirt_number,
        captain: line.is_captain,
        role: line.role,
        point: pitchPointFor(line),
      },
    ];
  });
  const starterCards = cards.filter((card) => card.role === "starter");
  const defaultSlots = sideSize
    ? Math.max(
        0,
        sideSize -
          1 -
          starterCards.filter((card) => card.position !== "GK").length,
      )
    : 0;
  const pitchStarters: LineupCard[] = [
    ...starterCards,
    ...defaultOutfield(defaultSlots).map((position, index) => ({
      id: "",
      name: `Outfield ${index + 1}`,
      position,
      number: null,
    })),
    ...(showUnnamedKeeper
      ? [{ id: "", name: "Goalkeeper", position: "GK" as const, number: null }]
      : []),
  ];
  const selectedOutfield = pitchStarters.filter(
    (card) => card.position !== "GK",
  ).length;
  const outfieldSize = configuredSize
    ? configuredSize - 1
    : selectedOutfield >= 4
      ? selectedOutfield
      : 10;
  const presets = formationPresets(outfieldSize);
  const preset = presets.find((option) => option.name === formation);
  const onPitch = preset
    ? arrangeFormation(pitchStarters, preset, true)
    : pitchStarters;
  const arranging = edit && !liveSwap && customize;

  function applyPreset(option: (typeof presets)[number]) {
    const positions = new Map(
      arrangeFormation(pitchStarters, option)
        .filter((card) => card.id)
        .map((card) => [card.id, card]),
    );
    setDraft({
      ...lineup,
      formation: option.name,
      players: selected.map((line) => {
        const card = positions.get(line.player_id);
        return card?.point
          ? {
              ...line,
              slot: card.position,
              pitch_x: card.point.x,
              pitch_y: card.point.y,
            }
          : line;
      }),
    });
    setMessage("Formation changed. Confirm to save.");
  }

  function placePlayer(id: string, point: PitchPoint) {
    setDraft({
      ...lineup,
      players: selected.map((line) =>
        line.player_id === id
          ? { ...line, pitch_x: point.x, pitch_y: point.y }
          : line,
      ),
    });
    setMessage("Lineup changed. Confirm to save.");
  }

  function swap(incoming: string, outgoing: string) {
    const outgoingLine = starters.find((line) => line.player_id === outgoing);
    if (
      !outgoingLine ||
      !selected.some(
        (line) => line.player_id === incoming && line.role === "sub",
      )
    )
      return;
    if (edit && (!liveSwap || draft)) {
      const placed = positionLineup(onPitch).find(
        (card) => card.id === outgoing,
      );
      const slot =
        placed?.position ??
        lineupPosition(
          outgoingLine,
          squad.find((player) => player.id === outgoing),
        );
      setSelected(
        selected.map((line) => {
          if (line.player_id === incoming)
            return {
              ...line,
              role: "starter",
              slot,
              pitch_x: placed?.point.x ?? outgoingLine.pitch_x,
              pitch_y: placed?.point.y ?? outgoingLine.pitch_y,
            };
          if (line.player_id === outgoing) return { ...line, role: "sub" };
          return line;
        }),
      );
      setMessage("Lineup changed. Confirm to save.");
    } else if (liveSwap) {
      attempt(async () => {
        if (savingSub.current) return;
        savingSub.current = true;
        try {
          const current = dataNow();
          const match = current.matches.find(
            (item) => item.id === id && item.status === "live",
          );
          const active = current.lineups.filter(
            (line) => line.match_id === id && line.team_id === teamId,
          );
          if (
            !match ||
            !active.some(
              (line) => line.player_id === outgoing && line.role === "starter",
            ) ||
            !active.some(
              (line) => line.player_id === incoming && line.role === "sub",
            )
          )
            throw Error("The lineup changed. Choose the players again.");
          await dispatch("event.add", {
            id: newId(),
            match_id: id,
            team_id: teamId,
            type: "sub",
            player_id: outgoing,
            player_on_id: incoming,
            period: match.half,
            minute: clock(match, Date.now() + useApp.getState().offset).minute,
            lineup_swap: true,
          });
          setMessage("Substitution recorded.");
        } finally {
          savingSub.current = false;
        }
      });
    }
  }

  const cycle = (pid: string) => {
    const existing = selected.find((l) => l.player_id === pid),
      p = squad.find((p) => p.id === pid)!;
    setSelected(
      existing
        ? existing.role === "starter"
          ? selected.map((l) =>
              l.player_id === pid ? { ...l, role: "sub" } : l,
            )
          : selected.filter((l) => l.player_id !== pid)
        : [
            ...selected,
            {
              match_id: id,
              team_id: teamId,
              player_id: pid,
              role: "starter",
              slot: null,
              formation,
              shirt_number: p.shirt_number,
              played: true,
              is_captain: p.is_captain,
            },
          ],
    );
  };
  async function saveLineup(skip: boolean) {
    if (!skip && !sideSize && starters.length === 0)
      throw Error("Choose at least one registered starter, or skip");
    if (configuredSize && !skip) {
      const keepers = starterCards.filter(
        (player) => player.position === "GK",
      ).length;
      if (keepers > 1 || starterCards.length - keepers >= configuredSize)
        throw Error(
          `Choose up to ${configuredSize - 1} outfield starters and one goalkeeper.`,
        );
    }
    const positions = new Map(
      positionLineup(onPitch).map((player) => [player.id, player]),
    );
    await dispatch("lineup.save", {
      match_id: id,
      team_id: teamId,
      formation: formation.trim() || "Custom formation",
      players: skip
        ? []
        : selected.map((line) => {
            const card = positions.get(line.player_id);
            return card
              ? {
                  ...line,
                  slot: card.position,
                  pitch_x: card.point.x,
                  pitch_y: card.point.y,
                }
              : line;
          }),
      unnamed_goalkeeper: skip ? Boolean(sideSize) : showUnnamedKeeper,
      playing_style: skip ? "" : playingStyle.trim(),
    });
    setDraft((current) =>
      current === draft
        ? skip
          ? {
              players: [],
              formation,
              unnamedGoalkeeper: Boolean(sideSize),
              playingStyle: "",
            }
          : null
        : current,
    );
    setMessage(
      skip
        ? "Lineup skipped. The full squad is available in event pickers."
        : "Lineup saved. Set the other team or go back to kick off.",
    );
  }
  return (
    <Page>
      <Back />
      <Title>{edit ? "Your lineup" : "Match lineups"}</Title>
      {configuredSize && (
        <Body muted>{configuredSize - 1} outfield + goalkeeper per side</Body>
      )}
      <View style={styles.wrap}>
        {[m.home_team_id, m.away_team_id].map((t) => (
          <Chip
            key={t}
            selected={teamId === t}
            onPress={() => {
              if (t === teamId) return;
              setSide(t);
              setDraft(null);
              setCustomize(false);
              setMessage("");
            }}
          >
            {teamFor(d, t)?.name}
          </Chip>
        ))}
      </View>
      <View style={styles.wrap}>
        <Button secondary onPress={() => setPitch(!pitch)}>
          {pitch ? "Show lineup list" : "Show pitch view"}
        </Button>
        {pitch && edit && !liveSwap && (
          <Button secondary onPress={() => setCustomize(!customize)}>
            {customize ? "Done arranging" : "Customize formation"}
          </Button>
        )}
      </View>
      {pitch && edit && !liveSwap && (
        <View style={{ gap: 7 }}>
          <Label>Formation presets</Label>
          <View style={styles.wrap}>
            {presets.map((option) => (
              <Chip
                key={option.name}
                selected={formation === option.name}
                onPress={() => applyPreset(option)}
              >
                {option.name}
              </Chip>
            ))}
          </View>
        </View>
      )}
      {pitch ? (
        <MatchLineupBoard
          key={`${id}:${teamId}`}
          tournament={d.tournament.id}
          team={teamId}
          teamName={teamFor(d, teamId)?.name ?? "Team"}
          formation={formation}
          playingStyle={playingStyle}
          starters={onPitch}
          bench={cards.filter((card) => card.role === "sub")}
          onSwap={edit || liveSwap ? swap : undefined}
          onPlace={arranging ? placePlayer : undefined}
        />
      ) : (
        <>
          <Label>
            {starters.length + Number(showUnnamedKeeper) + defaultSlots}{" "}
            starters · {selected.length - starters.length} substitutes
          </Label>
          {defaultSlots > 0 && (
            <Body muted>{defaultSlots} unnamed outfield starters</Body>
          )}
          {edit && !sideSize && !namedKeeper ? (
            <View style={styles.wrap}>
              <Chip
                selected={showUnnamedKeeper}
                onPress={() =>
                  setDraft({ ...lineup, unnamedGoalkeeper: !unnamedGoalkeeper })
                }
              >
                Unnamed goalkeeper
              </Chip>
              <Body muted>
                Select a registered GK as a starter to use their name.
              </Body>
            </View>
          ) : showUnnamedKeeper ? (
            <Body>Goalkeeper · starter</Body>
          ) : null}
          {edit && (
            <Body muted>
              Tap a player: starter → substitute → not selected. Tap Captain to
              nominate.
            </Body>
          )}
          {squad.map((p) => {
            const l = selected.find((x) => x.player_id === p.id);
            return (
              <View key={p.id} style={styles.row}>
                <Chip selected={Boolean(l)} onPress={() => edit && cycle(p.id)}>
                  {p.shirt_number ?? "–"} · {p.name}
                  {l ? " · " + l.role : ""}
                </Chip>
                {l && (
                  <Chip
                    selected={l.is_captain}
                    onPress={() =>
                      edit &&
                      setSelected(
                        selected.map((x) => ({
                          ...x,
                          is_captain: x.player_id === p.id,
                        })),
                      )
                    }
                  >
                    Captain
                  </Chip>
                )}
              </View>
            );
          })}
        </>
      )}
      {pitch && arranging && (
        <Card>
          <Body muted>
            Drag a starter to place them, or use the arrow keys on a selected
            card. The keeper stays inside the box.
          </Body>
          <Input
            label="Formation name"
            value={formation}
            maxLength={60}
            onChangeText={(name) => setDraft({ ...lineup, formation: name })}
          />
          <Input
            label="Playing style"
            value={playingStyle}
            maxLength={80}
            onChangeText={(style) =>
              setDraft({ ...lineup, playingStyle: style })
            }
          />
          <Button
            secondary
            disabled={starterCards.every((card) => card.position === "GK")}
            onPress={() => {
              const suggestion = suggestTactics(onPitch);
              if (suggestion)
                setDraft({
                  ...lineup,
                  formation: suggestion.formation,
                  playingStyle: suggestion.style,
                });
            }}
          >
            Suggest name and style
          </Button>
        </Card>
      )}
      {locked && !pitch && (
        <Body muted>
          Lineups are locked after events are logged. Substitutions update the
          on-pitch players.
        </Body>
      )}
      {edit && (
        <>
          <Button onPress={() => attempt(() => saveLineup(false))}>
            Confirm lineup
          </Button>
          <Button secondary onPress={() => attempt(() => saveLineup(true))}>
            Skip · use full squad
          </Button>
        </>
      )}
      {message !== "" && <Body>{message}</Body>}
    </Page>
  );
}
