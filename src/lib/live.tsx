import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect } from "react";
import NetInfo from "@react-native-community/netinfo";
import { AppState } from "react-native";
import { useQuery, QueryClientProvider } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import { supabase } from "./supabase";
import {
  acceptSnapshot,
  actor,
  hydrate,
  queue,
  syncQueue,
  useApp,
} from "../state/store";
import type { Snapshot } from "../domain/types";

import { queryClient } from "./query";
async function authLink(url: string) {
  if (!supabase) return;
  const parsed = new URL(url);
  const code = parsed.searchParams.get("code");
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) useApp.setState({ error: error.message });
  }
}
export function LiveProvider({ children }: { children: React.ReactNode }) {
  const id = useApp((s) => s.base.tournament.id),
    ready = useApp((s) => s.ready),
    mode = useApp((s) => s.mode),
    user = useApp((s) => s.userId),
    online = useApp((s) => s.online);
  useEffect(() => {
    void hydrate();
    const network = NetInfo.addEventListener((s) => {
      useApp.setState({
        online: s.isConnected !== false && s.isInternetReachable !== false,
      });
      if (s.isConnected) {
        void syncQueue();
        void queryClient.invalidateQueries();
      }
    });
    const app = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void syncQueue();
        void queryClient.invalidateQueries();
      }
    });
    return () => {
      network();
      app.remove();
    };
  }, []);
  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    void client.auth.getSession().then(({ data }) =>
      useApp.setState({
        userId: data.session?.user.id ?? null,
        email: data.session?.user.email ?? "",
      }),
    );
    const { data: sub } = client.auth.onAuthStateChange((_event, session) => {
      useApp.setState({
        userId: session?.user.id ?? null,
        email: session?.user.email ?? "",
        role: null,
      });
      void queryClient.invalidateQueries();
    });
    void Linking.getInitialURL().then((url) => {
      if (url) void authLink(url);
    });
    const link = Linking.addEventListener("url", (e) => void authLink(e.url));
    return () => {
      sub.subscription.unsubscribe();
      link.remove();
    };
  }, []);
  useEffect(() => {
    if (!supabase || mode !== "cloud" || !user || !id) return;
    let cancelled = false;
    const key = "pitchside-role-hint:" + user + ":" + id;
    void (async () => {
      try {
        const cached = await AsyncStorage.getItem(key);
        if (!cancelled && (cached === "admin" || cached === "scorer"))
          useApp.setState({ role: cached });
        const { data, error } = await supabase!
          .from("tournament_members")
          .select("role")
          .eq("tournament_id", id)
          .eq("user_id", user)
          .maybeSingle();
        if (cancelled || error) return;
        const role = data?.role ?? null;
        useApp.setState({ role });
        if (role) await AsyncStorage.setItem(key, role);
        else await AsyncStorage.removeItem(key);
      } catch {
        /* Offline role hints only enable local queueing; RPC always reauthorizes. */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id, user, mode, online]);
  useEffect(() => {
    if (!ready || !supabase || mode !== "cloud" || id) return;
    void supabase
      .from("tournaments")
      .select("*")
      .order("created_at")
      .limit(1)
      .then(({ data, error }) => {
        if (error) useApp.setState({ error: error.message });
        else if (data?.[0])
          void queue.replaceBase({
            ...useApp.getState().base,
            tournament: data[0],
          });
        else
          useApp.setState({ error: "Host your first tournament in Settings." });
      });
  }, [ready, mode, id]);
  useQuery({
    queryKey: ["snapshot", id, user],
    enabled: ready && mode === "cloud" && Boolean(id) && Boolean(supabase),
    queryFn: async () => {
      const revision = useApp.getState().revision,
        start = Date.now();
      const { data, error } = await supabase!.rpc("read_tournament", {
        p_id: id,
      });
      const end = Date.now();
      if (error) {
        useApp.setState({ error: error.message });
        throw error;
      }
      if (!data) throw Error("Choose an available tournament in Settings.");
      useApp.setState({
        offset: Date.parse(data.server_time) - (start + end) / 2,
        error: "",
      });
      const accepted = await acceptSnapshot(data as Snapshot, revision);
      if (!accepted)
        setTimeout(
          () =>
            void queryClient.invalidateQueries({ queryKey: ["snapshot", id] }),
          200,
        );
      return data;
    },
  });
  useEffect(() => {
    if (!supabase || mode !== "cloud") return;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(
        () =>
          void queryClient.invalidateQueries({ queryKey: ["snapshot", id] }),
        200,
      );
    };
    let channel = supabase.channel("pitchside-" + id);
    for (const table of [
      "matches",
      "match_events",
      "match_lineups",
      "match_audit_log",
      "players",
      "teams",
      "potm_votes",
      "weekly_teams",
    ])
      channel = channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table },
        () => schedule(),
      );
    channel.subscribe((status) => {
      if (status === "SUBSCRIBED") {
        schedule();
        void syncQueue();
      }
    });
    return () => {
      clearTimeout(timer);
      void supabase?.removeChannel(channel);
    };
  }, [id, mode]);
  useEffect(() => {
    if (mode === "cloud" && ready) {
      void queue
        .flush()
        .then(() =>
          queryClient.invalidateQueries({ queryKey: ["snapshot", id] }),
        );
    }
  }, [ready, user, id, mode]);
  return children;
}
export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <LiveProvider>{children}</LiveProvider>
    </QueryClientProvider>
  );
}
