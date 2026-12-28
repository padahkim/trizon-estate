import { lookup } from "node:dns/promises";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { collect } from "./collect.ts";
import type { CollectResult } from "./collect.ts";
import { createPoliteClient } from "./fetch.ts";
import type { PoliteClient } from "./fetch.ts";
import { acquireLock } from "./lock.ts";
import { buildReport, formatReport } from "./report.ts";
import { defaultDatabasePath, openStore } from "./store.ts";

const HELP = `개인용 임대 수집기 (이 컴퓨터 전용)
  npm run rental:collect               신주쿠구 전체 목록을 하루 1회 수집 (약 20분)
  npm run rental:schedule              매일 자동 수집 켜기·끄기 (맥)
  npm run rental:report [-- --details] 관측 결과 보기 (요청 없음)
  npm run rental:app                   수집한 매물을 조건으로 찾는 화면
  npm run rental:resume -- --confirm   중단 이유를 확인한 뒤 수집 재개 허용
공통 옵션: --db <절대 경로>, --help
종료 코드: 0 완료, 1 불완전, 2 잘못된 인자, 3 중단`;

type Command = "collect" | "report" | "resume";
interface Options { command: Command; db: string | null; flag: boolean }
interface CliDependencies { home?: string; out?: (line: string) => void; now?: () => Date; client?: () => PoliteClient;
  /** Resolves when the site name can be looked up. Used only by scheduled runs. */
  online?: () => Promise<boolean>; sleep?: (ms: number) => Promise<unknown> }

function parseOptions(args: string[]): Options | "help" | null {
  if (args.includes("--help")) return "help";
  const [command, ...rest] = args;
  if (command !== "collect" && command !== "report" && command !== "resume") return null;
  const flagName = { collect: "--scheduled", report: "--details", resume: "--confirm" }[command];
  const options: Options = { command, db: null, flag: false };
  for (let i = 0; i < rest.length; i += 1) {
    if (rest[i] === "--db" && options.db === null && rest[i + 1] && isAbsolute(rest[i + 1])) options.db = rest[++i];
    else if (rest[i] === flagName && !options.flag) options.flag = true;
    else return null;
  }
  return options;
}

const isOnline = () => lookup("suumo.jp").then(() => true, () => false);
const jstDay = (now: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(now);
const ONLINE_CHECKS = 30;

/**
 * A failed attempt uses up the day, and a Mac that just woke has no network for a while.
 * So a scheduled run first waits up to five minutes, without contacting the site.
 */
async function readyForScheduledRun(path: string, deps: CliDependencies, out: (line: string) => void): Promise<boolean> {
  const now = deps.now ?? (() => new Date());
  if (existsSync(path)) {
    const store = openStore(path);
    try {
      if (store.lastRequestedDay() === jstDay(now())) return false;
      // The collection reports the halt itself and sends nothing, so there is no network to wait for.
      if (store.getHalt()) return true;
    } finally { store.close(); }
  }
  out(`[${now().toISOString()}] 자동 수집 시작`);
  for (let check = 1; !await (deps.online ?? isOnline)(); check += 1) {
    if (check === ONLINE_CHECKS) {
      out("인터넷에 연결되지 않아 수집하지 않았습니다. 오늘 횟수는 쓰지 않았습니다.");
      return false;
    }
    await (deps.sleep ?? sleep)(10_000);
  }
  return true;
}

const liveClient = () => createPoliteClient({ fetch, sleep: (ms) => sleep(ms), now: Date.now, random: Math.random });

function describe(result: CollectResult): string {
  if (result.outcome === "already-ran") return "오늘은 이미 수집을 시도했습니다. 요청하지 않았습니다.";
  if (result.outcome === "already-halted") return `수집이 중단된 상태입니다 (${result.reason}). 요청하지 않았습니다. 이유를 확인한 뒤 npm run rental:resume -- --confirm 으로만 재개합니다.`;
  const progress = `페이지 ${result.pages}/${result.lastPage ?? "?"} · 매물 ${result.rows}건`;
  if (result.outcome === "halted") return `중단 (${result.reason}) · ${progress}. 사용자가 확인할 때까지 다시 요청하지 않습니다.`;
  if (result.outcome === "incomplete") return `불완전 (${result.reason}) · ${progress}. 관측 이력은 바꾸지 않았습니다.`;
  const { events } = result;
  return `정상 수집 · ${progress} · 페이지 간 중복 ${result.duplicates}건 · 저장 ${result.stored}건\n`
    + `확정 인하 ${events.confirmed}건 · 재등록 추정 ${events.relisted}건 · 초기비용 인하 ${events["initial-cost"]}건`;
}

async function runCollect(path: string, deps: CliDependencies, out: (line: string) => void): Promise<number> {
  const store = openStore(path);
  let release: (() => void) | null = null;
  try {
    release = acquireLock(`${path}.lock`);
    if (!release) {
      out("다른 수집이 실행 중이거나 잠금 파일을 확인할 수 없습니다. 요청하지 않았습니다.");
      return 1;
    }
    const held = release;
    const stop = (signal: NodeJS.Signals) => { held(); process.exit(signal === "SIGINT" ? 130 : 143); };
    process.once("SIGINT", stop).once("SIGTERM", stop);
    try {
      const result = await collect({ store, client: (deps.client ?? liveClient)(), now: deps.now ?? (() => new Date()),
        onPage: (page, last) => { if (page === 1 || page % 10 === 0 || page === last) out(`${page}/${last}페이지`); } });
      out(describe(result));
      return { complete: 0, "already-ran": 0, incomplete: 1, halted: 3, "already-halted": 3 }[result.outcome];
    } finally {
      process.off("SIGINT", stop).off("SIGTERM", stop);
    }
  } finally {
    release?.();
    store.close();
  }
}

export async function runCli(args: string[], deps: CliDependencies = {}): Promise<number> {
  const out = deps.out ?? ((line: string) => console.log(line));
  const options = parseOptions(args);
  if (options === "help") { out(HELP); return 0; }
  if (!options) { out(`인자를 확인하세요.\n${HELP}`); return 2; }
  const path = options.db ?? defaultDatabasePath(deps.home ?? homedir());
  try {
    if (options.command === "collect" && options.flag && !await readyForScheduledRun(path, deps, out)) return 0;
    if (options.command === "collect") return await runCollect(path, deps, out);
    if (!existsSync(path)) { out("수집 기록이 없습니다"); return 0; }
    const store = openStore(path);
    try {
      if (options.command === "report") { out(formatReport(buildReport(store), { details: options.flag })); return 0; }
      const halt = store.getHalt();
      if (!halt) { out("중단 상태가 아닙니다."); return 0; }
      if (!options.flag) { out(`중단 이유: ${halt.reason} (${halt.at}). 재개하려면 --confirm 을 붙이세요.`); return 3; }
      store.clearHalt((deps.now ?? (() => new Date()))());
      out("중단을 해제했습니다. 다음 수집부터 요청합니다.");
      return 0;
    } finally { store.close(); }
  } catch {
    // Database errors can contain local paths or values; keep the message fixed.
    out("로컬 수집 자료를 열거나 처리하지 못했습니다 (LOCAL_STORE).");
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await runCli(process.argv.slice(2));
