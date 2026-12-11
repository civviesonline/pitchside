import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import handler from "../api/pitchside-assist.mjs";

if (
  process.env.VERCEL_ENV !== "preview" ||
  process.env.VERCEL_GIT_COMMIT_REF !== "pitchside-cloudflare-preview"
)
  process.exit(0);

assert(
  process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN,
  "Preview needs the Workers AI account and secret.",
);
const fixture = new URL(
  "../tests/fixtures/workers-ai-preview/",
  import.meta.url,
);
const [audio, image] = await Promise.all([
  readFile(new URL("voice.webm", fixture), "base64"),
  readFile(new URL("roster.jpg", fixture), "base64"),
]);
const actualFetch = globalThis.fetch;
const authorizationUrl = new URL(
  "/rest/v1/rpc/reserve_pitchside_assist",
  process.env.EXPO_PUBLIC_SUPABASE_URL,
).href;

globalThis.fetch = async (url, init) => {
  const endpoint = typeof url === "string" ? url : url.href;
  if (endpoint === authorizationUrl) return Response.json(true);
  assert.equal(new URL(endpoint).origin, "https://api.cloudflare.com");
  const response = await actualFetch(url, init);
  if (!response.ok) {
    const failure = await response
      .clone()
      .json()
      .catch(() => null);
    const codes = Array.isArray(failure?.errors)
      ? failure.errors
          .map((entry) => Number(entry.code))
          .filter(Number.isFinite)
      : [];
    console.log("Workers AI response", response.status, codes.join(","));
  }
  return response;
};

async function check(name, payload, expected) {
  const response = {
    setHeader() {},
    status(code) {
      this.code = code;
      return this;
    },
    json(result) {
      this.result = result;
    },
  };
  await handler(
    {
      method: "POST",
      headers: { authorization: "Bearer synthetic-preview-check" },
      body: { tournament: "00000000-0000-4000-8000-000000000001", ...payload },
    },
    response,
  );
  assert.equal(response.code, 200, `${name} returned HTTP ${response.code} ${response.result?.error ?? ""}`);
  assert(
    expected(response.result?.text ?? ""),
    `${name} did not match the synthetic fixture`,
  );
  console.log(`PASS: Cloudflare ${name} through the Pitchside adapter`);
}

const results = await Promise.allSettled([
  check(
    "voice transcription",
    { kind: "transcribe", audio },
    (text) => /ask/i.test(text) && /country|americans/i.test(text),
  ),
  check(
    "roster photo import",
    { kind: "roster", image },
    (text) => /Alex North/i.test(text) && /Jamie West/i.test(text),
  ),
  check(
    "match recap",
    {
      kind: "recap",
      text: "Full time. Red Comets 3–1 Blue Falcons. No other facts.",
    },
    (text) => /Red Comets/i.test(text) && /3\s*[-–:]\s*1/.test(text),
  ),
]);

for (const failure of results.filter(
  (result) => result.status === "rejected",
)) {
  console.error(failure.reason.message);
  process.exitCode = 1;
}
