import { useRef, useState } from "react";
import { Image, View } from "react-native";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import {
  Back,
  Body,
  Button,
  Card,
  Input,
  Label,
  Page,
  Sheet,
  Title,
  styles,
} from "../src/components/ui";
import { confirm } from "../src/lib/actions";
import { shareText } from "../src/lib/browser";
import { whatsappUrl } from "../src/lib/tournament-share";
import { queryClient } from "../src/lib/query";
import {
  crestSource,
  registrationCrest,
  registrationRpc,
  registrationToken,
  squadLimit,
} from "../src/lib/registration";
import { useApp } from "../src/state/store";

type Registration = {
  id: string;
  status: "open" | "pending";
  created_at: string;
  expires_at: string;
  label: string | null;
  team_name: string | null;
  short_code: string | null;
  slogan: string | null;
  players: string[] | null;
  has_crest: boolean;
};
type Decision = "approve" | "reject" | "revoke";

export default function TeamRegistrations() {
  const tournament = useApp((s) => s.base.tournament);
  const user = useApp((s) => s.userId);
  const online = useApp((s) => s.online);
  const admin = useApp(
    (s) => s.ready && s.mode === "cloud" && s.role === "admin",
  );
  const key = ["registrations", tournament.id, user];
  const registrations = useQuery({
    queryKey: key,
    enabled: Boolean(admin && user && tournament.id && online),
    queryFn: () =>
      registrationRpc<Registration[]>("list_team_registrations", {
        p_tournament: tournament.id,
      }),
    refetchInterval: online ? 15000 : false,
    retry: false,
    gcTime: 0,
  });
  const [invite, setInvite] = useState<{ url: string; scope: string }>();
  const [opened, setOpened] = useState<string>();
  const [editing, setEditing] = useState<Registration>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const working = useRef(false);
  const scope = `${tournament.id}/${user}`;
  const link = invite?.scope === scope ? invite.url : undefined;

  async function run(action: () => Promise<void>) {
    if (working.current || !online) return;
    working.current = true;
    setBusy(true);
    setMessage("");
    try {
      await action();
    } catch (err) {
      setMessage(
        err instanceof Error
          ? err.message
          : "Could not complete that action. Try again.",
      );
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  function review(row: Registration, decision: Decision) {
    const title =
      decision === "approve"
        ? `Approve ${row.team_name}?`
        : decision === "reject"
          ? `Reject ${row.team_name}?`
          : "Close this registration link?";
    const detail =
      decision === "approve"
        ? "The team and squad will appear on Pitchside."
        : "The captain will need a new link to submit a team.";
    confirm(title, detail, () =>
      run(async () => {
        await registrationRpc("review_team_registration", {
          p_tournament: tournament.id,
          p_id: row.id,
          p_decision: decision,
        });
        await queryClient.invalidateQueries({ queryKey: key });
        if (decision === "approve") {
          await queryClient.invalidateQueries({
            queryKey: ["snapshot", tournament.id],
          });
          setMessage(`${row.team_name} approved and added to Teams.`);
        } else {
          if (decision === "revoke") setInvite(undefined);
          setMessage(
            decision === "reject"
              ? "Registration rejected."
              : "Registration link closed.",
          );
        }
      }),
    );
  }

  const unavailable = !online || busy || !registrations.isSuccess;
  return (
    <Page>
      <Back label="Teams" />
      <Title>Team registrations</Title>
      {!admin || !user || !tournament.id ? (
        <>
          <Body>
            Sign in as the administrator of your tournament to manage
            registrations.
          </Body>
          <Button onPress={() => router.push("/settings")}>
            Open settings
          </Button>
        </>
      ) : (
        <>
          <Label>{tournament.name}</Label>
          <Card>
            <Label>Invite a captain</Label>
            <Body muted>
              Create one link per team. Each link accepts one submission and
              expires after 14 days.
            </Body>
            <Button
              disabled={unavailable}
              onPress={() =>
                void run(async () => {
                  const token = await registrationRpc<string>(
                    "create_team_registration_link",
                    { p_tournament: tournament.id },
                  );
                  if (!registrationToken.test(token))
                    throw new Error("Could not create a registration link.");
                  const url = new URL(
                    `/register/${token}`,
                    window.location.origin,
                  ).href;
                  setInvite({ url, scope });
                  await queryClient.invalidateQueries({ queryKey: key });
                })
              }
            >
              Create captain link
            </Button>
            {link && (
              <>
                <Button
                  secondary
                  disabled={busy}
                  onPress={() =>
                    window.open(
                      whatsappUrl(
                        `Register your team for ${tournament.name} on Pitchside:\n${link}`,
                      ),
                      "_blank",
                      "noopener,noreferrer",
                    )
                  }
                >
                  Send private invite via WhatsApp
                </Button>
                <Button
                  secondary
                  disabled={busy}
                  onPress={() =>
                    void run(async () => {
                      const result = await shareText(
                        `Register your team for ${tournament.name} on Pitchside:\n${link}`,
                        "Pitchside team registration",
                      );
                      if (result === "copied")
                        setMessage("Captain link copied.");
                    })
                  }
                >
                  Share captain link
                </Button>
              </>
            )}
          </Card>
          <View accessibilityLiveRegion="polite">
            {!online ? (
              <Body muted>Reconnect to manage registration links.</Body>
            ) : registrations.isPending ? (
              <Body muted>Loading registrations…</Body>
            ) : null}
            {message !== "" && <Body>{message}</Body>}
          </View>
          {registrations.isError && (
            <Card>
              <Body>Could not load registrations.</Body>
              <Button secondary onPress={() => void registrations.refetch()}>
                Try again
              </Button>
            </Card>
          )}
          {registrations.isSuccess && registrations.data.length === 0 && (
            <Body muted>No pending submissions or unused links.</Body>
          )}
          {registrations.data?.map((row) => (
            <Card key={row.id}>
              {row.status === "pending" ? (
                <>
                  <Label>Awaiting approval</Label>
                  <Title>{row.team_name}</Title>
                  <Body muted>
                    {row.short_code} · {row.players?.length ?? 0} players
                  </Body>
                  {row.slogan && <Body>{row.slogan}</Body>}
                  <Button
                    secondary
                    onPress={() =>
                      setOpened(opened === row.id ? undefined : row.id)
                    }
                  >
                    {opened === row.id ? "Hide squad" : "Review squad"}
                  </Button>
                  {opened === row.id && (
                    <>
                      {row.has_crest && (
                        <PendingCrest tournament={tournament.id} id={row.id} />
                      )}
                      {row.players?.map((player, index) => (
                        <Body key={index}>
                          {index + 1}. {player}
                        </Body>
                      ))}
                      <View style={styles.wrap}>
                        <Button
                          secondary
                          disabled={unavailable}
                          onPress={() => setEditing(row)}
                        >
                          Edit submission
                        </Button>
                        <Button
                          disabled={unavailable}
                          onPress={() => review(row, "approve")}
                        >
                          Approve team
                        </Button>
                        <Button
                          secondary
                          danger
                          disabled={unavailable}
                          onPress={() => review(row, "reject")}
                        >
                          Reject submission
                        </Button>
                      </View>
                    </>
                  )}
                </>
              ) : (
                <>
                  <Label>{row.label || "Unused link"}</Label>
                  <Body muted>
                    Created {new Date(row.created_at).toLocaleString()} ·
                    expires {new Date(row.expires_at).toLocaleDateString()}
                  </Body>
                  <View style={styles.wrap}>
                    <Button
                      secondary
                      disabled={unavailable}
                      onPress={() => setEditing(row)}
                    >
                      Edit link
                    </Button>
                    <Button
                      secondary
                      disabled={unavailable}
                      onPress={() => review(row, "revoke")}
                    >
                      Close link
                    </Button>
                  </View>
                </>
              )}
            </Card>
          ))}
          {editing && (
            <RegistrationEditor
              key={editing.id}
              row={editing}
              tournament={tournament.id}
              onClose={() => setEditing(undefined)}
              onSaved={async () => {
                setEditing(undefined);
                await queryClient.invalidateQueries({ queryKey: key });
                setMessage(
                  editing.status === "open"
                    ? "Link updated."
                    : "Submission updated.",
                );
              }}
            />
          )}
        </>
      )}
    </Page>
  );
}

function RegistrationEditor({
  row,
  tournament,
  onClose,
  onSaved,
}: {
  row: Registration;
  tournament: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const link = row.status === "open";
  const online = useApp((s) => s.online);
  const [name, setName] = useState((link ? row.label : row.team_name) ?? "");
  const [days, setDays] = useState("");
  const [code, setCode] = useState(row.short_code ?? "");
  const [slogan, setSlogan] = useState(row.slogan ?? "");
  const [names, setNames] = useState(row.players?.join("\n") ?? "");
  const [crest, setCrest] = useState<string | null>();
  const [preparing, setPreparing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const working = useRef(false);
  const hasCrest = crest === undefined ? row.has_crest : Boolean(crest);

  async function chooseCrest(selected: File) {
    setPreparing(true);
    setError("");
    try {
      setCrest(await registrationCrest(selected));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not open that image.",
      );
    } finally {
      setPreparing(false);
    }
  }

  async function save() {
    if (working.current || !online || preparing) return;
    setError("");
    const roster = names
      .split(/\r?\n/)
      .map((entry) => entry.trim())
      .filter(Boolean);
    if (
      link &&
      days !== "" &&
      (!/^\d{1,2}$/.test(days) || Number(days) < 1 || Number(days) > 30)
    ) {
      setError("Enter 1 to 30 days, or leave it blank to keep the expiry.");
      return;
    }
    if (
      !link &&
      (!name.trim() ||
        !/^[A-Z0-9]{1,5}$/.test(code.trim().toUpperCase()) ||
        roster.length < 1 ||
        roster.length > squadLimit ||
        roster.some((player) => player.length > 80))
    ) {
      setError("Enter a team name, a short code and 1–15 player names.");
      return;
    }
    working.current = true;
    setBusy(true);
    try {
      if (link)
        await registrationRpc("edit_registration_link", {
          p_tournament: tournament,
          p_id: row.id,
          p_label: name.trim(),
          p_days: days ? Number(days) : null,
        });
      else
        await registrationRpc("edit_team_registration", {
          p_tournament: tournament,
          p_id: row.id,
          p_name: name.trim(),
          p_code: code.trim().toUpperCase(),
          p_slogan: slogan.trim(),
          p_players: roster,
          p_change_crest: crest !== undefined,
          p_crest_base64: crest ?? null,
        });
      await onSaved();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not save your edits.",
      );
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  return (
    <Sheet
      title={link ? "Edit captain link" : "Edit submission"}
      visible
      onClose={() => {
        if (!working.current) onClose();
      }}
      footer={
        <Button
          disabled={!online || busy || preparing}
          onPress={() => void save()}
        >
          {busy ? "Saving…" : "Save changes"}
        </Button>
      }
    >
      {link ? (
        <>
          <Input
            label="Link label (optional)"
            value={name}
            onChangeText={setName}
            maxLength={80}
          />
          <Input
            label="Days until expiry (optional)"
            value={days}
            onChangeText={setDays}
            keyboardType="numeric"
            maxLength={2}
          />
          <Body muted>
            Leave the days blank to keep the current expiry. The captain can
            keep using the same URL.
          </Body>
        </>
      ) : (
        <>
          <Input
            label="Team name"
            value={name}
            onChangeText={setName}
            maxLength={80}
          />
          <Input
            label="Short code"
            value={code}
            onChangeText={setCode}
            maxLength={5}
          />
          <Input
            label="Team slogan (optional)"
            value={slogan}
            onChangeText={setSlogan}
            maxLength={100}
          />
          <Input
            label="Player names (one per line)"
            value={names}
            onChangeText={setNames}
            multiline
          />
          <input
            type="file"
            accept="image/*"
            ref={file}
            hidden
            tabIndex={-1}
            onChange={(event) => {
              const selected = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (selected) void chooseCrest(selected);
            }}
          />
          {crest ? (
            <Image
              source={{ uri: crestSource(crest) }}
              accessibilityLabel="Updated crest"
              resizeMode="contain"
              style={{ width: 88, height: 88 }}
            />
          ) : (
            hasCrest && <PendingCrest tournament={tournament} id={row.id} />
          )}
          <View style={styles.wrap}>
            <Button
              secondary
              disabled={busy || preparing}
              onPress={() => file.current?.click()}
            >
              {preparing
                ? "Preparing crest…"
                : hasCrest
                  ? "Replace crest"
                  : "Add crest"}
            </Button>
            {hasCrest && (
              <Button
                secondary
                disabled={busy || preparing}
                onPress={() => setCrest(null)}
              >
                Remove crest
              </Button>
            )}
          </View>
        </>
      )}
      {error !== "" && (
        <View accessibilityLiveRegion="polite">
          <Body>{error}</Body>
        </View>
      )}
    </Sheet>
  );
}

function PendingCrest({ tournament, id }: { tournament: string; id: string }) {
  const { data, isError, isPending } = useQuery({
    queryKey: ["registration-crest-review", tournament, id],
    gcTime: 0,
    queryFn: () =>
      registrationRpc<string | null>("review_registration_crest", {
        p_tournament: tournament,
        p_id: id,
      }),
  });
  if (!data)
    return (
      <Body muted>
        {isError
          ? "Could not load the crest."
          : isPending
            ? "Loading crest…"
            : "Crest unavailable."}
      </Body>
    );
  return (
    <Image
      source={{ uri: crestSource(data) }}
      accessibilityLabel="Submitted crest"
      resizeMode="contain"
      style={{ width: 88, height: 88 }}
    />
  );
}
