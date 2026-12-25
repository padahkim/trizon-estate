import { describe, expect, test, vi } from "vitest";
import { readMarketEnv } from "../../src/lib/server/env";

vi.mock("server-only", () => ({}));

const valid = { SUPABASE_URL: "https://synthetic.supabase.co", SUPABASE_ANON_KEY: "synthetic-anon-only" };

describe("readMarketEnv", () => {
  test("reads only the two web variables, never operator credentials or public aliases", () => {
    const accessed: string[] = [];
    const input = new Proxy(valid, {
      get(target, name: string) { accessed.push(name); return Reflect.get(target, name); },
    });
    expect(readMarketEnv(input)).toEqual({ supabaseUrl: valid.SUPABASE_URL, anonKey: valid.SUPABASE_ANON_KEY });
    expect(accessed).toEqual(["SUPABASE_URL", "SUPABASE_ANON_KEY"]);
  });

  test.each([
    {}, { SUPABASE_URL: valid.SUPABASE_URL }, { SUPABASE_ANON_KEY: valid.SUPABASE_ANON_KEY },
    { ...valid, SUPABASE_ANON_KEY: "" }, { ...valid, SUPABASE_ANON_KEY: " key " },
    { ...valid, SUPABASE_ANON_KEY: "sb_secret_SYNTHETIC_OPERATOR" },
    { NEXT_PUBLIC_SUPABASE_URL: valid.SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY: valid.SUPABASE_ANON_KEY },
    { SUPABASE_URL: valid.SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: "synthetic-operator" },
  ])("returns null for missing/unsafe web configuration: %#", (input) => {
    expect(readMarketEnv(input)).toBeNull();
  });

  test.each([
    "invalid", "ftp://synthetic.supabase.co", "http://synthetic.supabase.co", " https://synthetic.supabase.co",
    "https://user:synthetic-password@synthetic.supabase.co", "https://synthetic.supabase.co?key=synthetic-secret",
    "https://synthetic.supabase.co/#synthetic-secret", "https://synthetic.supabase.co/private",
  ])("rejects an unsafe or credential-bearing URL without throwing: %s", (url) => {
    expect(readMarketEnv({ ...valid, SUPABASE_URL: url })).toBeNull();
  });

  test.each(["http://127.0.0.1:3201", "http://localhost:3201", "http://[::1]:3201", valid.SUPABASE_URL])(
    "allows HTTPS or loopback-only HTTP for local fixtures: %s", (url) => {
      expect(readMarketEnv({ ...valid, SUPABASE_URL: url })).toEqual({ supabaseUrl: url, anonKey: valid.SUPABASE_ANON_KEY });
    },
  );
});
