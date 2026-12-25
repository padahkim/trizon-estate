import { inCollectionScope, matchesDesired } from "./conditions.ts";
import { identityKey } from "./judge.ts";
import type { CutEvent, CutKind, Observation, RentalStore } from "./store.ts";
import type { RentalRow } from "./types.ts";
import { normalizeText } from "./values.ts";

interface Retention { fromRun: number; toRun: number; compared: number; sameId: number; sharedSource: number }
interface DetailedCut extends CutEvent { building: string; detailUrl: string }
export interface ObservationReport {
  runs: { complete: number; incomplete: number; halted: number; running: number; reasons: Record<string, number>; completeDays: number; lastComplete: string | null };
  halt: { reason: string; at: string } | null;
  retention: Retention[];
  latest: { collected: number; desired: number; desiredS: number; studioExtra: number; unknownTotal: number; layouts: Record<string, number> } | null;
  cuts: Record<CutKind, { total: number; desired: number }>;
  recent: DetailedCut[];
}

const toRow = (seen: Observation): RentalRow => ({ ...seen, id: seen.listingId });

function uniqueByIdentity(seen: Observation[]): Map<string, Observation> {
  const groups = Map.groupBy(seen, identityKey);
  return new Map([...groups].filter(([, group]) => group.length === 1).map(([key, [only]]) => [key, only]));
}

function compareRuns(fromRun: number, toRun: number, before: Observation[], after: Observation[]): Retention {
  const result: Retention = { fromRun, toRun, compared: 0, sameId: 0, sharedSource: 0 };
  const next = uniqueByIdentity(after);
  for (const [key, old] of uniqueByIdentity(before)) {
    const current = next.get(key);
    if (!current) continue;
    result.compared += 1;
    if (current.listingId === old.listingId) result.sameId += 1;
    if (current.sourceIds.some((id) => old.sourceIds.includes(id))) result.sharedSource += 1;
  }
  return result;
}

export function buildReport(store: RentalStore): ObservationReport {
  // A second start on the same day sends no request and is not an observation.
  const runs = store.listRuns().filter((run) => run.reason !== "ALREADY_RAN");
  const complete = runs.filter((run) => run.status === "complete");
  const observations = store.loadHistory().flatMap((entry) => entry.observations);
  const byRun = Map.groupBy(observations, (seen) => seen.runId);
  const seenIn = (runId: number) => byRun.get(runId) ?? [];
  const reasons: Record<string, number> = {};
  for (const { reason } of runs) if (reason) reasons[reason] = (reasons[reason] ?? 0) + 1;
  const count = (status: string) => runs.filter((run) => run.status === status).length;

  const last = complete.at(-1);
  let latest: ObservationReport["latest"] = null;
  if (last) {
    const rows = seenIn(last.id).map(toRow).filter((row) => inCollectionScope(row) !== "out");
    const inRange = rows.filter((row) => inCollectionScope(row) === "in");
    const desired = rows.filter((row) => matchesDesired(row));
    const layouts: Record<string, number> = {};
    for (const { layout } of inRange) layouts[layout] = (layouts[layout] ?? 0) + 1;
    latest = { collected: inRange.length, desired: desired.length, desiredS: desired.filter((row) => /^1S/.test(row.layout)).length,
      studioExtra: rows.filter((row) => matchesDesired(row, { includeStudio: true })).length - desired.length,
      unknownTotal: rows.length - inRange.length, layouts };
  }

  const cuts: ObservationReport["cuts"] = { confirmed: { total: 0, desired: 0 }, relisted: { total: 0, desired: 0 }, "initial-cost": { total: 0, desired: 0 } };
  const events = store.listEvents().map((event) => {
    const seen = seenIn(event.runId).find((item) => item.listingId === event.listingId)!;
    cuts[event.kind].total += 1;
    if (matchesDesired(toRow(seen))) cuts[event.kind].desired += 1;
    return { ...event, building: seen.building, detailUrl: seen.detailUrl };
  });

  return {
    runs: { complete: complete.length, incomplete: count("incomplete"), halted: count("halted"), running: count("running"), reasons,
      completeDays: new Set(complete.map((run) => run.dayJst)).size, lastComplete: last?.finishedAt ?? null },
    halt: store.getHalt(),
    retention: complete.slice(1).map((run, i) => compareRuns(complete[i].id, run.id, seenIn(complete[i].id), seenIn(run.id))),
    latest, cuts, recent: events.slice(-20).reverse(),
  };
}

const labels: Record<CutKind, string> = { confirmed: "확정 인하", relisted: "재등록 추정", "initial-cost": "초기비용 인하" };
const ratio = (part: number, whole: number) => whole === 0 ? "비교 불가" : `${part}/${whole} (${(part / whole * 100).toFixed(1)}%)`;
const yen = (value: number | null) => value === null ? "알 수 없음" : `${value.toLocaleString("ko-KR")}엔`;
const time = (value: string) => `${new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo", dateStyle: "short", timeStyle: "short" }).format(new Date(value))} (일본 시간)`;

export function formatReport(report: ObservationReport, options?: { details?: boolean }): string {
  const { runs, latest, cuts } = report;
  const lines = ["[수집 실행]", `정상 ${runs.complete} · 불완전 ${runs.incomplete} · 중단 ${runs.halted}${runs.running ? ` · 진행 중 ${runs.running}` : ""}`,
    ...Object.entries(runs.reasons).map(([reason, count]) => `  이유 ${reason}: ${count}건`),
    `정상 수집이 있던 날: ${runs.completeDays}일`, `마지막 정상 수집: ${runs.lastComplete ? time(runs.lastComplete) : "없음"}`,
    `현재 중단 상태: ${report.halt ? `예 (${report.halt.reason}, ${time(report.halt.at)})` : "아니요"}`];

  lines.push("", "[매물 ID 유지율]");
  if (runs.complete < 2) lines.push("아직 판단할 수 없음 (정상 수집 2회 이상 필요)");
  else {
    for (const pair of report.retention) {
      lines.push(`실행 ${pair.fromRun} → ${pair.toRun}: 매물 ID ${ratio(pair.sameId, pair.compared)} · 광고 ID 겹침 ${ratio(pair.sharedSource, pair.compared)}`);
    }
    lines.push("양쪽 실행에 모두 남아 있는 매물만 비교했으며 사라진 매물은 포함하지 않습니다.");
  }

  lines.push("", "[최근 정상 수집의 매물 수]");
  if (!latest) lines.push("없음");
  else {
    lines.push(`수집 범위 ${latest.collected}건 · 희망 조건 ${latest.desired}건 (S 유형 ${latest.desiredS}건 포함)`,
      `원룸을 켜면 ${latest.studioExtra}건 추가 · 월 합계 해석 불가 ${latest.unknownTotal}건`,
      `구조별: ${Object.entries(latest.layouts).map(([layout, count]) => `${layout} ${count}`).join(", ") || "없음"}`);
  }

  lines.push("", "[인하 판정]");
  if (runs.complete < 2) lines.push("아직 판단할 수 없음 (정상 수집 2회 이상 필요)");
  else {
    for (const kind of Object.keys(labels) as CutKind[]) lines.push(`${labels[kind]} ${cuts[kind].total}건 (희망 조건 ${cuts[kind].desired}건)`);
    if (options?.details) {
      lines.push("", "[최근 판정]", ...report.recent.map((event) =>
        `${labels[event.kind]} · ${normalizeText(event.building)} · ${yen(event.before)} → ${yen(event.after)} · ${event.detailUrl}`));
      if (!report.recent.length) lines.push("없음");
    }
  }
  return lines.join("\n");
}
