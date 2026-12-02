import { test } from "node:test";
import assert from "node:assert/strict";
import { checkConfig } from "../scripts/check-config.mjs";

const config = (
  key = "sb_publishable_test_public_value",
  url = "https://pitchside-test.supabase.co",
) => ({
  EXPO_PUBLIC_SUPABASE_URL: url,
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key,
});
const jwt = (role) =>
  `header.${Buffer.from(JSON.stringify({ role })).toString("base64url")}.signature`;

test("normal builds require public cloud credentials and fixtures are local only", () => {
  assert.throws(() => checkConfig({}), /Set both/);
  assert.equal(
    checkConfig({ EXPO_PUBLIC_PITCHSIDE_TEST_FIXTURES: "1" }),
    "test",
  );
  assert.throws(
    () =>
      checkConfig({
        ...config(),
        VERCEL: "1",
        EXPO_PUBLIC_PITCHSIDE_TEST_FIXTURES: "1",
      }),
    /cannot be enabled on Vercel/,
  );
  assert.equal(checkConfig(config()), "cloud");
  assert.equal(checkConfig(config(jwt("anon"))), "cloud");
  assert.throws(() => checkConfig(config("")), /Set both/);
  assert.throws(() => checkConfig(config(undefined, "")), /Set both/);
});

test("build refuses privileged keys without disclosing their value", () => {
  for (const key of [
    "sb_secret_never_print_this",
    jwt("service_role"),
    jwt("authenticated"),
    "invalid-key",
  ]) {
    assert.throws(
      () => checkConfig(config(key)),
      (error) => {
        assert.match(error.message, /publishable key or legacy anon key/);
        assert.ok(!error.message.includes(key));
        return true;
      },
    );
  }
});

test("configuration rejects dashboard URLs, credentials, paths and whitespace", () => {
  for (const url of [
    "not-a-url",
    "https://supabase.com",
    "https://supabase.com/dashboard",
    "postgres://user:password@host/db",
    "https://user:password@host",
    "https://project.supabase.co/rest/v1",
    "https://project.supabase.co?token=private",
    "http://project.supabase.co",
    " https://project.supabase.co",
  ]) {
    assert.throws(() => checkConfig(config(undefined, url)));
  }
  assert.equal(
    checkConfig(config(undefined, "http://127.0.0.1:54321")),
    "cloud",
  );
  assert.throws(
    () => checkConfig(config(" sb_publishable_value")),
    /whitespace/,
  );
});
