import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, readdir, realpath, rm, symlink, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { prepareRuntime, watchRuntime, runNext } from "./run-next.ts";

async function fixture(t: { after: (fn: () => Promise<void>) => void }) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "trizon-runtime-test-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "src/app"), { recursive: true });
  await mkdir(join(root, "public"));
  await mkdir(join(root, "node_modules/next/dist/bin"), { recursive: true });
  await writeFile(join(root, "package.json"), '{"type":"module"}');
  await writeFile(join(root, "tsconfig.json"), "{}");
  await writeFile(join(root, "src/app/page.tsx"), "export default function Page() { return null }");
  return { root, target: join(root, ".runtime/app") };
}

test("copies only approved sources, public assets and explicit settings without following links", async (t) => {
  const { root, target } = await fixture(t);
  // Synthetic names only: no user environment files are opened by these tests.
  for (const name of [".env", ".env.local", "secret.env", ".git", ".aws", ".codex", ".vscode"]) {
    await mkdir(join(root, "src", name));
    await writeFile(join(root, "src", name, "hidden.ts"), "must not copy");
  }
  await writeFile(join(root, "public/map.json"), "{}");
  await writeFile(join(root, "public/leak.env"), "synthetic");
  await writeFile(join(root, "src/leak.txt"), "synthetic");
  await symlink(join(root, "package.json"), join(root, "src/linked.ts"));
  await prepareRuntime(root, target);
  assert.deepEqual((await readdir(join(target, "src"))).sort(), ["app"]);
  assert.deepEqual(await readdir(join(target, "public")), ["map.json"]);
  assert.equal(await readFile(join(target, "src/app/page.tsx"), "utf8"), "export default function Page() { return null }");
  assert.equal(await readFile(join(target, "node_modules/next/dist/bin/next")).catch(() => "missing"), "missing");
  assert.deepEqual((await readdir(target)).sort(), ["node_modules", "package.json", "public", "src", "tsconfig.json"]);
});

test("synchronizes edits and deletion while preserving the production build for start", async (t) => {
  const { root, target } = await fixture(t);
  await prepareRuntime(root, target);
  await mkdir(join(target, ".next"));
  await writeFile(join(target, ".next/BUILD_ID"), "production-build");
  await writeFile(join(root, "public/stale.svg"), "<svg/>");
  await prepareRuntime(root, target);
  await rm(join(root, "public/stale.svg"));
  await writeFile(join(root, "src/app/page.tsx"), "updated");
  await prepareRuntime(root, target);
  assert.equal(await readFile(join(target, "src/app/page.tsx"), "utf8"), "updated");
  await assert.rejects(access(join(target, "public/stale.svg")));
  assert.equal(await readFile(join(target, ".next/BUILD_ID"), "utf8"), "production-build");
});

test("rejects unsafe runtime locations and linked runtime ancestors", async (t) => {
  const { root, target } = await fixture(t);
  await assert.rejects(prepareRuntime(root, root));
  await mkdir(join(root, "elsewhere"));
  await symlink(join(root, "elsewhere"), join(root, ".runtime"));
  await assert.rejects(prepareRuntime(root, target));
});

test("dev watcher mirrors source/public/settings edits and stops cleanly", async (t) => {
  const { root, target } = await fixture(t);
  await prepareRuntime(root, target);
  const stop = watchRuntime(root, target);
  t.after(async () => stop());
  await writeFile(join(root, "src/app/page.tsx"), "changed in dev");
  await writeFile(join(root, "public/new.svg"), "<svg/>");
  await writeFile(join(root, "tsconfig.json"), '{"compilerOptions":{"strict":true}}');
  await assertEventually(async () => {
    assert.equal(await readFile(join(target, "src/app/page.tsx"), "utf8"), "changed in dev");
    assert.equal(await readFile(join(target, "public/new.svg"), "utf8"), "<svg/>");
    assert.equal(await readFile(join(target, "tsconfig.json"), "utf8"), '{"compilerOptions":{"strict":true}}');
  });
  await rm(join(root, "public/new.svg"));
  await assertEventually(async () => { await assert.rejects(access(join(target, "public/new.svg"))); });
  stop();
});

test("runs local Next build/start from the same isolated runtime and propagates exit codes", async (t) => {
  const { root, target } = await fixture(t);
  await writeFile(join(root, "node_modules/next/dist/bin/next"), `
    import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
    const mode = process.argv[2];
    if (mode === 'build') { mkdirSync('.next', {recursive:true}); writeFileSync('.next/BUILD_ID', 'test'); }
    writeFileSync(mode + '.json', JSON.stringify({cwd:process.cwd(), args:process.argv.slice(2), built:existsSync('.next/BUILD_ID')}));
    process.exit(mode === 'start' ? 7 : 0);
  `);
  assert.equal(await runNext("build", [], { root }), 0);
  assert.equal(await runNext("start", ["--port", "3101"], { root }), 7);
  const result = JSON.parse(await readFile(join(target, "start.json"), "utf8"));
  assert.equal(result.cwd, target);
  assert.deepEqual(result.args, ["start", "--port", "3101"]);
  assert.equal(result.built, true);
  await assert.rejects(runNext("build", [], { root, demo: true }));
  await assert.rejects(runNext("dev", [root], { root }));
});

test("does not forward operator secrets to Next and enables demo only for dev", async (t) => {
  const { root, target } = await fixture(t);
  await writeFile(join(root, "node_modules/next/dist/bin/next"), `
    import { writeFileSync } from 'node:fs';
    writeFileSync('environment.json', JSON.stringify({
      demo: process.env.TRIZON_DEMO,
      mlit: process.env.MLIT_API_KEY,
      service: process.env.SUPABASE_SERVICE_ROLE_KEY,
      public: process.env.NEXT_PUBLIC_SYNTHETIC,
    }));
  `);
  const names = ["MLIT_API_KEY", "SUPABASE_SERVICE_ROLE_KEY", "NEXT_PUBLIC_SYNTHETIC", "TRIZON_DEMO"];
  const previous = names.map((name) => process.env[name]);
  t.after(() => names.forEach((name, index) => {
    if (previous[index] === undefined) delete process.env[name];
    else process.env[name] = previous[index];
  }));
  names.forEach((name) => { process.env[name] = "synthetic-operator-marker"; });
  assert.equal(await runNext("dev", [], { root, demo: true }), 0);
  assert.deepEqual(JSON.parse(await readFile(join(target, "environment.json"), "utf8")), { demo: "1" });
  assert.equal(await runNext("build", [], { root }), 0);
  assert.deepEqual(JSON.parse(await readFile(join(target, "environment.json"), "utf8")), {});
});

test("rejects project-directory overrides and environment injection flags", async (t) => {
  const { root } = await fixture(t);
  for (const args of [["--dir", root], ["--", root], ["--port", "3100", root], ["--env-file", "synthetic"]]) {
    await assert.rejects(runNext("dev", args, { root }));
  }
});

test("replaces destination links without following them and avoids rewriting unchanged sources", async (t) => {
  const { root, target } = await fixture(t);
  await prepareRuntime(root, target);
  const { stat } = await import("node:fs/promises");
  const before = (await stat(join(target, "src/app/page.tsx"))).mtimeMs;
  await prepareRuntime(root, target);
  assert.equal((await stat(join(target, "src/app/page.tsx"))).mtimeMs, before);
  await rm(join(target, "src"), { recursive: true });
  await mkdir(join(root, "untouched"));
  await writeFile(join(root, "untouched/marker.ts"), "keep");
  await symlink(join(root, "untouched"), join(target, "src"));
  await prepareRuntime(root, target);
  assert.equal(await readFile(join(root, "untouched/marker.ts"), "utf8"), "keep");
  assert.equal(await readFile(join(target, "src/app/page.tsx"), "utf8"), "export default function Page() { return null }");
});

test("refuses a linked build directory before Next can traverse it", async (t) => {
  const { root, target } = await fixture(t);
  await prepareRuntime(root, target);
  await mkdir(join(root, "outside-build"));
  await symlink(join(root, "outside-build"), join(target, ".next"));
  await assert.rejects(prepareRuntime(root, target));
});

async function assertEventually(assertion: () => Promise<void>) {
  for (let attempt = 0; attempt < 50; attempt++) {
    try { await assertion(); return; } catch (error) {
      if (attempt === 49) throw error;
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
  }
}

test("rental mode exists only for local runs and never inherits its settings", async (t) => {
  const { root } = await fixture(t);
  await writeFile(join(root, "node_modules/next/dist/bin/next"), `require("node:fs").writeFileSync("seen.json", JSON.stringify({ args: process.argv.slice(2), on: process.env.TRIZON_RENTAL, db: process.env.TRIZON_RENTAL_DB }))`);
  process.env.TRIZON_RENTAL = "1";
  process.env.TRIZON_RENTAL_DB = "/inherited";
  t.after(async () => { delete process.env.TRIZON_RENTAL; delete process.env.TRIZON_RENTAL_DB; });
  const seen = async () => JSON.parse(await readFile(join(root, ".runtime/app/seen.json"), "utf8"));
  assert.equal(await runNext("start", [], { root }), 0);
  assert.deepEqual(await seen(), { args: ["start"] });
  assert.equal(await runNext("dev", ["--port", "3100"], { root, rental: true, rentalDb: "/tmp/x.sqlite" }), 0);
  assert.deepEqual(await seen(), { args: ["dev", "--port", "3100", "--hostname", "127.0.0.1"], on: "1", db: "/tmp/x.sqlite" });
  await assert.rejects(runNext("build", [], { root, rental: true }));
  await assert.rejects(runNext("dev", ["-H", "0.0.0.0"], { root, rental: true }));
  await assert.rejects(runNext("dev", [], { root, rental: true, rentalDb: "relative" }));
  await assert.rejects(runNext("dev", [], { root, rentalDb: "/tmp/x.sqlite" }));
});
