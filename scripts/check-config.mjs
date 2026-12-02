import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { createRequire } from "node:module";

// Check only public browser credentials. Never print their values in build logs.
export function checkConfig(env) {
  const url = env.EXPO_PUBLIC_SUPABASE_URL ?? "";
  const key = env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
  if (env.EXPO_PUBLIC_PITCHSIDE_TEST_FIXTURES === "1" && env.VERCEL)
    throw Error("Local browser test fixtures cannot be enabled on Vercel.");
  if (!url && !key && env.EXPO_PUBLIC_PITCHSIDE_TEST_FIXTURES === "1")
    return "test";
  if (!url || !key)
    throw Error(
      "Set both EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY to build Pitchside.",
    );
  if (url !== url.trim() || key !== key.trim())
    throw Error(
      "Remove surrounding whitespace from the public Supabase values.",
    );
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw Error(
      "EXPO_PUBLIC_SUPABASE_URL must be the project's HTTPS API URL.",
    );
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
  if (
    (parsed.protocol !== "https:" && !(local && parsed.protocol === "http:")) ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    parsed.pathname !== "/" ||
    parsed.hostname === "supabase.com"
  )
    throw Error(
      "Use the Supabase project API origin, not a dashboard or database URL.",
    );
  if (key.startsWith("sb_publishable_") && /^sb_publishable_[\w-]+$/.test(key))
    return "cloud";
  // Legacy anon JWTs remain supported; this checks the declared role, not a signature.
  // Supabase verifies authenticity and enforces RLS when the app connects.
  try {
    const parts = key.split(".");
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString());
    if (parts.length === 3 && parts.every(Boolean) && payload.role === "anon")
      return "cloud";
  } catch {
    // Fall through to a safe, value-free error.
  }
  throw Error(
    "Use a Supabase publishable key or legacy anon key. Secret and service-role keys must never be bundled in Pitchside.",
  );
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.env.NODE_ENV ??= "production";
  createRequire(import.meta.url)("@expo/env").load(process.cwd(), {
    silent: true,
  });
  try {
    const mode = checkConfig(process.env);
    console.log(
      mode === "cloud"
        ? "Supabase public configuration present. Live schema, sign-in and sync still require verification."
        : "Local browser test fixtures enabled.",
    );
  } catch (error) {
    console.error("Pitchside configuration: " + error.message);
    process.exitCode = 1;
  }
}
