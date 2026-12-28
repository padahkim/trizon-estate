"use client";

import { useEffect, useMemo, useState } from "react";
import { EMPTY_FILTERS, filtersToQuery, MY_FILTERS, parseQuery, SORT_LABELS, SORTS, type CollectionProblem, type PricePoint, type RentalFilters, type RentalItem, type RentalPage, type RentalResult, type Sort } from "@/lib/rental/contract";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { RentalFilterForm } from "./rental-filters";

const STORAGE_KEY = "trizon-rental-filters";

function savedFilters(): RentalFilters {
  try {
    return parseQuery(new URLSearchParams(window.localStorage.getItem(STORAGE_KEY) ?? ""))?.filters ?? EMPTY_FILTERS;
  } catch { return EMPTY_FILTERS; }
}

function saveFilters(query: string) {
  try { window.localStorage.setItem(STORAGE_KEY, query); } catch { /* Remembering conditions is optional. */ }
}

const man = (yen: number | null) => yen === null ? "금액 문의" : `${(yen / 10_000).toLocaleString("ko-KR", { maximumFractionDigits: 2 })}만 엔`;
const cost = (yen: number | null) => yen === 0 ? "없음" : yen === null ? "확인 필요" : man(yen);
const day = (iso: string) => `${Number(iso.slice(5, 7))}월 ${Number(iso.slice(8, 10))}일`;
const collected = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Tokyo", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

function Message({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div role="status" className="rounded-2xl border border-border px-5 py-6">
      <p className="text-base font-[540] text-foreground">{title}</p>
      <p className="mt-1 text-sm text-muted-foreground">{children}</p>
    </div>
  );
}

const Command = ({ children }: { children: string }) => <code className="rounded bg-secondary px-1.5 py-0.5 font-mono text-[13px] text-foreground">{children}</code>;

function History({ id }: { id: string }) {
  const [points, setPoints] = useState<PricePoint[] | "failed" | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    fetch(`/api/rental/history?id=${id}`, { signal: abort.signal })
      .then((response) => { if (!response.ok) throw new Error(); return response.json(); })
      .then(setPoints).catch(() => { if (!abort.signal.aborted) setPoints("failed"); });
    return () => abort.abort();
  }, [id]);
  if (points === null) return <p>이력을 불러오는 중</p>;
  if (points === "failed") return <p>이력을 불러오지 못했습니다</p>;
  return (
    <ol className="flex flex-col gap-1 tabular-nums" aria-label="관측한 월 합계">
      {points.map((point, index) => (
        <li key={`${point.from}-${point.to}-${index}`}>{point.from === point.to ? day(point.from) : `${day(point.from)}~${day(point.to)}`} · <span className="text-foreground">{man(point.total)}</span></li>
      ))}
    </ol>
  );
}

function Listing({ item }: { item: RentalItem }) {
  const [open, setOpen] = useState(false);
  const [nearest, ...others] = item.access.split(" · ");
  return (
    <li className="border-b border-border py-4 last:border-b-0">
      <div className="flex min-w-0 items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 lang="ja" className="text-base leading-[1.4] font-[540] text-foreground">{item.building}</h3>
          <p className="mt-1 text-sm text-foreground tabular-nums">
            <span lang="ja">{item.layout}</span> · {item.areaM2}㎡ · <span lang="ja">{item.floor || "층 미상"}</span> · {item.ageYears === null ? "연수 미상" : item.ageYears === 0 ? "신축" : `${item.ageYears}년`}
          </p>
          <p lang="ja" className="mt-0.5 text-[13px] text-muted-foreground">{nearest || item.address}</p>
        </div>
        <div className="shrink-0 text-right tabular-nums">
          <p className="text-[20px] leading-[1.2] font-[540] tracking-[-0.02em] whitespace-nowrap text-foreground">{man(item.total)}</p>
          {item.cut && item.total !== null && (
            <>
              <p className="mt-1 text-sm whitespace-nowrap text-[#e2c9fa]">−{(item.cut.before - item.total).toLocaleString("ko-KR")}엔 · {item.cut.percent.toFixed(1)}%</p>
              <p className="text-[13px] whitespace-nowrap text-muted-foreground">이전 <s>{man(item.cut.before)}</s></p>
              <p className="text-[13px] whitespace-nowrap text-muted-foreground">{day(item.cut.day)}에 확인</p>
            </>
          )}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {item.cut && <span className="rounded-full border border-input px-2.5 py-0.5 text-[13px] text-foreground">{item.cut.kind === "confirmed" ? "확정 인하" : "재등록 추정"}</span>}
        {item.initialCut && <span className="rounded-full border border-input px-2.5 py-0.5 text-[13px] text-foreground">초기비용 인하</span>}
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="min-h-11 rounded-full px-2 text-sm text-foreground underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background">
          {open ? "접기" : "자세히"}
        </button>
        <a href={item.url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center rounded-full px-2 text-sm text-foreground underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background">
          SUUMO에서 보기
        </a>
      </div>
      {open && (
        <div className="mt-2 grid gap-3 rounded-xl bg-secondary px-4 py-3 text-sm text-muted-foreground sm:grid-cols-2">
          <div className="tabular-nums">
            <p>야칭 {man(item.rent)} · 관리비 {cost(item.fee)}</p>
            <p>시키킹 {cost(item.deposit)} · 레이킹 {cost(item.keyMoney)}</p>
            {item.initialCutDetail && <p className="text-foreground">초기비용 인하: {item.initialCutDetail.replace("보증금", "시키킹").replace("사례금", "레이킹")}</p>}
            <p lang="ja" className="mt-1">{item.address}</p>
            {others.map((access) => <p lang="ja" key={access}>{access}</p>)}
          </div>
          <div>
            <p>{day(item.firstDay)}부터 관측</p>
            <History id={item.id} />
            {item.cut?.kind === "relisted" && <p className="mt-1">층·구조·면적이 같은 이전 광고와 비교했습니다. 같은 집이 아닐 수 있습니다.</p>}
          </div>
        </div>
      )}
    </li>
  );
}

function Empty({ problem }: { problem: CollectionProblem | null }) {
  if (problem?.status === "halted") {
    return <Message title="첫 수집이 막혔습니다">{day(problem.day)}에 SUUMO가 요청을 거부해 수집을 멈췄습니다 ({problem.reason}). 브라우저에서 SUUMO가 열리는지 확인한 뒤 <Command>npm run rental:resume -- --confirm</Command>으로 재개하세요.</Message>;
  }
  if (problem?.status === "incomplete") {
    return <Message title="첫 수집을 끝내지 못했습니다">{day(problem.day)} 수집이 도중에 멈췄습니다 ({problem.reason}). 하루 한 번만 요청하므로 다음 날 다시 수집하세요.</Message>;
  }
  if (problem) return <Message title="첫 수집이 진행 중입니다">20분쯤 걸립니다. 터미널이 닫혀 있다면 수집이 도중에 끊긴 것입니다.</Message>;
  return <Message title="아직 수집한 매물이 없습니다">맥 터미널에서 <Command>npm run rental:collect</Command>를 실행하세요. 20분쯤 걸립니다.</Message>;
}

function Problem({ data }: { data: RentalPage }) {
  if (!data.problem) return null;
  const { status, day: when } = data.problem;
  return (
    <p role="alert" className="rounded-xl border border-destructive px-4 py-3 text-sm text-foreground">
      {status === "running" ? "지금 수집 중이거나 수집이 도중에 끊겼습니다." : status === "halted" ? `${day(when)}에 SUUMO가 요청을 거부해 수집을 멈췄습니다.` : `${day(when)} 수집을 끝내지 못했습니다.`} 아래는 마지막 정상 수집 결과입니다.
    </p>
  );
}

export default function RentalPanel() {
  const [filters, setFilters] = useState(savedFilters);
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [resetKey, setResetKey] = useState(0);
  const [result, setResult] = useState<RentalResult | null>(null);
  const [loading, setLoading] = useState(true);
  const query = useMemo(() => filtersToQuery(filters).toString(), [filters]);

  useEffect(() => {
    saveFilters(query);
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const response = await fetch(`/api/rental?${query}${query && "&"}page=${page}`, { signal: abort.signal });
        if (!response.ok) throw new Error();
        setResult(await response.json());
      } catch {
        if (abort.signal.aborted) return;
        setResult({ state: "unavailable" });
      }
      setLoading(false);
    }, 200);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [query, page, attempt]);

  const change = (next: RentalFilters) => { setFilters(next); setPage(1); };
  const resetFilters = (next: RentalFilters) => { change(next); setResetKey((k) => k + 1); };
  const preset = (next: RentalFilters) => resetFilters({ ...next, dropsOnly: filters.dropsOnly, sort: filters.sort });
  const data = result?.state === "ready" ? result : null;

  return (
    <section aria-label="신주쿠구 임대 매물" className="flex min-w-0 flex-col gap-5">
      {data && (
        <p className="text-[13px] text-muted-foreground tabular-nums">
          마지막 정상 수집 {collected.format(new Date(data.collectedAt))}
        </p>
      )}
      <RentalFilterForm filters={filters} onChange={change} resetKey={resetKey} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="secondary" onClick={() => preset(MY_FILTERS)}>내 조건 넣기</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => resetFilters(EMPTY_FILTERS)}>초기화</Button>
      </div>

      {result === null ? <p role="status" className="py-6 text-base text-muted-foreground">매물을 불러오는 중</p>
        : result.state === "empty" ? <Empty problem={result.problem} />
        : result.state === "outdated" ? <Message title="자료 형식을 갱신해야 합니다">맥 터미널에서 <Command>npm run rental:report</Command>를 한 번 실행한 뒤 새로고침하세요.</Message>
        : result.state === "unavailable" ? (
          <div role="alert" className="flex flex-col items-start gap-3 rounded-2xl border border-destructive px-5 py-6">
            <p className="text-base text-foreground">매물을 불러오지 못했습니다</p>
            <Button type="button" variant="outline" onClick={() => setAttempt(attempt + 1)}>다시 시도</Button>
          </div>
        ) : (
          <>
            <Problem data={result} />
            <div className="flex flex-wrap items-end justify-between gap-3 border-t border-border pt-4">
              <div aria-live="polite">
                <p className="text-[24px] leading-[1.25] font-[540] tracking-[-0.025em] text-foreground tabular-nums">{result.matched.toLocaleString("ko-KR")}건</p>
                <p className="mt-1 text-sm text-muted-foreground tabular-nums">
                  내린 매물 {result.matchedCuts.toLocaleString("ko-KR")}건{result.medianPerM2 !== null && ` · ㎡당 중앙값 ${result.medianPerM2.toLocaleString("ko-KR")}엔`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div role="group" aria-label="인하 여부" className="inline-flex rounded-full bg-secondary p-1">
                  {[false, true].map((drops) => (
                    <button key={String(drops)} type="button" aria-pressed={filters.dropsOnly === drops} onClick={() => change({ ...filters, dropsOnly: drops })}
                      className={cn("min-h-11 rounded-full px-4 text-sm font-[540] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background", filters.dropsOnly === drops ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-accent")}>
                      {drops ? "내린 매물만" : "전체"}
                    </button>
                  ))}
                </div>
                <select aria-label="정렬" value={filters.sort} onChange={(event) => change({ ...filters, sort: event.target.value as Sort })}
                  className="min-h-11 rounded-full border border-input bg-background px-4 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background">
                  {SORTS.map((sort) => <option key={sort} value={sort}>{SORT_LABELS[sort]}</option>)}
                </select>
              </div>
            </div>
            {result.items.length === 0 ? (
              filters.dropsOnly && result.completeRuns < 2
                ? <Message title="아직 비교할 수 없습니다">인하는 다른 날 한 번 더 수집한 뒤부터 나옵니다.</Message>
                : <Message title="조건에 맞는 매물이 없습니다">금액이나 면적 범위를 넓혀 보세요.</Message>
            ) : (
              <ul aria-busy={loading} className={cn("min-w-0", loading && "opacity-60")}>
                {result.items.map((item) => <Listing key={item.id} item={item} />)}
              </ul>
            )}
          </>
        )}

      {data && data.pages > 1 && (
        <nav aria-label="매물 페이지" className="flex items-center justify-center gap-4 text-sm tabular-nums">
          <Button type="button" variant="outline" disabled={data.page <= 1} onClick={() => setPage(data.page - 1)}>이전</Button>
          <span>{data.page} / {data.pages}</span>
          <Button type="button" variant="outline" disabled={data.page >= data.pages} onClick={() => setPage(data.page + 1)}>다음</Button>
        </nav>
      )}
      <p
        id="data-notes"
        tabIndex={-1}
        className="rounded-lg text-[13px] text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        SUUMO 광고를 개인용으로 관측한 값이며 계약 가격이나 공실 여부를 보장하지 않습니다.
      </p>
    </section>
  );
}
