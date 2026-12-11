import { supabase } from "./supabase";

type Task =
  | { kind: "recap" | "roundup"; text: string }
  | { kind: "roster"; text: string }
  | { kind: "roster"; image: string }
  | { kind: "transcribe"; audio: string };

export async function matchdayAssist(
  task: Task,
  tournament: string,
  signal?: AbortSignal,
) {
  const session = await supabase?.auth.getSession();
  const token = session?.data.session?.access_token;
  if (!token) throw Error("Sign in as a tournament scorer to use online AI.");
  const response = await fetch("/api/pitchside-assist", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ ...task, tournament }),
    cache: "no-store",
    signal,
  });
  const result = (await response.json().catch(() => null)) as {
    text?: string;
    error?: string;
  } | null;
  if (!response.ok)
    throw Error(result?.error ?? "Online AI is unavailable right now.");
  if (!result?.text?.trim())
    throw Error("No clear text was detected. Try a clearer input.");
  return result.text.trim();
}

export function fileBase64(file: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(Error("Could not read the file."));
    reader.onload = () => {
      const encoded = String(reader.result).split(",")[1];
      if (encoded) resolve(encoded);
      else reject(Error("The file was empty."));
    };
    reader.readAsDataURL(file);
  });
}
