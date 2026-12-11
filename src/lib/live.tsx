import { storage, onStoredChange } from "./storage";
import { useEffect } from "react";

import {
  useQuery,
  QueryClientProvider,
  onlineManager,
  focusManager,
} from "@tanstack/react-query";

import { supabase } from "./supabase";
import {
  acceptSnapshot,
  cacheKey,
  actor,
  hydrate,
  queue,
  syncQueue,
  useApp,
} from "../state/store";
import type { Snapshot } from "../domain/types";

import { queryClient } from "./query";
async function authLink(value: string) {
  if (!supabase) return;
  const parsed = new URL(value, window.location.origin);
  if (parsed.pathname !== "/auth/callback" && parsed.pathname !== "/") return;
  const fragment = new URLSearchParams(parsed.hash.slice(1));
  const errorCode =
    parsed.searchParams.get("error_code") || fragment.get("error_code");
  const authFailed =
    errorCode || parsed.searchParams.has("error") || fragment.has("error");
  const code = parsed.searchParams.get("code");
  if (!code && !authFailed) return;
  const recover = "Request a fresh sign-in email in Settings.";
  const expired = `That sign-in link has expired or was already used. ${recover}`;
  useApp.setState({ authError: "" });
  try {
    if (authFailed) {
      useApp.setState({
        authError:
          errorCode === "otp_expired"
            ? expired
            : `Sign-in could not finish. ${recover}`,
      });
    } else if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (error)
        useApp.setState({
          authError:
            error.code === "otp_expired"
              ? expired
              : `Sign-in could not finish. Open your link in the browser that requested it or enter your email code in Settings.`,
        });
    }
  } catch {
    useApp.setState({
      authError: `Reconnect to finish signing in. ${recover}`,
    });
  } finally {
    if (code && window.location.href === parsed.href) {
      window.history.replaceState(window.history.state, "", parsed.pathname);
    }
  }
}
export function LiveProvider({ children }: { children: React.ReactNode }) {
  const id = useApp((s) => s.base.tournament.id),
    ready = useApp((s) => s.ready),
    mode = useApp((s) => s.mode),
    user = useApp((s) => s.userId),
    online = useApp((s) => s.online),
    pendingCount = useApp(
      (s) =>
        s.ops.filter((o) => o.owner === (s.mode === "demo" ? "demo" : s.userId))
          .length,
    );
  useEffect(() => {
    void hydrate();
    const network = () => {
      const online = navigator.onLine;
      useApp.setState({ online });
      onlineManager.setOnline(online);
      if (online) {
        void syncQueue();
        void queryClient.invalidateQueries();
      }
    };
    const visible = () => {
      const active = document.visibilityState === "visible";
      focusManager.setFocused(active);
      if (active) {
        void hydrate();
        network();
        supabase?.auth.startAutoRefresh();
      } else supabase?.auth.stopAutoRefresh();
    };
    network();
    window.addEventListener("online", network);
    window.addEventListener("offline", network);
    document.addEventListener("visibilitychange", visible);
    const unsubscribe = onStoredChange((key) => {
      if (key === cacheKey) void hydrate();
    });
    return () => {
      window.removeEventListener("online", network);
      window.removeEventListener("offline", network);
      document.removeEventListener("visibilitychange", visible);
      unsubscribe();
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
      const previous = useApp.getState().userId;
      const userId = session?.user.id ?? null;
      useApp.setState({ userId, email: session?.user.email ?? "", role: null });
      if (previous && previous !== userId) {
        queryClient.removeQueries({ queryKey: ["sunday-roster", previous] });
        queryClient.removeQueries({ queryKey: ["sunday-dues", previous] });
      }
      void queryClient.invalidateQueries();
    });
    void authLink(window.location.href);
    const link = () => void authLink(window.location.href);
    window.addEventListener("popstate", link);
    return () => {
      sub.subscription.unsubscribe();
      window.removeEventListener("popstate", link);
    };
  }, []);
  useEffect(() => {
    if (!supabase || mode !== "cloud" || !user || !id) return;
    let cancelled = false;
    const key = "pitchside-role-hint:" + user + ":" + id;
    void (async () => {
      try {
        const cached = await storage.getItem(key);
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
        if (role) await storage.setItem(key, role);
        else await storage.removeItem(key);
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
        if (useApp.getState().base.tournament.id) return;
        if (error) useApp.setState({ error: error.message });
        else if (data?.[0])
          void queue.replaceBase(
            { ...useApp.getState().base, tournament: data[0] },
            () => !useApp.getState().base.tournament.id,
          );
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
      if (useApp.getState().base.tournament.id !== id) return data;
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
    if (id) {
      channel = channel.on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "tournaments",
          filter: `id=eq.${id}`,
        },
        () => {
          schedule();
          void queryClient.invalidateQueries({ queryKey: ["tournament-list"] });
        },
      );
    }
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
      void syncQueue().then(() =>
        queryClient.invalidateQueries({ queryKey: ["snapshot", id] }),
      );
    }
  }, [ready, user, id, mode, online, pendingCount]);
  return children;
}
export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <LiveProvider>{children}</LiveProvider>
    </QueryClientProvider>
  );
}
