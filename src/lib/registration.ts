import { useQuery } from "@tanstack/react-query";
import { supabase } from "./supabase";
import { prepareImage } from "./media";

export const squadLimit = 15;
export const registrationToken = /^[0-9a-f]{64}$/;

export async function registrationRpc<T>(
  name: string,
  args: Record<string, unknown>,
): Promise<T> {
  if (!supabase) throw new Error("Connect to Pitchside first.");
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export const crestSource = (base64: string) =>
  `data:image/png;base64,${base64}`;

export async function registrationCrest(file: File) {
  const blob = await prepareImage(file, "crest", 192);
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () =>
      reject(new Error("Could not read the resized crest."));
    reader.onload = () => resolve(String(reader.result).split(",", 2)[1]);
    reader.readAsDataURL(blob);
  });
}

export function useRegisteredCrest(teamId?: string, enabled = false) {
  return useQuery({
    queryKey: ["registered-crest", teamId],
    enabled: Boolean(enabled && teamId && supabase),
    staleTime: 60_000,
    queryFn: () =>
      registrationRpc<string | null>("read_registration_crest", {
        p_team: teamId,
      }),
  });
}
