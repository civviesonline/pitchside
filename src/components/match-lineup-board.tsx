import {
  memo,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from "react";
import type { Position } from "../domain/types";
import {
  constrainPitchPoint,
  pitchRole,
  positionLineup,
  type PitchPoint,
} from "../domain/tactics";
import { C, F } from "../lib/theme";
import { mediaUrl, useTeamPortraits } from "../lib/media";
import { PlayerPortrait } from "./player-portrait";

export type LineupCard = {
  id: string;
  name: string;
  position: Position;
  number: number | null;
  captain?: boolean;
  point?: PitchPoint;
};

const keyboardMoves: Record<string, PitchPoint> = {
  ArrowLeft: { x: -3, y: 0 },
  ArrowRight: { x: 3, y: 0 },
  ArrowUp: { x: 0, y: -3 },
  ArrowDown: { x: 0, y: 3 },
};
const playerRow: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  justifyContent: "center",
  gap: 5,
  position: "relative",
};
const frame: CSSProperties = {
  display: "grid",
  boxSizing: "border-box",
  gap: 10,
  padding: 10,
  border: "1px solid #334940",
  borderRadius: 20,
  background: "#101b18",
  fontFamily: F.body,
  color: C.text,
  maxWidth: 600,
  width: "100%",
  alignSelf: "center",
};
const pitchMarking: CSSProperties = {
  position: "absolute",
  boxSizing: "border-box",
  border: "1px solid #bdd4ae65",
  pointerEvents: "none",
};

function playerStyle(
  active: boolean,
  interactive: boolean,
  width = "76px",
): CSSProperties {
  return {
    boxSizing: "border-box",
    width,
    minHeight: 52,
    padding: 0,
    display: "block",
    flex: "0 0 auto",
    overflow: "hidden",
    border: "1px solid " + (active ? C.lime : "#799d88"),
    borderRadius: 8,
    background: active ? "#334b22" : "#11231b",
    color: C.text,
    boxShadow: active ? `0 0 0 2px ${C.lime}` : "0 3px 9px #07141080",
    cursor: interactive ? "pointer" : "default",
    fontFamily: F.body,
    lineHeight: 1.12,
    userSelect: "none",
  };
}

const PlayerLabel = memo(function PlayerLabel({
  player,
  portrait,
  compact = false,
}: {
  player: LineupCard;
  portrait?: string;
  compact?: boolean;
}) {
  return (
    <>
      <div style={{ position: "relative" }}>
        <PlayerPortrait
          src={portrait}
          label={portrait ? `${player.name} portrait` : undefined}
          style={{
            aspectRatio: "1.24",
            minHeight: 32,
            maxHeight: compact ? 46 : 59,
          }}
        />
        <span
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: 0,
            pointerEvents: "none",
            background:
              "linear-gradient(155deg, #10201988, transparent 43%, transparent 65%, #0b181469)",
          }}
        />
        <span
          style={{
            position: "absolute",
            top: 3,
            left: 3,
            padding: "2px 3px",
            borderRadius: 3,
            background: "#091b15dd",
            color: C.lime,
            fontFamily: F.bold,
            fontSize: 10,
          }}
        >
          {pitchRole(player.position, player.point)}
        </span>
        {player.number !== null && (
          <span
            style={{
              position: "absolute",
              right: 3,
              bottom: 3,
              padding: "2px 3px",
              borderRadius: 3,
              background: "#091b15dd",
              color: C.text,
              fontFamily: F.bold,
              fontSize: 8,
            }}
          >
            {player.number}
          </span>
        )}
        {player.captain && (
          <span
            style={{
              position: "absolute",
              top: 3,
              right: 3,
              padding: "2px 3px",
              borderRadius: 3,
              background: C.lime,
              color: C.bg,
              fontSize: 9,
              fontFamily: F.bold,
            }}
          >
            C
          </span>
        )}
      </div>
      <span
        title={player.name}
        style={{
          display: "block",
          padding: "5px 3px",
          borderTop: "1px solid #afd0a62a",
          textAlign: "center",
          fontSize: 10,
          fontFamily: F.bold,
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
      >
        {player.name}
      </span>
    </>
  );
});

export function MatchLineupBoard({
  tournament,
  team,
  teamName,
  formation,
  playingStyle,
  starters,
  bench,
  onSwap,
  onPlace,
}: {
  tournament: string;
  team: string;
  teamName: string;
  formation: string;
  playingStyle: string;
  starters: LineupCard[];
  bench: LineupCard[];
  onSwap?: (incoming: string, outgoing: string) => void;
  onPlace?: (player: string, point: PitchPoint) => void;
}) {
  const { data: portraits } = useTeamPortraits(tournament, team);
  const portraitUrls = useMemo(
    () =>
      new Map(
        portraits?.map((portrait) => [portrait.player_id, mediaUrl(portrait)]),
      ),
    [portraits],
  );
  const [picked, setPicked] = useState("");
  const pitch = useRef<HTMLDivElement>(null);
  const positioned = useMemo(() => positionLineup(starters), [starters]);
  const countsByDepth = new Map<number, number>();
  for (const player of positioned) {
    const depth = Math.round(player.point.y / 5);
    countsByDepth.set(depth, (countsByDepth.get(depth) ?? 0) + 1);
  }
  const largestRow = Math.max(1, ...countsByDepth.values());
  const fourRows = /^\d+-\d+-\d+-\d+$/.test(formation);
  const starterWidth = `clamp(32px, ${Math.min(21, 92 / (largestRow + 1))}%, 79px)`;
  const [drag, setDrag] = useState<{
    player: LineupCard;
    x: number;
    y: number;
    target?: string;
    point?: PitchPoint;
  }>();
  const pointer = useRef<
    | {
        id: number;
        x: number;
        y: number;
        player: LineupCard;
        moving: boolean;
        fromPitch: boolean;
      }
    | undefined
  >(undefined);
  const suppressClick = useRef(false);
  const active = Boolean(
    onSwap && bench.length && starters.some((player) => player.id),
  );
  const selected = active && bench.find((player) => player.id === picked);

  function targetAt(x: number, y: number) {
    return document
      .elementFromPoint(x, y)
      ?.closest<HTMLElement>("[data-lineup-starter]")?.dataset.lineupStarter;
  }

  function pitchPoint(x: number, y: number, position: Position) {
    const bounds = pitch.current?.getBoundingClientRect();
    if (!bounds?.width || !bounds.height) return;
    return constrainPitchPoint(
      {
        x: (100 * (x - bounds.left)) / bounds.width,
        y: (100 * (y - bounds.top)) / bounds.height,
      },
      position,
    );
  }

  function start(
    event: PointerEvent<HTMLButtonElement>,
    player: LineupCard,
    fromPitch = false,
  ) {
    if (
      (fromPitch ? !onPlace : !active) ||
      event.button !== 0 ||
      !event.isPrimary
    )
      return;
    suppressClick.current = false;
    pointer.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      player,
      moving: false,
      fromPitch,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function move(event: PointerEvent<HTMLButtonElement>) {
    const gesture = pointer.current;
    if (!gesture || gesture.id !== event.pointerId) return;
    const { clientX: x, clientY: y } = event;
    if (!gesture.moving && Math.hypot(x - gesture.x, y - gesture.y) < 7) return;
    gesture.moving = true;
    setPicked("");
    setDrag({
      player: gesture.player,
      x,
      y,
      target: gesture.fromPitch ? undefined : targetAt(x, y),
      point: gesture.fromPitch
        ? pitchPoint(x, y, gesture.player.position)
        : undefined,
    });
  }

  function end(event: PointerEvent<HTMLButtonElement>, cancelled = false) {
    const gesture = pointer.current;
    if (!gesture || gesture.id !== event.pointerId) return;
    pointer.current = undefined;
    setDrag(undefined);
    if (!gesture.moving) return;
    suppressClick.current = true;
    if (cancelled) return;
    if (gesture.fromPitch) {
      const point = pitchPoint(
        event.clientX,
        event.clientY,
        gesture.player.position,
      );
      if (point) onPlace?.(gesture.player.id, point);
      return;
    }
    const outgoing = targetAt(event.clientX, event.clientY);
    if (outgoing) onSwap?.(gesture.player.id, outgoing);
  }

  return (
    <section style={frame} aria-label="Lineup board">
      <header
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 6,
          padding: "0 3px",
        }}
      >
        <div style={{ display: "grid", minWidth: 0, gap: 2 }}>
          <span
            style={{
              color: C.muted,
              fontSize: 10,
              fontFamily: F.bold,
              textTransform: "uppercase",
              letterSpacing: 1,
            }}
          >
            Starting lineup · {starters.length}
          </span>
          <strong
            style={{
              fontFamily: F.display,
              fontSize: 17,
              overflowWrap: "anywhere",
            }}
          >
            {teamName}
          </strong>
        </div>
        <span
          style={{
            flex: "0 0 auto",
            maxWidth: "45%",
            overflowWrap: "anywhere",
            color: C.lime,
            background: "#1b3227",
            padding: "4px 7px",
            borderRadius: 5,
            fontSize: 11,
            fontFamily: F.bold,
          }}
        >
          {formation}
        </span>
      </header>
      {playingStyle && (
        <span style={{ color: C.muted, fontSize: 12, paddingInline: 3 }}>
          {playingStyle}
        </span>
      )}
      <div
        ref={pitch}
        aria-label="Starting lineup on the pitch"
        style={{
          height: fourRows
            ? "clamp(410px, 116vw, 535px)"
            : "clamp(330px, 93vw, 468px)",
          border: "1px solid #597b66",
          borderRadius: 13,
          position: "relative",
          boxShadow: "inset 0 0 26px #06170c9e",
          background:
            "radial-gradient(ellipse at 50% 34%, #567a366b, transparent 72%), repeating-linear-gradient(0deg, #1c4a32 0 12.5%, #204f35 12.5% 25%)",
        }}
      >
        <div
          aria-hidden="true"
          style={{ ...pitchMarking, inset: 8, borderRadius: 11 }}
        />
        <div
          aria-hidden="true"
          style={{
            ...pitchMarking,
            top: "50%",
            left: 8,
            right: 8,
            borderWidth: "1px 0 0",
          }}
        />
        <div
          aria-hidden="true"
          style={{
            ...pitchMarking,
            top: "50%",
            left: "50%",
            width: 64,
            height: 64,
            borderRadius: 50,
            transform: "translate(-50%,-50%)",
          }}
        />
        <div
          aria-hidden="true"
          style={{
            ...pitchMarking,
            top: "76%",
            bottom: 8,
            left: "25%",
            right: "25%",
            borderBottom: 0,
          }}
        />
        <div
          aria-hidden="true"
          style={{
            ...pitchMarking,
            top: 8,
            left: "25%",
            right: "25%",
            height: 38,
            borderTop: 0,
          }}
        />
        <div
          aria-hidden="true"
          style={{
            ...pitchMarking,
            top: "50%",
            left: "50%",
            width: 4,
            height: 4,
            border: 0,
            borderRadius: "50%",
            backgroundColor: "#bdd4ae99",
            transform: "translate(-50%,-50%)",
          }}
        />
        {positioned.map((player) => {
          const point =
            drag?.player.id === player.id && drag.point
              ? drag.point
              : player.point;
          const anchor: CSSProperties = {
            position: "absolute",
            left: `clamp(calc(${starterWidth} / 2), ${point.x}%, calc(100% - ${starterWidth} / 2))`,
            top: `clamp(42px, ${point.y}%, calc(100% - 42px))`,
            transform: "translate(-50%,-50%)",
            zIndex: drag?.player.id === player.id && drag.point ? 2 : 1,
          };
          return (active || onPlace) && player.id ? (
            <button
              key={player.id}
              type="button"
              data-lineup-starter={active ? player.id : undefined}
              data-pitch-x={point.x}
              data-pitch-y={point.y}
              data-position={pitchRole(player.position, point)}
              aria-label={`On pitch: ${player.name}`}
              style={{
                ...playerStyle(
                  drag?.target === player.id ||
                    Boolean(drag?.point && drag.player.id === player.id),
                  true,
                  starterWidth,
                ),
                ...anchor,
                touchAction: onPlace ? "none" : "auto",
                cursor: onPlace ? "grab" : "pointer",
              }}
              onPointerDown={(event) => start(event, player, true)}
              onPointerMove={move}
              onPointerUp={end}
              onPointerCancel={(event) => end(event, true)}
              onLostPointerCapture={(event) => end(event, true)}
              onKeyDown={(event) => {
                const step = keyboardMoves[event.key];
                if (!onPlace || !step) return;
                event.preventDefault();
                onPlace(
                  player.id,
                  constrainPitchPoint(
                    { x: player.point.x + step.x, y: player.point.y + step.y },
                    player.position,
                  ),
                );
              }}
              onClick={(event) => {
                if (suppressClick.current && event.detail > 0) {
                  suppressClick.current = false;
                  return;
                }
                if (!selected) return;
                onSwap?.(selected.id, player.id);
                setPicked("");
              }}
            >
              <PlayerLabel
                player={player}
                portrait={portraitUrls.get(player.id)}
                compact={fourRows}
              />
            </button>
          ) : (
            <div
              key={player.id || player.name}
              aria-label={`On pitch: ${player.name}`}
              data-pitch-x={point.x}
              data-pitch-y={point.y}
              data-position={pitchRole(player.position, point)}
              style={{
                ...playerStyle(false, false, starterWidth),
                ...anchor,
              }}
            >
              <PlayerLabel
                player={player}
                portrait={portraitUrls.get(player.id)}
                compact={fourRows}
              />
            </div>
          );
        })}
        {starters.length === 0 && (
          <div
            style={{
              ...pitchMarking,
              inset: "40% 15%",
              border: 0,
              textAlign: "center",
            }}
          >
            Starting lineup pending
          </div>
        )}
      </div>
      <div
        style={{
          display: "grid",
          gap: 8,
          padding: "10px 8px",
          borderRadius: 12,
          backgroundColor: "#17251e",
          border: `1px solid ${C.border}`,
        }}
      >
        <strong style={{ fontFamily: F.bold, fontSize: 13 }}>
          Bench · {bench.length}
        </strong>
        {bench.length > 0 && (
          <div style={{ ...playerRow, justifyContent: "start" }}>
            {bench.map((player) =>
              active ? (
                <button
                  key={player.id}
                  type="button"
                  aria-label={`On bench: ${player.name}`}
                  aria-pressed={picked === player.id}
                  style={{
                    ...playerStyle(picked === player.id, true),
                    touchAction: "none",
                    cursor: "grab",
                  }}
                  onPointerDown={(event) => start(event, player)}
                  onPointerMove={move}
                  onPointerUp={end}
                  onPointerCancel={(event) => end(event, true)}
                  onLostPointerCapture={(event) => end(event, true)}
                  onClick={(event) => {
                    if (suppressClick.current && event.detail > 0) {
                      suppressClick.current = false;
                      return;
                    }
                    setPicked((value) =>
                      value === player.id ? "" : player.id,
                    );
                  }}
                >
                  <PlayerLabel
                    player={player}
                    portrait={portraitUrls.get(player.id)}
                  />
                </button>
              ) : (
                <div
                  key={player.id}
                  aria-label={`On bench: ${player.name}`}
                  style={playerStyle(false, false)}
                >
                  <PlayerLabel
                    player={player}
                    portrait={portraitUrls.get(player.id)}
                  />
                </div>
              ),
            )}
          </div>
        )}
        {active && (
          <small role="status" style={{ color: C.muted }}>
            {selected
              ? `Select the starter ${selected.name} will replace.`
              : "Drag a substitute onto a starter, or tap both players."}
          </small>
        )}
      </div>
      {drag && !drag.point && (
        <div
          aria-hidden="true"
          style={{
            ...playerStyle(true, false),
            position: "fixed",
            top: drag.y,
            left: drag.x,
            transform: "translate(-50%, -50%)",
            zIndex: 1000,
            pointerEvents: "none",
            opacity: 0.92,
          }}
        >
          <PlayerLabel
            player={drag.player}
            portrait={portraitUrls.get(drag.player.id)}
          />
        </div>
      )}
    </section>
  );
}
