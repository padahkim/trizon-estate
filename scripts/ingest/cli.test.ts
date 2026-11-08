import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { parseOptions, readCriteria, runCli } from "./cli.ts";
import { IngestError } from "./mlit.ts";

const criteria = { housingRule: { allowedUses: ["住宅"] }, samplePolicy: { minSampleCount: 2, lowSampleThreshold: 3 } };
const args = ["--quarter", "2026-Q1", "--criteria", "criteria.json"];
const environment = { MLIT_API_KEY: "SYNTHETIC_MLIT", SUPABASE_URL: "https://synthetic.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "SYNTHETIC_SERVICE" };

test("requires both named arguments, rejects extras/duplicates, and has keyless help", () => {
  assert.deepEqual(parseOptions(args), { quarter: "2026-Q1", criteriaPath: "criteria.json" });
  assert.deepEqual(parseOptions(["--criteria", "criteria.json", "--quarter", "2026-Q1"]), parseOptions(args));
  assert.deepEqual(parseOptions(["--help"]), { help: true });
  for (const invalid of [[], ["--quarter", "2026-Q1"], ["--criteria", "criteria.json"],
    ["--quarter", "2026-Q5", "--criteria", "criteria.json"], [...args, "extra"],
    ["--quarter", "2026-Q1", "--quarter", "2026-Q1"], [...args, "--help"],
  ]) assert.throws(() => parseOptions(invalid), { message: "INGEST_ARGUMENTS" });
});

test("the normal Node executable supports help without keys, dotenv, or web server-only imports", () => {
  const result = spawnSync(process.execPath, [fileURLToPath(new URL("./cli.ts", import.meta.url)), "--help"], {
    encoding: "utf8", env: { PATH: process.env.PATH ?? "", NODE_ENV: "test" }, timeout: 5000,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /--quarter YYYY-QN --criteria/);
  assert.equal(result.stderr, "");
});

test("criteria loading validates JSON and rejects protected names and links before reading", async () => {
  const dir = await mkdtemp(join(await realpath(tmpdir()), "ingest-criteria-"));
  try {
    const path = join(dir, "criteria.json");
    await writeFile(path, JSON.stringify(criteria));
    assert.deepEqual(await readCriteria(path), criteria);
    await writeFile(path, "SYNTHETIC_PRIVATE_INVALID_JSON");
    await assert.rejects(readCriteria(path), { message: "INGEST_CRITERIA" });
    await symlink(path, join(dir, "linked.json"));
    await symlink(dir, join(dir, "linked-directory"));
    for (const invalid of [".env", ".env.local", ".env.production.json", "private.env", ".env.directory/criteria.json", join(dir, "linked.json"), join(dir, "linked-directory/criteria.json"), join(dir, "absent.json")]) {
      await assert.rejects(readCriteria(invalid), { message: "INGEST_CRITERIA" });
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("help never reads criteria/environment or invokes ingestion", async () => {
  const lines: string[] = [];
  assert.equal(await runCli(["--help"], { environment: {}, readCriteria: async () => assert.fail("no file needed"),
    ingest: async () => assert.fail("no ingestion needed"), out: (line) => { lines.push(line); }, error: () => assert.fail("no error") }), 0);
  assert.match(lines.join(""), /--criteria/);
});

test("CLI passes explicit validated criteria and inherited credentials and emits only stage/count information", async () => {
  const lines: string[] = [];
  const code = await runCli(args, { environment, readCriteria: async () => criteria,
    ingest: async (options) => {
      assert.deepEqual(options, { quarter: "2026-Q1", criteria, mlitApiKey: environment.MLIT_API_KEY });
      return { quarters: 20, receivedRows: 80, acceptedRows: 40, excludedRows: 40 };
    }, out: (line) => { lines.push(line); }, error: () => assert.fail("must succeed") });
  assert.equal(code, 0);
  assert.deepEqual(lines.map((line) => JSON.parse(line)), [
    { stage: "collect" }, { stage: "completed", quarters: 20, receivedRows: 80, acceptedRows: 40, excludedRows: 40 },
  ]);
  assert.equal(lines.join("").includes("SYNTHETIC"), false);
});

test("CLI catches raw exceptions and structured failures without leaking source, headers, keys, or criteria paths", async () => {
  for (const failure of [new Error("SYNTHETIC_SERVICE Authorization: secret PRIVATE_ADDRESS"), new IngestError("INGEST_MLIT_AUTH"), new IngestError("INGEST_PUBLISH")]) {
    const lines: string[] = [];
    const code = await runCli(args, { environment, readCriteria: async () => criteria,
      ingest: async () => { throw failure; }, out: () => {}, error: (line) => { lines.push(line); } });
    assert.equal(code, 1);
    assert.deepEqual(lines.map((line) => JSON.parse(line)), [{ stage: "failed", code: failure instanceof IngestError ? failure.code : "INGEST_FAILED" }]);
  }
});

test("missing credentials and invalid criteria exit before collection", async () => {
  for (const patch of [{ environment: {} }, { readCriteria: async () => { throw new Error("PRIVATE_PATH"); } }]) {
    const errors: string[] = [];
    assert.equal(await runCli(args, { environment, readCriteria: async () => criteria, ...patch,
      ingest: async () => assert.fail("must validate first"), out: () => {}, error: (line) => { errors.push(line); } }), 1);
    assert.equal(errors.join("").includes("PRIVATE"), false);
  }
});
