import assert from "node:assert/strict";
import test from "node:test";
import { readIngestEnv } from "./env.ts";

const environment = { MLIT_API_KEY: "SYNTHETIC_MLIT", SUPABASE_URL: "https://synthetic.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "SYNTHETIC_SERVICE" };

test("reads only inherited operator credentials, without anon fallbacks or public variables", () => {
  assert.deepEqual(readIngestEnv({ ...environment, SUPABASE_ANON_KEY: "ignore", NEXT_PUBLIC_KEY: "ignore" }), {
    mlitApiKey: environment.MLIT_API_KEY, supabaseUrl: environment.SUPABASE_URL, serviceRoleKey: environment.SUPABASE_SERVICE_ROLE_KEY,
  });
});

for (const field of Object.keys(environment)) {
  for (const value of [undefined, "", " ", "SYNTHETIC\nPRIVATE"]) {
    test(`invalid inherited ${field} fails without including its value`, () => {
      assert.throws(() => readIngestEnv({ ...environment, [field]: value }), { message: "INGEST_ENV" });
    });
  }
}

test("rejects credential-bearing, non-HTTPS remote, and non-base URLs; allows local integration targets", () => {
  for (const url of ["invalid-SYNTHETIC_PRIVATE", "http://remote.example", "https://user:secret@example.com", "https://example.com?key=secret", "https://example.com/#secret", "https://example.com/rest/v1"]) {
    assert.throws(() => readIngestEnv({ ...environment, SUPABASE_URL: url }), { message: "INGEST_ENV" });
  }
  assert.equal(readIngestEnv({ ...environment, SUPABASE_URL: "http://127.0.0.1:54321" }).supabaseUrl, "http://127.0.0.1:54321");
  assert.throws(() => readIngestEnv({ SUPABASE_ANON_KEY: "synthetic" }), { message: "INGEST_ENV" });
});
