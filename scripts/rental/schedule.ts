import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

export const LABEL = "local.trizon-estate.rental-collect";
const DEFAULT_TIME = "10:20";
/** Later chances on the same day. They send nothing once the day has been tried. */
const RETRY_HOURS = [4, 8];

const HELP = `임대 자동 수집 (이 맥 전용)
  npm run rental:schedule                  자동 수집 상태 보기
  npm run rental:schedule -- --on [HH:MM]  매일 자동 수집 켜기 또는 시각 바꾸기 (기본 ${DEFAULT_TIME})
  npm run rental:schedule -- --off         자동 수집 끄기 (모은 자료는 그대로)`;

export interface ScheduleDependencies {
  platform?: string;
  home?: string;
  uid?: number;
  root?: string;
  node?: string;
  out?: (line: string) => void;
  sleep?: (ms: number) => Promise<unknown>;
  /** Runs launchctl and resolves to its exit code. */
  launchctl?: (args: string[]) => Promise<number>;
}

async function runLaunchctl(args: string[]): Promise<number> {
  try {
    await promisify(execFile)("/bin/launchctl", args);
    return 0;
  } catch (error) {
    const { code } = error as { code?: unknown };
    return typeof code === "number" ? code : 1;
  }
}

/** The chosen time plus later chances, kept inside the same day. */
export function startTimes(time: string): { hour: number; minute: number }[] | null {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!match) return null;
  const hour = Number(match[1]), minute = Number(match[2]);
  return [0, ...RETRY_HOURS].map((later) => hour + later).filter((value) => value < 24).map((value) => ({ hour: value, minute }));
}

const xml = (text: string) => text.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);

export function launchAgent(options: { node: string; root: string; log: string; times: { hour: number; minute: number }[] }): string {
  // caffeinate keeps an idle Mac awake until the collection ends. A closed lid still sleeps.
  const command = ["/usr/bin/caffeinate", "-i", options.node, join(options.root, "scripts/rental/cli.ts"), "collect", "--scheduled"];
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
${command.map((part) => `    <string>${xml(part)}</string>`).join("\n")}
  </array>
  <key>WorkingDirectory</key>
  <string>${xml(options.root)}</string>
  <key>StartCalendarInterval</key>
  <array>
${options.times.map(({ hour, minute }) => `    <dict><key>Hour</key><integer>${hour}</integer><key>Minute</key><integer>${minute}</integer></dict>`).join("\n")}
  </array>
  <key>StandardOutPath</key>
  <string>${xml(options.log)}</string>
  <key>StandardErrorPath</key>
  <string>${xml(options.log)}</string>
</dict>
</plist>
`;
}

const clock = ({ hour, minute }: { hour: number; minute: number }) => `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;

function installedTimes(plist: string): string {
  return [...plist.matchAll(/<key>Hour<\/key><integer>(\d+)<\/integer><key>Minute<\/key><integer>(\d+)<\/integer>/g)]
    .map(([, hour, minute]) => clock({ hour: Number(hour), minute: Number(minute) })).join(", ");
}

export async function runSchedule(args: string[], deps: ScheduleDependencies = {}): Promise<number> {
  const out = deps.out ?? ((line: string) => console.log(line));
  const launchctl = deps.launchctl ?? runLaunchctl;
  const sleep = deps.sleep ?? pause;
  if (args.length === 1 && args[0] === "--help") { out(HELP); return 0; }
  const mode = args.length === 0 ? "status" : args[0] === "--on" && args.length <= 2 ? "on" : args[0] === "--off" && args.length === 1 ? "off" : null;
  const times = startTimes(mode === "on" ? args[1] ?? DEFAULT_TIME : DEFAULT_TIME);
  if (!mode || !times) { out(`인자를 확인하세요.\n${HELP}`); return 2; }
  if ((deps.platform ?? process.platform) !== "darwin") { out("맥에서만 쓸 수 있습니다."); return 2; }

  const home = deps.home ?? homedir();
  const domain = `gui/${deps.uid ?? process.getuid!()}`, service = `${domain}/${LABEL}`;
  const agents = join(home, "Library", "LaunchAgents"), plist = join(agents, `${LABEL}.plist`);
  const logs = join(home, "Library", "Logs", "personal-rental"), log = join(logs, "collect.log");

  if (mode === "status") {
    const loaded = await launchctl(["print", service]) === 0;
    if (!existsSync(plist) || !loaded) { out("자동 수집이 꺼져 있습니다. 켜기: npm run rental:schedule -- --on"); return 0; }
    out(`자동 수집이 켜져 있습니다. 매일 ${installedTimes(readFileSync(plist, "utf8"))} (하루 한 번만 수집)\n기록: ${log}`);
    return 0;
  }

  // Not loaded is the normal state before the first install, so this result is ignored.
  await launchctl(["bootout", service]);
  if (mode === "off") {
    if (await launchctl(["print", service]) === 0) { out("자동 수집을 끄지 못했습니다. 잠시 뒤 다시 실행하세요."); return 1; }
    rmSync(plist, { force: true });
    out("자동 수집을 껐습니다. 모은 자료는 그대로입니다.");
    return 0;
  }

  mkdirSync(agents, { recursive: true });
  mkdirSync(logs, { recursive: true, mode: 0o700 });
  const content = launchAgent({ node: deps.node ?? process.execPath, root: deps.root ?? resolve(import.meta.dirname, "../.."), log, times });
  writeFileSync(`${plist}.tmp`, content, { mode: 0o644 });
  renameSync(`${plist}.tmp`, plist);
  // Unloading finishes in the background, and loading is refused until it has.
  for (let tries = 0; tries < 5; tries += 1) {
    if (tries > 0) await sleep(1000);
    if (await launchctl(["bootstrap", domain, plist]) === 0) {
      out(`자동 수집을 켰습니다. 매일 ${clock(times[0])}에 수집합니다.`);
      if (times.length > 1) out(`그때 맥이 꺼져 있거나 인터넷이 안 되면 ${times.slice(1).map(clock).join(", ")}에 다시 시도합니다. 하루 한 번만 수집합니다.`);
      out(`기록: ${log}`);
      return 0;
    }
  }
  rmSync(plist, { force: true });
  out("자동 수집을 등록하지 못했습니다 (launchctl). 맥 화면에 로그인한 터미널에서 다시 실행하세요.");
  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await runSchedule(process.argv.slice(2));
