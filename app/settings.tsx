import { useEffect, useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { shareText } from "../src/lib/browser";
import { PwaCard } from "../src/components/pwa";
import { replayIntro } from "../src/components/launch-intro";
import {
  Page,
  Back,
  Title,
  Body,
  Label,
  Card,
  Button,
  Input,
  Chip,
  styles,
} from "../src/components/ui";
import {
  useApp,
  queue,
  actor,
  newId,
  clearBlockedOperation,
  dispatch,
  canEdit,
} from "../src/state/store";
import { supabase } from "../src/lib/supabase";
import { queryClient } from "../src/lib/query";
import { attempt, confirm } from "../src/lib/actions";
import type { Tournament } from "../src/domain/types";
export default function Settings() {
  const s = useApp(),
    [email, setEmail] = useState(""),
    [message, setMessage] = useState(""),
    [name, setName] = useState(""),
    [season, setSeason] = useState("2026/27"),
    [list, setList] = useState<Tournament[]>([]),
    [scorer, setScorer] = useState(""),
    [busy, setBusy] = useState(false),
    [code, setCode] = useState("");
  useEffect(() => {
    if (supabase)
      void supabase
        .from("tournaments")
        .select("*")
        .order("created_at")
        .then(({ data }) => setList(data ?? []));
  }, [s.base.tournament.id]);
  const [format, setFormat] = useState(s.base.tournament.default_format),
    [minutes, setMinutes] = useState(
      String(s.base.tournament.default_duration_minutes),
    ),
    [breakTime, setBreakTime] = useState(
      String(s.base.tournament.halftime_minutes),
    );
  const pending = s.ops.filter((o) => o.owner === actor());
  if (!supabase && s.mode !== "demo")
    return (
      <Page>
        <Back />
        <Title>Touchline settings</Title>
        <Body>
          Pitchside needs a Supabase connection. Set the project URL and
          publishable key to continue.
        </Body>
      </Page>
    );
  return (
    <Page>
      <Back />
      <Title>Touchline settings</Title>
      <PwaCard />
      <Button secondary onPress={replayIntro}>
        Replay intro
      </Button>
      {s.mode === "demo" ? (
        <Card>
          <Label>Local test data</Label>
          <Body>
            This sample tournament is stored only on this device. Nothing here
            is sent to Supabase.
          </Body>
          <Button
            onPress={() => useApp.setState({ demoScorer: !s.demoScorer })}
          >
            {s.demoScorer ? "Switch to viewer" : "Try scorer controls"}
          </Button>
        </Card>
      ) : (
        <>
          <Card>
            <Label>
              {s.userId
                ? "Signed in · " + (s.role ?? "viewer")
                : "Scorer sign in"}
            </Label>
            {s.userId ? (
              <>
                <Body>{s.email}</Body>
                <Label>Your user ID</Label>
                <Body>{s.userId}</Body>
                <Button
                  secondary
                  onPress={() =>
                    attempt(async () => {
                      const result = await shareText(s.userId!);
                      if (result === "copied")
                        setMessage("User ID copied. Share it with your admin.");
                    })
                  }
                >
                  Share user ID with admin
                </Button>
                <Button
                  secondary
                  onPress={() =>
                    attempt(async () => {
                      await supabase!.auth.signOut();
                      setMessage(
                        "Signed out. Pending actions remain saved for their original account.",
                      );
                    })
                  }
                >
                  Sign out
                </Button>
              </>
            ) : (
              <>
                <Body muted>
                  Viewers need no account. Tournament admins approve scorer
                  access.
                </Body>
                <Input
                  label="Email address"
                  value={email}
                  onChangeText={setEmail}
                  keyboardType="email-address"
                  placeholder="you@example.com"
                />
                <Button
                  disabled={busy}
                  onPress={() =>
                    attempt(async () => {
                      setBusy(true);
                      try {
                        const { error } = await supabase!.auth.signInWithOtp({
                          email: email.trim(),
                          options: {
                            emailRedirectTo: new URL(
                              "/auth/callback",
                              window.location.origin,
                            ).href,
                          },
                        });
                        if (error) throw error;
                        setMessage(
                          "Open the sign-in link from your email on this device.",
                        );
                      } finally {
                        setBusy(false);
                      }
                    })
                  }
                >
                  Email me a sign-in link
                </Button>
                <Input
                  label="Email code (if included in your email)"
                  value={code}
                  onChangeText={setCode}
                  keyboardType="numeric"
                />
                {code !== "" && (
                  <Button
                    secondary
                    disabled={busy}
                    onPress={() =>
                      attempt(async () => {
                        setBusy(true);
                        try {
                          const { error } = await supabase!.auth.verifyOtp({
                            email: email.trim(),
                            token: code.trim(),
                            type: "email",
                          });
                          if (error) throw error;
                          setCode("");
                          setMessage("Signed in.");
                        } finally {
                          setBusy(false);
                        }
                      })
                    }
                  >
                    Verify email code
                  </Button>
                )}
              </>
            )}
          </Card>
          <Card>
            <Label>Active tournament</Label>
            <Body>{s.base.tournament.name}</Body>
            {list.map((t) => (
              <Chip
                key={t.id}
                selected={t.id === s.base.tournament.id}
                onPress={() =>
                  attempt(async () => {
                    if (pending.length)
                      throw Error(
                        "Sync or review pending actions before changing tournament.",
                      );
                    await queue.replaceBase({
                      tournament: t,
                      teams: [],
                      players: [],
                      matches: [],
                      events: [],
                      lineups: [],
                      potm: [],
                      weeklyTeams: [],
                      audit: [],
                    });
                    useApp.setState({ role: null });
                    await queryClient.invalidateQueries();
                  })
                }
              >
                {t.name}
              </Chip>
            ))}
          </Card>
          {s.userId && (
            <Card>
              <Label>Host a tournament</Label>
              <Input
                label="Tournament name"
                value={name}
                onChangeText={setName}
              />
              <Input label="Season" value={season} onChangeText={setSeason} />
              <Button
                disabled={!s.online || busy}
                onPress={() =>
                  attempt(async () => {
                    if (pending.length)
                      throw Error("Sync pending actions first");
                    setBusy(true);
                    try {
                      const id = newId(),
                        { error } = await supabase!.rpc("create_tournament", {
                          p_id: id,
                          p_name: name.trim(),
                          p_season: season,
                        });
                      if (error) throw error;
                      const { data, error: readError } = await supabase!
                        .from("tournaments")
                        .select("*")
                        .eq("id", id)
                        .single();
                      if (readError) throw readError;
                      await queue.replaceBase({
                        tournament: data,
                        teams: [],
                        players: [],
                        matches: [],
                        events: [],
                        lineups: [],
                        potm: [],
                        weeklyTeams: [],
                        audit: [],
                      });
                      useApp.setState({ role: "admin", error: "" });
                      await queryClient.invalidateQueries();
                      router.replace("/teams");
                    } finally {
                      setBusy(false);
                    }
                  })
                }
              >
                Create tournament
              </Button>
            </Card>
          )}
          {s.role === "admin" && (
            <Card>
              <Label>Give a scorer access</Label>
              <Body muted>
                Ask them to sign in, open Settings, and share their user ID.
              </Body>
              <Input
                label="Scorer user ID"
                value={scorer}
                onChangeText={setScorer}
              />
              <Button
                disabled={!s.online}
                onPress={() =>
                  attempt(async () => {
                    const { error } = await supabase!.rpc("assign_scorer", {
                      p_tournament: s.base.tournament.id,
                      p_user: scorer.trim(),
                      p_role: "scorer",
                    });
                    if (error) throw error;
                    setMessage("Scorer access granted for this tournament.");
                    setScorer("");
                  })
                }
              >
                Grant scorer access
              </Button>
            </Card>
          )}
        </>
      )}
      {canEdit() && (
        <Card>
          <Label>Default match format</Label>
          <View style={styles.wrap}>
            <Chip
              selected={format === "two_halves"}
              onPress={() => {
                setFormat("two_halves");
                setMinutes("25");
              }}
            >
              Two halves
            </Chip>
            <Chip
              selected={format === "single"}
              onPress={() => {
                setFormat("single");
                setMinutes("60");
              }}
            >
              Full stretch
            </Chip>
          </View>
          <Input
            label={
              format === "single" ? "Duration in minutes" : "Minutes per half"
            }
            value={minutes}
            onChangeText={setMinutes}
            keyboardType="numeric"
          />
          <Input
            label="Half-time minutes"
            value={breakTime}
            onChangeText={setBreakTime}
            keyboardType="numeric"
          />
          <Button
            onPress={() =>
              attempt(async () => {
                if (
                  !/^\d+$/.test(minutes) ||
                  +minutes < 1 ||
                  +minutes > 120 ||
                  !/^\d+$/.test(breakTime) ||
                  +breakTime > 30
                )
                  throw Error("Check duration and half-time");
                await dispatch("tournament.defaults", {
                  default_format: format,
                  default_duration_minutes: +minutes,
                  halftime_minutes: +breakTime,
                });
                setMessage("Defaults saved for new fixtures.");
              })
            }
          >
            Save match defaults
          </Button>
        </Card>
      )}
      {message !== "" && (
        <Card>
          <Body>{message}</Body>
        </Card>
      )}
      {pending.length > 0 && (
        <Card>
          <Label>{pending.length} saved actions</Label>
          <Body muted>
            {s.mode === "demo"
              ? "Test changes stay on this device."
              : "Actions replay in order. A failed action stays saved until you retry or discard it."}
          </Body>
          {pending
            .filter((o) => o.error)
            .map((o) => (
              <View key={o.id} style={{ gap: 10 }}>
                <Body>
                  {o.kind} · {o.error}
                </Body>
                <Button
                  secondary
                  danger
                  onPress={() =>
                    confirm(
                      "Discard this pending action?",
                      "This only removes this device’s unsynced action. Dependent edits may also need review.",
                      async () => {
                        await clearBlockedOperation(o.id);
                      },
                    )
                  }
                >
                  Discard failed action
                </Button>
              </View>
            ))}
          {s.mode === "cloud" && (
            <Button
              disabled={!s.online || !s.userId}
              onPress={() =>
                attempt(async () => {
                  await queue.flush();
                  await queryClient.invalidateQueries();
                })
              }
            >
              Retry sync
            </Button>
          )}
        </Card>
      )}
    </Page>
  );
}
