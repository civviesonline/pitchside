import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useIsFocused } from "expo-router";
import type { Snapshot } from "../domain/types";
import { newId, useApp } from "../state/store";
import { queryClient } from "./query";
import { supabase } from "./supabase";

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function useFanHub(id: string) {
  const focused = useIsFocused();
  const online = useApp((s) => s.online);
  const demo = useApp((s) =>
    s.mode === "demo" && s.base.tournament.id === id ? s.base : undefined,
  );
  const ready = useApp((s) => s.ready);
  const available = uuid.test(id);
  const enabled = available && focused && Boolean(supabase);
  const query = useQuery({
    queryKey: ["fan-hub", id],
    enabled,
    refetchInterval: enabled ? 20_000 : false,
    refetchOnMount: "always",
    queryFn: async ({ signal }) => {
      const start = Date.now();
      const { data, error } = await supabase!
        .rpc("read_tournament", { p_id: id })
        .abortSignal(signal);
      const receivedAt = Date.now();
      if (error) throw error;
      if (data?.tournament?.id !== id || data.tournament.is_sunday_match)
        return null;
      const serverTime = Date.parse(data.server_time);
      return {
        snapshot: data as Snapshot,
        offset: Number.isFinite(serverTime)
          ? serverTime - (start + receivedAt) / 2
          : 0,
        receivedAt,
      };
    },
  });
  const snapshot = query.data?.snapshot ?? demo;
  const hasSnapshot = Boolean(query.data);
  const liveMatchIds = (query.data?.snapshot.matches ?? [])
    .filter((match) => match.status === "live" && uuid.test(match.id))
    .map((match) => match.id)
    .sort()
    .slice(0, 100)
    .join(",");

  useEffect(() => {
    const client = supabase;
    if (!client || !enabled || !online || !hasSnapshot) return;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: ["fan-hub", id] });
      }, 200);
    };
    const channel = client.channel(`pitchside-fan-${id}-${newId()}`);
    channel.on(
      "postgres_changes",
      {
        event: "UPDATE",
        schema: "public",
        table: "tournaments",
        filter: `id=eq.${id}`,
      },
      refresh,
    );
    channel.on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "matches",
        filter: `tournament_id=eq.${id}`,
      },
      refresh,
    );
    channel.on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "teams",
        filter: `tournament_id=eq.${id}`,
      },
      refresh,
    );
    if (liveMatchIds) {
      channel.on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "match_events",
          filter: `match_id=in.(${liveMatchIds})`,
        },
        refresh,
      );
    }
    channel.subscribe((status) => {
      if (status === "SUBSCRIBED") refresh();
    });
    return () => {
      clearTimeout(timer);
      void client.removeChannel(channel);
    };
  }, [enabled, id, liveMatchIds, online, hasSnapshot]);

  const stale = !online || query.isRefetchError;
  return {
    snapshot: snapshot?.tournament.is_sunday_match ? undefined : snapshot,
    offset: query.data?.offset ?? 0,
    receivedAt: query.data?.receivedAt,
    demo: Boolean(demo),
    unavailable:
      !available || query.data === null || (!supabase && ready && !demo),
    loading: available && !snapshot && (supabase ? query.isPending : !ready),
    stale,
    refresh: query.refetch,
  };
}
