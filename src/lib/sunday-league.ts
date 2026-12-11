import { useQuery } from "@tanstack/react-query";
import type {
  SundayLeaguePayment,
  SundayLeaguePlayer,
} from "../domain/sunday-league";
import { useApp } from "../state/store";
import { queryClient } from "./query";
import { supabase } from "./supabase";

export function useSundayRoster(user: string | null) {
  return useQuery({
    queryKey: ["sunday-roster", user],
    enabled: Boolean(user && supabase),
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase!
        .from("sunday_league_players")
        .select("id,name,whatsapp_phone,position,shirt_number,active")
        .eq("owner_id", user!)
        .order("name")
        .order("id")
        .abortSignal(signal);
      if (error) throw Error(error.message);
      return data as SundayLeaguePlayer[];
    },
  });
}

export function useSundayPayments(user: string, month: string) {
  return useQuery({
    queryKey: ["sunday-dues", user, month],
    enabled: Boolean(supabase && month),
    refetchOnMount: "always",
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase!
        .from("sunday_league_dues")
        .select(
          "id,player_id,player_name,dues_month,amount,currency,paid_on,voided_at",
        )
        .eq("owner_id", user)
        .eq("dues_month", month)
        .order("recorded_at", { ascending: false })
        .abortSignal(signal);
      if (error) throw Error(error.message);
      return data as SundayLeaguePayment[];
    },
  });
}

async function sundayWrite(
  owner: string,
  name: string,
  args: Record<string, unknown>,
) {
  if (!supabase || !useApp.getState().online)
    throw Error("Reconnect to save this change.");
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (session?.user.id !== owner || useApp.getState().userId !== owner)
    throw Error("Sign in again to manage this roster.");
  const { data, error } = await supabase
    .rpc(name, args)
    .setHeader("Authorization", `Bearer ${session.access_token}`);
  if (error) throw Error(error.message);
  if (useApp.getState().userId !== owner)
    throw Error(
      "Your account changed. Open the roster in the original account to see the result.",
    );
  return data;
}

export async function saveSundayLeaguePlayer(
  owner: string,
  player: SundayLeaguePlayer,
) {
  await sundayWrite(owner, "save_sunday_league_player", {
    p_id: player.id,
    p_name: player.name,
    p_whatsapp: player.whatsapp_phone,
    p_position: player.position,
    p_number: player.shirt_number,
    p_active: player.active,
  });
  await queryClient.invalidateQueries({ queryKey: ["sunday-roster", owner] });
}

export async function recordSundayPayment(
  owner: string,
  receipt: Omit<SundayLeaguePayment, "player_name" | "voided_at">,
) {
  const saved = (await sundayWrite(owner, "record_sunday_league_dues", {
    p_id: receipt.id,
    p_player: receipt.player_id,
    p_month: receipt.dues_month,
    p_amount: receipt.amount,
    p_currency: receipt.currency,
    p_paid_on: receipt.paid_on,
  })) as SundayLeaguePayment;
  queryClient.setQueryData<SundayLeaguePayment[]>(
    ["sunday-dues", owner, receipt.dues_month],
    (current) =>
      current?.some((payment) => payment.id === saved.id)
        ? current.map((payment) => (payment.id === saved.id ? saved : payment))
        : [saved, ...(current ?? [])],
  );
  void queryClient.invalidateQueries({
    queryKey: ["sunday-dues", owner, receipt.dues_month],
  });
  return saved;
}

export async function voidSundayPayment(
  owner: string,
  payment: SundayLeaguePayment,
) {
  await sundayWrite(owner, "void_sunday_league_dues", { p_id: payment.id });
  await queryClient.invalidateQueries({
    queryKey: ["sunday-dues", owner, payment.dues_month],
  });
}
