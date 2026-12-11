import { useRef, useState } from "react";
import { Image, View } from "react-native";
import { useApp } from "../state/store";
import { confirm } from "../lib/actions";
import { queryClient } from "../lib/query";
import { registrationRpc } from "../lib/registration";
import { C } from "../lib/theme";
import {
  mediaBatchSize,
  mediaUrl,
  removeMedia,
  uploadMedia,
  useMedia,
  type MediaItem,
  type MediaKind,
} from "../lib/media";
import { Body, Button, Card, Label, styles } from "./ui";
import { PlayerPortrait } from "./player-portrait";

function useMediaEditor(tournament: string) {
  return useApp(
    (s) =>
      s.ready &&
      s.mode === "cloud" &&
      s.role === "admin" &&
      s.base.tournament.id === tournament,
  );
}

function MediaControls({
  tournament,
  kind,
  entity,
  ready,
  current,
  removeRegistered,
  onUploaded,
}: {
  tournament: string;
  kind: MediaKind;
  entity: string;
  ready: boolean;
  current?: MediaItem;
  removeRegistered?: () => Promise<void>;
  onUploaded?: (path: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const working = useRef(false);
  const online = useApp((s) => s.online);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const multiple = kind === "match";
  const name =
    kind === "crest" ? "crest" : kind === "player" ? "portrait" : "photo";
  const queryKey = ["media", tournament, kind];

  async function processFiles(files: File[]) {
    if (working.current || !files.length) return;
    if (files.length > mediaBatchSize) {
      setMessage(`Choose up to ${mediaBatchSize} photos at a time.`);
      return;
    }
    working.current = true;
    setBusy(true);
    let uploaded = 0;
    let lastPath: string | undefined;
    const failures: string[] = [];
    try {
      for (const [index, file] of files.entries()) {
        setMessage(`Uploading ${index + 1} of ${files.length}…`);
        try {
          lastPath = await uploadMedia(tournament, kind, entity, file);
          uploaded++;
        } catch (error) {
          failures.push(
            error instanceof Error ? error.message : "Upload failed.",
          );
        }
      }
      if (lastPath) {
        await queryClient.invalidateQueries({ queryKey });
        onUploaded?.(lastPath);
      }
      if (failures.length)
        setMessage(`${uploaded} of ${files.length} uploaded. ${failures[0]}`);
      else
        setMessage(
          multiple
            ? `${uploaded} ${uploaded === 1 ? "photo" : "photos"} uploaded.`
            : `${kind === "crest" ? "Crest" : "Portrait"} saved.`,
        );
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: 8 }}>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple={multiple}
        hidden
        tabIndex={-1}
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          void processFiles(files);
        }}
      />
      <View style={styles.wrap}>
        <Button
          secondary
          disabled={!ready || !online || busy}
          onPress={() => input.current?.click()}
        >
          {multiple
            ? "Upload match photos"
            : `${current || removeRegistered ? "Replace" : kind === "player" ? "Add" : "Upload"} ${name}`}
        </Button>
        {(current || removeRegistered) && (
          <Button
            secondary
            danger
            disabled={!ready || !online || busy}
            onPress={() =>
              confirm(
                `Remove ${name}?`,
                "This image will be removed from Pitchside.",
                async () => {
                  if (working.current) return;
                  working.current = true;
                  setBusy(true);
                  try {
                    if (current) await removeMedia(current.path);
                    else await removeRegistered?.();
                    await queryClient.invalidateQueries({ queryKey });
                    setMessage("Image removed.");
                  } finally {
                    working.current = false;
                    setBusy(false);
                  }
                },
              )
            }
          >
            {`Remove ${name}`}
          </Button>
        )}
      </View>
      <View accessibilityLiveRegion="polite">
        {!online ? (
          <Body muted>Reconnect to manage images.</Body>
        ) : !ready ? (
          <Body muted>Images are currently unavailable.</Body>
        ) : message ? (
          <Body muted>{message}</Body>
        ) : null}
      </View>
    </View>
  );
}

export function TeamCrestControls({
  tournament,
  team,
  registered,
}: {
  tournament: string;
  team: string;
  registered?: boolean;
}) {
  const editor = useMediaEditor(tournament);
  const media = useMedia(tournament, "crest");
  if (!editor) return null;
  const path = `${tournament}/crest/${team}/crest.png`;
  return (
    <MediaControls
      tournament={tournament}
      kind="crest"
      entity={team}
      ready={media.isSuccess}
      current={media.data?.find((item) => item.path === path)}
      removeRegistered={
        registered
          ? async () => {
              await registrationRpc("remove_registration_crest", {
                p_tournament: tournament,
                p_team: team,
              });
              await queryClient.invalidateQueries({
                queryKey: ["snapshot", tournament],
              });
              await queryClient.invalidateQueries({
                queryKey: ["registered-crest", team],
              });
            }
          : undefined
      }
    />
  );
}

export function PlayerPhoto({
  tournament,
  player,
  name,
}: {
  tournament: string;
  player: string;
  name: string;
}) {
  const editor = useMediaEditor(tournament);
  const media = useMedia(tournament, "player", player);
  const item = media.data?.[0];
  return (
    <Card>
      <View style={styles.row}>
        <PlayerPortrait
          src={item ? mediaUrl(item) : undefined}
          label={`${name} portrait`}
          placeholderSize={42}
          style={{
            width: 98,
            height: 110,
            borderRadius: 14,
            flexShrink: 0,
          }}
        />
        <View style={{ flex: 1, gap: 5 }}>
          <Label>Player portrait</Label>
          {editor && (
            <Body muted>Shown on the public profile and lineup cards.</Body>
          )}
        </View>
      </View>
      {editor && (
        <MediaControls
          tournament={tournament}
          kind="player"
          entity={player}
          ready={media.isSuccess}
          current={item}
        />
      )}
    </Card>
  );
}

export function MatchGallery({
  tournament,
  match,
  live = false,
}: {
  tournament: string;
  match: string;
  live?: boolean;
}) {
  const editor = useMediaEditor(tournament);
  const media = useMedia(tournament, "match", match, live);
  const [selectedPath, setSelectedPath] = useState<string>();
  const touch = useRef<{ x: number; y: number } | null>(null);
  const photos = media.data ?? [];
  const index = Math.max(
    0,
    photos.findIndex((photo) => photo.path === selectedPath),
  );
  const photo = photos[index];
  if (!photo && !editor)
    return live ? (
      <Body muted>
        {media.isPending && media.fetchStatus === "fetching"
          ? "Loading match photos…"
          : "No match photos yet."}
      </Body>
    ) : null;
  const go = (delta: number) => {
    const next = photos[index + delta];
    if (next) setSelectedPath(next.path);
  };
  return (
    <Card>
      <View style={{ ...styles.row, justifyContent: "space-between" }}>
        <Label>{live ? "Photo gallery" : "Match photos"}</Label>
        {photo && (
          <View accessibilityLiveRegion="polite">
            <Body muted>
              {index + 1} / {photos.length}
            </Body>
          </View>
        )}
      </View>
      {photo && (
        <div
          style={{ touchAction: "pan-y pinch-zoom" }}
          onPointerDown={(event) => {
            if (event.pointerType !== "touch" || !event.isPrimary) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            touch.current = {
              x: event.clientX,
              y: event.clientY,
            };
          }}
          onPointerUp={(event) => {
            if (!event.isPrimary) return;
            const start = touch.current;
            touch.current = null;
            if (!start) return;
            const x = event.clientX - start.x;
            const y = event.clientY - start.y;
            if (Math.abs(x) > 45 && Math.abs(x) > Math.abs(y) * 1.4)
              go(x < 0 ? 1 : -1);
          }}
          onPointerCancel={() => {
            touch.current = null;
          }}
        >
          <Image
            key={photo.path}
            source={{ uri: mediaUrl(photo) }}
            accessibilityLabel={`Match photo ${index + 1} of ${photos.length}`}
            resizeMode="contain"
            style={{
              width: "100%",
              aspectRatio: 4 / 3,
              backgroundColor: C.bg,
              borderRadius: 12,
            }}
          />
        </div>
      )}
      {photos.length > 1 && (
        <View style={styles.row}>
          <Button
            secondary
            style={{ flex: 1 }}
            disabled={index === 0}
            label="Previous photo"
            onPress={() => go(-1)}
          >
            Previous
          </Button>
          <Button
            secondary
            style={{ flex: 1 }}
            disabled={index === photos.length - 1}
            label="Next photo"
            onPress={() => go(1)}
          >
            Next
          </Button>
        </View>
      )}
      {editor && (
        <>
          {!photo && media.isSuccess && (
            <Body muted>
              Add up to {mediaBatchSize} images at once. They appear in the
              match gallery and can be included in the match report PDF.
            </Body>
          )}
          <MediaControls
            tournament={tournament}
            kind="match"
            entity={match}
            ready={media.isSuccess}
            current={photo}
            onUploaded={setSelectedPath}
          />
        </>
      )}
    </Card>
  );
}
