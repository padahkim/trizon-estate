import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { acquireLock } from "./lock.ts";

test("excludes a live owner, reclaims a dead one and releases only its own lock", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "rental-lock-test-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, "rental.lock");
  const release = acquireLock(path);
  assert.ok(release);
  assert.equal(readFileSync(path, "utf8"), String(process.pid));
  assert.equal(acquireLock(path), null);
  release();
  release();
  assert.equal(existsSync(path), false);

  writeFileSync(path, "999999999");
  const reclaimed = acquireLock(path);
  assert.ok(reclaimed);
  writeFileSync(path, "1");
  reclaimed();
  assert.equal(readFileSync(path, "utf8"), "1");

  writeFileSync(path, "unreadable");
  assert.equal(acquireLock(path), null);
});
