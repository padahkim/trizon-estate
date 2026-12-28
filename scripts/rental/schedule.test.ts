import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { LABEL, launchAgent, runSchedule, startTimes } from "./schedule.ts";

function setup(t: TestContext, { refuse = 0 } = {}) {
  const home = mkdtempSync(join(tmpdir(), "rental-schedule-test-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const calls: string[] = [], lines: string[] = [];
  let loaded = false;
  const launchctl = async ([command, ...rest]: string[]) => {
    calls.push([command, ...rest].join(" "));
    if (command === "print") return loaded ? 0 : 113;
    if (command === "bootout") { const was = loaded; loaded = false; return was ? 0 : 3; }
    if (refuse > 0) { refuse -= 1; return 5; }
    loaded = true;
    return 0;
  };
  const run = (args: string[], platform = "darwin") => runSchedule(args, {
    platform, home, uid: 501, root: "/Users/x/a & b", node: "/opt/node", out: (line) => lines.push(line), sleep: async () => {}, launchctl,
  });
  return { home, calls, lines, run, plist: join(home, "Library/LaunchAgents", `${LABEL}.plist`) };
}

test("adds later chances only within the same day", () => {
  assert.deepEqual(startTimes("10:20"), [{ hour: 10, minute: 20 }, { hour: 14, minute: 20 }, { hour: 18, minute: 20 }]);
  assert.deepEqual(startTimes("9:05")!.map((time) => time.hour), [9, 13, 17]);
  assert.deepEqual(startTimes("23:50"), [{ hour: 23, minute: 50 }]);
  for (const bad of ["", "24:00", "10:60", "10", "10:5", " 10:20", "10:20;ls"]) assert.equal(startTimes(bad), null, bad);
});

test("turning on writes one agent that runs only the scheduled collection", async (t) => {
  const { run, calls, lines, plist } = setup(t);
  assert.equal(await run(["--on", "09:10"]), 0);
  const content = readFileSync(plist, "utf8");
  assert.deepEqual([...content.matchAll(/^ {4}<string>(.*)<\/string>$/gm)].map((match) => match[1]),
    ["/usr/bin/caffeinate", "-i", "/opt/node", "/Users/x/a &amp; b/scripts/rental/cli.ts", "collect", "--scheduled"]);
  assert.doesNotMatch(content, /RunAtLoad|KeepAlive|EnvironmentVariables/);
  assert.deepEqual(calls, [`bootout gui/501/${LABEL}`, `bootstrap gui/501 ${plist}`]);
  assert.match(lines.join("\n"), /매일 09:10에 수집/);
  assert.equal(await run([]), 0);
  assert.match(lines.at(-1)!, /09:10, 13:10, 17:10/);
  assert.equal(await run(["--on", "11:00"]), 0);
  assert.match(readFileSync(plist, "utf8"), /<integer>11<\/integer>/);
});

test("waits for a previous agent to unload, and leaves nothing behind when refused", async (t) => {
  const slow = setup(t, { refuse: 2 });
  assert.equal(await slow.run(["--on"]), 0);
  const refused = setup(t, { refuse: 99 });
  assert.equal(await refused.run(["--on"]), 1);
  assert.equal(existsSync(refused.plist), false);
});

test("turning off removes the agent, and repeating it is harmless", async (t) => {
  const { run, plist, lines } = setup(t);
  await run(["--on"]);
  assert.equal(await run(["--off"]), 0);
  assert.equal(existsSync(plist), false);
  assert.equal(await run(["--off"]), 0);
  assert.equal(await run([]), 0);
  assert.match(lines.at(-1)!, /꺼져 있습니다/);
});

test("rejects bad arguments and other systems before touching anything", async (t) => {
  const { home, run, calls } = setup(t);
  for (const args of [["--on", "25:00"], ["--on", "10:00", "x"], ["--off", "x"], ["now"]]) assert.equal(await run(args), 2, args.join(" "));
  assert.equal(await run(["--on"], "linux"), 2);
  assert.equal(await run(["--help"]), 0);
  assert.deepEqual(calls, []);
  assert.equal(existsSync(join(home, "Library")), false);
});

test("the agent file never contains raw markup from paths", () => {
  assert.doesNotMatch(launchAgent({ node: "/n", root: "/a<b>", log: "/l&", times: startTimes("1:00")! }), /a<b>|\/l&</);
});
