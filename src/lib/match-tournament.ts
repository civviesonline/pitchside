import { useEffect, useState } from "react";
import { useIsFetching, useQuery } from "@tanstack/react-query";
import { usePathname } from "expo-router";
import type { Tournament } from "../domain/types";
import { selectTournament, useApp } from "../state/store";
import { supabase } from "./supabase";

export function useMatchTournament(id: string, found: boolean) {
  const path = usePathname();
  const ready = useApp((state) => state.ready);
  const online = useApp((state) => state.online);
  const active = useApp((state) => state.base.tournament.id);
  const onMatchPage =
    path === `/match/${id}` ||
    path === `/report/${id}` ||
    path === `/lineup/${id}`;
  const [error, setError] = useState<{ id: string; message: string }>();
  const fetching = useIsFetching({ queryKey: ["snapshot", active] });
  const lookup = useQuery({
    queryKey: ["match-tournament", id],
    enabled: Boolean(
      supabase && ready && online && active && !found && onMatchPage,
    ),
    queryFn: async () => {
      const { data, error } = await supabase!
        .from("matches")
        .select("tournaments(*)")
        .eq("id", id)
        .maybeSingle<{ tournaments: Tournament | null }>();
      if (error) throw Error(error.message);
      return data?.tournaments ?? null;
    },
  });
  const tournament = lookup.data;

  useEffect(() => {
    if (
      !onMatchPage ||
      !online ||
      !active ||
      found ||
      !tournament ||
      tournament.id === active
    )
      return;
    let cancelled = false;
    void selectTournament(tournament).catch((reason: unknown) => {
      if (!cancelled)
        setError({
          id,
          message:
            reason instanceof Error
              ? reason.message
              : "Could not open this match.",
        });
    });
    return () => {
      cancelled = true;
    };
  }, [id, active, found, online, tournament, onMatchPage]);

  const selectionError = error?.id === id ? error.message : undefined;
  return {
    loading: Boolean(
      !found &&
      online &&
      (!ready ||
        (supabase &&
          active &&
          (fetching ||
            lookup.isFetching ||
            (!selectionError && tournament && tournament.id !== active)))),
    ),
    error: selectionError,
  };
}
