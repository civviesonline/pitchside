import assert from "node:assert/strict";
import { test } from "node:test";
import handler from "../api/pitchside-assist.mjs";

const account = "a".repeat(32);
const tournament = "00000000-0000-4000-8000-000000000001";
const database = "https://pitchside-fixture.supabase.co";
const api = `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/`;
const voice = "@cf/openai/whisper-large-v3-turbo";
const writing = "@cf/google/gemma-4-26b-a4b-it";

async function invoke(task, signedIn = true) {
  const headers = {};
  const response = {
    setHeader(name, value) {
      headers[name] = value;
    },
    status(code) {
      this.code = code;
      return this;
    },
    json(value) {
      this.output = value;
    },
  };
  await handler(
    {
      method: "POST",
      headers: signedIn ? { authorization: "Bearer test-scorer-token" } : {},
      body: { tournament, ...task },
    },
    response,
  );
  assert.equal(headers["Cache-Control"], "no-store");
  return { code: response.code, output: response.output };
}

test("Workers AI handles voice, roster photos, recaps and rate limits through the scorer endpoint", async (t) => {
  const fixtureEnv = {
    EXPO_PUBLIC_SUPABASE_URL: database,
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fixture-public-key",
    CLOUDFLARE_ACCOUNT_ID: account,
    CLOUDFLARE_API_TOKEN: "fixture-workers-token",
  };
  const original = Object.fromEntries(
    Object.keys(fixtureEnv).map((key) => [key, process.env[key]]),
  );
  Object.assign(process.env, fixtureEnv);
  t.after(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  let reserve = true;
  let quota = false;
  let providerRequests = 0;
  t.mock.method(globalThis, "fetch", async (url, request) => {
    const headers = new Headers(request.headers);
    assert.equal(request.method, "POST");
    if (String(url) === `${database}/rest/v1/rpc/reserve_pitchside_assist`) {
      assert.equal(headers.get("authorization"), "Bearer test-scorer-token");
      assert.deepEqual(JSON.parse(request.body), { p_tournament: tournament });
      return Response.json(reserve);
    }
    providerRequests++;
    assert.equal(headers.get("authorization"), "Bearer fixture-workers-token");
    assert.ok(request.signal);
    const body = JSON.parse(request.body);
    if (quota)
      return Response.json(
        { success: false, errors: [{ code: 3036 }] },
        { status: 429 },
      );
    if (String(url) === api + voice) {
      assert.deepEqual(body, {
        audio: "YXVkaW8=",
        task: "transcribe",
        vad_filter: true,
        condition_on_previous_text: false,
      });
      return Response.json({
        success: true,
        result: { text: "Goal for home, 18th minute." },
      });
    }
    assert.equal(String(url), api + writing);
    assert.equal(body.store, false);
    const content = body.messages[1].content;
    if (Array.isArray(content)) {
      assert.equal(content[1].image_url.url, "data:image/jpeg;base64,/9j/");
      assert.equal(body.max_completion_tokens, 1200);
      return Response.json({
        success: true,
        result: { choices: [{ message: { content: "Tobi Okeke" } }] },
      });
    }
    assert.equal(content, "Home 3–1 Away");
    return Response.json({
      success: true,
      result: { choices: [{ message: { content: "Home won 3–1." } }] },
    });
  });

  assert.equal(
    (await invoke({ kind: "transcribe", audio: "YXVkaW8=" }, false)).code,
    401,
  );
  assert.equal(providerRequests, 0);
  assert.deepEqual(await invoke({ kind: "transcribe", audio: "YXVkaW8=" }), {
    code: 200,
    output: { text: "Goal for home, 18th minute." },
  });
  assert.deepEqual(await invoke({ kind: "roster", image: "/9j/" }), {
    code: 200,
    output: { text: "Tobi Okeke" },
  });
  assert.deepEqual(await invoke({ kind: "recap", text: "Home 3–1 Away" }), {
    code: 200,
    output: { text: "Home won 3–1." },
  });
  assert.equal(providerRequests, 3);

  reserve = false;
  assert.equal(
    (await invoke({ kind: "recap", text: "Home 3–1 Away" })).code,
    429,
  );
  assert.equal(providerRequests, 3);

  reserve = true;
  quota = true;
  assert.match(
    (await invoke({ kind: "recap", text: "Home 3–1 Away" })).output.error,
    /daily AI allowance/,
  );
});
