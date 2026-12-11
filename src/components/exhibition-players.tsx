import { useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Body, Card, Input, Label } from "./ui";
import type { Player, Team, Tournament } from "../domain/types";
import { C, F } from "../lib/theme";
import { useSundayRoster } from "../lib/sunday-league";
import { supabase } from "../lib/supabase";
import { useApp, useData } from "../state/store";

export type Side = "home" | "away";
type RosterPlayer = Pick<
  Player,
  "id" | "name" | "position" | "shirt_number"
> & {
  club: string;
  source: "sunday" | "tournament";
};
const playerKey = (player: RosterPlayer) => `${player.source}:${player.id}`;
export type AssignedPlayer = RosterPlayer & { side: Side };

const control: CSSProperties = {
  font: `14px ${F.bold}`,
  minHeight: 44,
  padding: "6px 10px",
  borderRadius: 10,
  border: `1px solid ${C.border}`,
  background: C.surface,
  color: C.text,
};

export function ExhibitionPlayers({
  names,
  selected,
  onChange,
}: {
  names: Record<Side, string>;
  selected: AssignedPlayer[];
  onChange: (players: AssignedPlayer[]) => void;
}) {
  const data = useData();
  const user = useApp((state) => state.userId);
  const sundayRoster = useSundayRoster(user);
  const [source, setSource] = useState("");
  const [search, setSearch] = useState("");
  const [drag, setDrag] = useState<{
    name: string;
    x: number;
    y: number;
  } | null>(null);
  const gesture = useRef<{ id: number; x: number; y: number } | null>(null);
  const [message, setMessage] = useState("");
  const list = useQuery({
    queryKey: ["tournament-list"],
    enabled: Boolean(supabase),
    queryFn: async () => {
      const { data, error } = await supabase!
        .from("tournaments")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw Error(error.message);
      return data as Tournament[];
    },
  });
  const local = data.tournament.is_sunday_match ? "" : data.tournament.id;
  const tournaments = (list.data ?? []).filter((item) => !item.is_sunday_match);
  const sourceId =
    source ||
    (sundayRoster.data?.some((player) => player.active)
      ? "sunday"
      : local || tournaments[0]?.id || (user ? "sunday" : ""));
  const sunday = sourceId === "sunday";
  const remote = Boolean(supabase && sourceId && !sunday && sourceId !== local);
  const roster = useQuery({
    queryKey: ["exhibition-roster", sourceId],
    enabled: remote,
    queryFn: async () => {
      const { data, error } = await supabase!
        .from("players")
        .select("*, teams!inner(name,tournament_id)")
        .eq("teams.tournament_id", sourceId)
        .order("sort_order");
      if (error) throw Error(error.message);
      return (data as (Player & { teams: Pick<Team, "name"> })[]).map(
        ({ teams, id, name, position, shirt_number }) => ({
          id,
          name,
          position,
          shirt_number,
          club: teams.name,
        }),
      );
    },
  });
  const players: RosterPlayer[] = sunday
    ? (sundayRoster.data ?? [])
        .filter((player) => player.active)
        .map(({ id, name, position, shirt_number }) => ({
          id,
          name,
          position,
          shirt_number,
          club: "Sunday League",
          source: "sunday",
        }))
    : remote
      ? (roster.data ?? []).map((player) => ({
          ...player,
          source: "tournament",
        }))
      : local
        ? data.players.map(({ id, name, position, shirt_number, team_id }) => ({
            id,
            name,
            position,
            shirt_number,
            source: "tournament",
            club: data.teams.find((team) => team.id === team_id)?.name ?? "",
          }))
        : [];
  const term = search.trim().toLocaleLowerCase();
  const matches = players.filter(({ name, club }) =>
    `${name} ${club}`.toLocaleLowerCase().includes(term),
  );

  function assign(player: RosterPlayer, side: Side) {
    if (
      !selected.some(
        (item) => playerKey(item) === playerKey(player) && item.side === side,
      )
    ) {
      onChange([
        ...selected.filter((item) => playerKey(item) !== playerKey(player)),
        { ...player, side },
      ]);
      setMessage(`${player.name} added to ${names[side]}.`);
    }
  }

  function move(event: PointerEvent<HTMLButtonElement>, player: RosterPlayer) {
    const start = gesture.current;
    if (start?.id !== event.pointerId) return;
    if (
      Math.hypot(event.clientX - start.x, event.clientY - start.y) < 6 &&
      !drag
    )
      return;
    setDrag({ name: player.name, x: event.clientX, y: event.clientY });
  }

  function drop(event: PointerEvent<HTMLButtonElement>, player: RosterPlayer) {
    const start = gesture.current;
    gesture.current = null;
    setDrag(null);
    if (
      start?.id !== event.pointerId ||
      Math.hypot(event.clientX - start.x, event.clientY - start.y) < 6
    )
      return;
    const side = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest("[data-exhibition-side]")
      ?.getAttribute("data-exhibition-side");
    if (side === "home" || side === "away") assign(player, side);
  }

  return (
    <Card>
      <Label>Registered players</Label>
      {(user || tournaments.some((item) => item.id !== local)) && (
        <select
          aria-label="Roster source"
          style={control}
          value={sourceId}
          onChange={(event) => setSource(event.currentTarget.value)}
        >
          {user && <option value="sunday">Sunday League roster</option>}
          {local && !tournaments.some((item) => item.id === local) && (
            <option value={local}>{data.tournament.name}</option>
          )}
          {tournaments.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      )}
      <Input
        label="Search registered players"
        value={search}
        onChangeText={setSearch}
        placeholder="Player or team name"
        maxLength={80}
      />
      <Body muted>Drag a player to a side, or tap Home or Away.</Body>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
          position: "relative",
          gap: 8,
          padding: 5,
          border: "1px solid #709680",
          borderRadius: 12,
          background:
            "repeating-linear-gradient(90deg, #214633 0 12.5%, #1b3b2d 12.5% 25%)",
          fontFamily: F.body,
        }}
      >
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            top: 0,
            bottom: 0,
            left: "50%",
            borderLeft: "1px solid #709680",
            pointerEvents: "none",
          }}
        />
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            top: "50%",
            left: "50%",
            width: 32,
            height: 32,
            transform: "translate(-50%, -50%)",
            border: "1px solid #709680",
            borderRadius: "50%",
            pointerEvents: "none",
          }}
        />
        {(["home", "away"] as const).map((side) => (
          <section
            key={side}
            data-exhibition-side={side}
            aria-label={`${side} player assignments`}
            style={{
              border: `1px ${drag ? "solid" : "dashed"} ${drag ? C.lime : C.muted}`,
              position: "relative",
              background: drag ? "#1c2a2455" : "#1b3b2d77",
              minHeight: 56,
              borderRadius: 12,
              padding: 8,
              overflowWrap: "anywhere",
            }}
          >
            <strong>{names[side]}</strong>
            {selected
              .filter((player) => player.side === side)
              .map((player) => (
                <div
                  key={playerKey(player)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 4,
                  }}
                >
                  <span>{player.name}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${player.name} from ${names[side]}`}
                    style={control}
                    onClick={() =>
                      onChange(
                        selected.filter(
                          (item) => playerKey(item) !== playerKey(player),
                        ),
                      )
                    }
                  >
                    ×
                  </button>
                </div>
              ))}
          </section>
        ))}
      </div>
      {(
        sunday
          ? sundayRoster.isError
          : roster.isError || (list.isError && !local)
      ) ? (
        <Body muted>
          Could not load rosters. You can still enter player names below.
        </Body>
      ) : (sunday && sundayRoster.isPending) || (remote && roster.isPending) ? (
        <Body muted>Loading registered players…</Body>
      ) : !matches.length ? (
        <Body muted>
          {term
            ? "No matching players."
            : sunday
              ? "Add regular players in Sunday League."
              : "No registered players in this roster."}
        </Body>
      ) : (
        <div
          style={{ display: "grid", gap: 6, maxHeight: 255, overflowY: "auto" }}
        >
          {matches.slice(0, 12).map((player) => (
            <div
              key={playerKey(player)}
              style={{ display: "flex", alignItems: "stretch", gap: 4 }}
            >
              <button
                type="button"
                aria-label={`Drag ${player.name} to a side`}
                tabIndex={-1}
                style={{
                  ...control,
                  flex: 1,
                  minWidth: 0,
                  textAlign: "left",
                  overflowWrap: "anywhere",
                  touchAction: "none",
                  cursor: "grab",
                }}
                onPointerDown={(event) => {
                  if (!event.isPrimary || event.button !== 0) return;
                  gesture.current = {
                    id: event.pointerId,
                    x: event.clientX,
                    y: event.clientY,
                  };
                  event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerMove={(event) => move(event, player)}
                onPointerUp={(event) => drop(event, player)}
                onPointerCancel={() => {
                  gesture.current = null;
                  setDrag(null);
                }}
              >
                {player.name}
                <span
                  style={{ color: C.muted, display: "block", fontSize: 12 }}
                >
                  {[
                    player.club,
                    player.position,
                    player.shirt_number === null
                      ? ""
                      : `#${player.shirt_number}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </button>
              {(["home", "away"] as const).map((side) => (
                <button
                  key={side}
                  type="button"
                  style={control}
                  aria-label={`Add ${player.name} to ${side}`}
                  aria-pressed={selected.some(
                    (item) =>
                      playerKey(item) === playerKey(player) &&
                      item.side === side,
                  )}
                  onClick={() => assign(player, side)}
                >
                  {side === "home" ? "Home" : "Away"}
                </button>
              ))}
            </div>
          ))}
          {matches.length > 12 && <Body muted>Search to narrow the list.</Body>}
        </div>
      )}
      <div aria-live="polite" style={{ minHeight: 1 }}>
        {message && <Body>{message}</Body>}
      </div>
      {drag && (
        <div
          aria-hidden="true"
          style={{
            ...control,
            position: "fixed",
            pointerEvents: "none",
            left: drag.x,
            top: drag.y,
            transform: "translate(-50%, -115%)",
            zIndex: 50,
          }}
        >
          {drag.name}
        </div>
      )}
    </Card>
  );
}
