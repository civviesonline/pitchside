import { useRef, useState } from "react";
import { router } from "expo-router";
import { View } from "react-native";
import {
  Back,
  Body,
  Button,
  Card,
  Chip,
  Input,
  Label,
  Page,
  Sheet,
  Title,
  styles,
} from "../src/components/ui";
import { SundayDues } from "../src/components/sunday-dues";
import {
  normalizeWhatsAppPhone,
  validWhatsAppPhone,
  type SundayLeaguePlayer,
} from "../src/domain/sunday-league";
import type { Position } from "../src/domain/types";
import { confirm } from "../src/lib/actions";
import {
  saveSundayLeaguePlayer,
  useSundayRoster,
} from "../src/lib/sunday-league";
import { C } from "../src/lib/theme";
import { newId, useApp } from "../src/state/store";

export default function SundayLeague() {
  const user = useApp((s) => s.userId);
  const ready = useApp((s) => s.ready);
  const mode = useApp((s) => s.mode);
  return (
    <Page>
      <Back label="Exhibition" />
      <Title>Sunday League</Title>
      {!ready ? (
        <Body muted>Loading Pitchside…</Body>
      ) : user ? (
        <LeagueWorkspace key={user} owner={user} />
      ) : mode === "demo" ? (
        <Body muted>
          Open the connected Pitchside app to manage a Sunday League roster and
          dues.
        </Body>
      ) : (
        <Card>
          <Body>Sign in to manage your private roster and monthly dues.</Body>
          <Button onPress={() => router.push("/settings")}>Sign in</Button>
        </Card>
      )}
    </Page>
  );
}

function LeagueWorkspace({ owner }: { owner: string }) {
  const online = useApp((s) => s.online);
  const roster = useSundayRoster(owner);
  const [tab, setTab] = useState<"roster" | "dues">("roster");
  const [editing, setEditing] = useState<SundayLeaguePlayer | "new">();
  const [showArchived, setShowArchived] = useState(false);
  const [search, setSearch] = useState("");
  const players = roster.data ?? [];
  const active = players.filter((player) => player.active);
  const filtered = (showArchived ? players : active).filter((player) =>
    player.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  );
  return (
    <>
      <View style={styles.wrap}>
        <Chip selected={tab === "roster"} onPress={() => setTab("roster")}>
          Registered players
        </Chip>
        <Chip selected={tab === "dues"} onPress={() => setTab("dues")}>
          Monthly dues
        </Chip>
      </View>
      {!online && (
        <Body muted>Reconnect to save roster changes or confirm payments.</Body>
      )}
      {roster.isError ? (
        <Card>
          <Body>Could not load your Sunday League roster.</Body>
          <Button
            secondary
            disabled={!online}
            onPress={() => void roster.refetch()}
          >
            Try again
          </Button>
        </Card>
      ) : roster.isPending ? (
        <Body muted>Loading registered players…</Body>
      ) : tab === "dues" ? (
        <SundayDues owner={owner} players={players} online={online} />
      ) : (
        <>
          <Card>
            <Label>
              {active.length} registered{" "}
              {active.length === 1 ? "player" : "players"}
            </Label>
            <Body muted>
              Your active roster appears in Exhibition setup under Sunday League
              roster.
            </Body>
            <Button disabled={!online} onPress={() => setEditing("new")}>
              Add player
            </Button>
            {players.length > 0 && (
              <Input
                label="Find a player"
                value={search}
                onChangeText={setSearch}
                maxLength={80}
              />
            )}
            {players.some((player) => !player.active) && (
              <Chip
                selected={showArchived}
                onPress={() => setShowArchived(!showArchived)}
              >
                Show archived
              </Chip>
            )}
          </Card>
          {filtered.length === 0 && players.length > 0 && (
            <Body muted>No players to show.</Body>
          )}
          {filtered.map((player) => (
            <Card key={player.id}>
              <Label color={player.active ? C.lime : C.muted}>
                {player.active ? "Available for exhibition" : "Archived"}
              </Label>
              <Body>{player.name}</Body>
              <Body muted>
                {[
                  player.position,
                  player.shirt_number !== null
                    ? `#${player.shirt_number}`
                    : null,
                  player.whatsapp_phone ?? "WhatsApp number missing",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </Body>
              <Button
                secondary
                disabled={!online}
                label={`Edit ${player.name}`}
                onPress={() => setEditing(player)}
              >
                Edit profile
              </Button>
            </Card>
          ))}
          {editing && (
            <PlayerForm
              key={editing === "new" ? "new" : editing.id}
              owner={owner}
              player={editing === "new" ? undefined : editing}
              online={online}
              close={() => setEditing(undefined)}
            />
          )}
        </>
      )}
    </>
  );
}

function PlayerForm({
  owner,
  player,
  online,
  close,
}: {
  owner: string;
  player?: SundayLeaguePlayer;
  online: boolean;
  close: () => void;
}) {
  const [name, setName] = useState(player?.name ?? "");
  const [phone, setPhone] = useState(player?.whatsapp_phone ?? "");
  const [number, setNumber] = useState(player?.shirt_number?.toString() ?? "");
  const [position, setPosition] = useState<Position | null>(
    player?.position ?? null,
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const request = useRef<string | null>(null);
  const sending = useRef(false);
  async function save(active = player?.active ?? true) {
    if (sending.current || !online) return;
    const whatsapp = normalizeWhatsAppPhone(phone);
    if (
      !name.trim() ||
      (whatsapp && !validWhatsAppPhone(whatsapp)) ||
      (number !== "" && !/^\d{1,2}$/.test(number))
    ) {
      setMessage(
        "Enter a name, a shirt number from 0 to 99 if needed, and a complete WhatsApp number if available.",
      );
      return;
    }
    sending.current = true;
    setBusy(true);
    setMessage("");
    try {
      await saveSundayLeaguePlayer(owner, {
        id: player?.id ?? (request.current ??= newId()),
        name: name.trim(),
        whatsapp_phone: whatsapp || null,
        shirt_number: number === "" ? null : Number(number),
        position,
        active,
      });
      close();
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not save this player.",
      );
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return (
    <Sheet
      title={player ? "Edit player profile" : "Register a player"}
      visible
      onClose={close}
    >
      <Input
        label="Player name"
        value={name}
        onChangeText={setName}
        maxLength={80}
      />
      <Input
        label="WhatsApp number"
        value={phone}
        onChangeText={setPhone}
        keyboardType="phone-pad"
        placeholder="0801 000 0000"
        maxLength={26}
      />
      <Body muted>
        Enter a local Nigerian number or one with +234. Your Pitchside account
        keeps this number private.
      </Body>
      <Input
        label="Shirt number"
        value={number}
        onChangeText={setNumber}
        keyboardType="numeric"
        maxLength={2}
      />
      <Label>Preferred position</Label>
      <View style={styles.wrap}>
        {([null, "GK", "DF", "MF", "FW"] as const).map((item) => (
          <Chip
            key={item ?? "any"}
            selected={item === position}
            onPress={() => setPosition(item)}
          >
            {item ?? "Any"}
          </Chip>
        ))}
      </View>
      {message && (
        <View accessibilityLiveRegion="polite">
          <Body>{message}</Body>
        </View>
      )}
      <Button disabled={busy || !online} onPress={() => void save()}>
        {busy ? "Saving…" : "Save player"}
      </Button>
      {player && (
        <Button
          secondary
          disabled={busy || !online}
          onPress={() =>
            player.active
              ? confirm(
                  "Archive this player?",
                  "They will be removed from exhibition selections. Their dues history stays available.",
                  () => save(false),
                )
              : void save(true)
          }
        >
          {player.active ? "Archive player" : "Restore player"}
        </Button>
      )}
    </Sheet>
  );
}
