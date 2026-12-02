import { useRef, useState } from "react";
import { Image, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import {
  Page,
  Body,
  Button,
  Card,
  Input,
  Label,
  Title,
  styles,
} from "../../src/components/ui";
import { useApp } from "../../src/state/store";
import {
  crestSource,
  registrationCrest,
  registrationRpc,
  registrationToken,
  squadLimit,
} from "../../src/lib/registration";

type Link = {
  tournament: string;
  status: "open" | "pending" | "approved" | "expired" | "rejected" | "revoked";
};

const statusCopy = {
  pending: ["Team submitted", "Your squad is waiting for organizer approval."],
  approved: ["Team approved", "Your team is now registered in Pitchside."],
  expired: ["Link expired", "Ask your organizer for a new registration link."],
  rejected: [
    "Submission closed",
    "Contact your organizer about your registration.",
  ],
  revoked: ["Link closed", "Ask your organizer for a new registration link."],
};

export default function CaptainRegistration() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const valid = typeof token === "string" && registrationToken.test(token);
  const online = useApp((s) => s.online);
  const link = useQuery({
    queryKey: ["registration-link", token],
    enabled: valid && online,
    retry: false,
    gcTime: 0,
    queryFn: () =>
      registrationRpc<Link | null>("team_registration_info", {
        p_token: token,
      }),
  });
  if (!valid)
    return (
      <Page>
        <Title>Invalid registration link</Title>
        <Body>Ask your organizer for a new link.</Body>
      </Page>
    );
  if (link.data && link.data.status !== "open") {
    const [title, description] = statusCopy[link.data.status];
    return (
      <Page>
        <Label>{link.data.tournament}</Label>
        <Title>{title}</Title>
        <Body>{description}</Body>
      </Page>
    );
  }
  if (!link.data)
    return (
      <Page>
        <Title>Register your team</Title>
        {!online ? (
          <Body>Connect to the internet to open your registration.</Body>
        ) : link.isPending ? (
          <Body muted>Checking your link…</Body>
        ) : link.isError ? (
          <>
            <Body>
              Could not open registration. Check your connection and try again.
            </Body>
            <Button onPress={() => void link.refetch()}>Try again</Button>
          </>
        ) : (
          <Body>
            This registration link is unavailable. Ask your organizer for a new
            one.
          </Body>
        )}
      </Page>
    );
  return (
    <RegistrationForm
      key={token}
      token={token}
      tournament={link.data.tournament}
      onSubmitted={() => link.refetch()}
    />
  );
}

function RegistrationForm({
  token,
  tournament,
  onSubmitted,
}: {
  token: string;
  tournament: string;
  onSubmitted: () => Promise<unknown>;
}) {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [slogan, setSlogan] = useState("");
  const [slots, setSlots] = useState(() => Array<string>(5).fill(""));
  const [crest, setCrest] = useState<string>();
  const [preparing, setPreparing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const savingRef = useRef(false);
  const online = useApp((s) => s.online);
  const members = slots.map((entry) => entry.trim()).filter(Boolean);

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

  async function submit() {
    if (savingRef.current || !online || preparing) return;
    if (
      !name.trim() ||
      !/^[A-Z0-9]{1,5}$/.test(code.trim().toUpperCase()) ||
      !members.length
    ) {
      setError(
        "Enter a team name, a short code with 1–5 letters or numbers, and at least one player.",
      );
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setError("");
    try {
      await registrationRpc("submit_team_registration", {
        p_token: token,
        p_name: name.trim(),
        p_code: code.trim().toUpperCase(),
        p_slogan: slogan.trim(),
        p_players: members,
        p_crest_base64: crest ?? null,
      });
      setSubmitted(true);
      void onSubmitted();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not submit your team. Try again.",
      );
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  if (submitted)
    return (
      <Page>
        <Label>{tournament}</Label>
        <Title>Team submitted</Title>
        <Body>Your squad is waiting for organizer approval.</Body>
      </Page>
    );
  return (
    <Page>
      <Label>{tournament}</Label>
      <Title>Register your team</Title>
      <Body muted>
        Your organizer will review your squad before it appears on Pitchside.
      </Body>
      <Card>
        <Input
          label="Team name"
          value={name}
          onChangeText={setName}
          maxLength={80}
        />
        <Input
          label="Short code (1–5 letters or numbers)"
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
        {crest && (
          <Image
            source={{ uri: crestSource(crest) }}
            accessibilityLabel="Team crest preview"
            resizeMode="contain"
            style={{ width: 80, height: 80 }}
          />
        )}
        <View style={styles.wrap}>
          <Button
            secondary
            disabled={saving || preparing}
            onPress={() => file.current?.click()}
          >
            {preparing
              ? "Preparing crest…"
              : crest
                ? "Replace crest"
                : "Add crest (optional)"}
          </Button>
          {crest && (
            <Button
              secondary
              disabled={saving || preparing}
              onPress={() => setCrest(undefined)}
            >
              Remove crest
            </Button>
          )}
        </View>
      </Card>
      <Card>
        <Label>
          Squad · {members.length} of {squadLimit}
        </Label>
        <Body muted>
          Enter the names of your players. You can leave extra slots empty.
        </Body>
        {slots.map((value, index) => (
          <Input
            key={index}
            label={`Player ${index + 1}`}
            value={value}
            maxLength={80}
            onChangeText={(next) =>
              setSlots((current) =>
                current.map((entry, slot) => (slot === index ? next : entry)),
              )
            }
          />
        ))}
        {slots.length < squadLimit && (
          <Button
            secondary
            onPress={() =>
              setSlots((current) => [
                ...current,
                ...Array<string>(Math.min(5, squadLimit - current.length)).fill(
                  "",
                ),
              ])
            }
          >
            Add more player slots
          </Button>
        )}
      </Card>
      <View accessibilityLiveRegion="polite">
        {!online && <Body>Reconnect to submit your team.</Body>}
        {error !== "" && <Body>{error}</Body>}
      </View>
      <Button
        disabled={saving || preparing || !online}
        onPress={() => void submit()}
      >
        {saving ? "Submitting…" : "Submit for approval"}
      </Button>
    </Page>
  );
}
