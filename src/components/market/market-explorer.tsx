"use client";

import { lazy, Suspense, useState } from "react";
import { AlertCircle } from "lucide-react";
import type { MarketResult, WardCode } from "@/types/market";
import type { RangeYears } from "@/lib/domain/chart-segments";
import { formatCollectedDate } from "@/lib/domain/format";
import { WARDS } from "@/lib/domain/wards";
import { Button } from "@/components/ui/button";
import { WardMap } from "@/components/map/ward-map";
import { WardPanel } from "./ward-panel";
import { SourceNotes } from "./source-notes";
import { WardSelect } from "./ward-select";
import { cn } from "@/lib/utils";

const RentalPanel = lazy(() => import("@/components/rental/rental-panel"));
const RENTAL_WARD: WardCode = "13104";

const DEMO_NOTICE = "개발용 예시 자료 · 실제 거래 통계가 아닙니다";

export interface MarketExplorerProps {
  result: MarketResult;
  isDemo: boolean;
  /** Local-only switch, decided on the server. */
  rentalEnabled?: boolean;
}

export function MarketExplorer({ result, isDemo, rentalEnabled = false }: MarketExplorerProps) {
  const [selectedWardCode, setSelectedWardCode] = useState<WardCode | null>(null);
  const [rangeYears, setRangeYears] = useState<RangeYears>(5);
  const [resetToken, setResetToken] = useState(0);
  const [announcement, setAnnouncement] = useState("");

  const marketData = result.marketData;
  // Without sale data the local tool opens on rentals.
  const [rental, setRental] = useState(rentalEnabled && marketData === null);
  const selectedWard =
    marketData && selectedWardCode
      ? marketData.wards.find((item) => item.wardCode === selectedWardCode) ?? null
      : null;

  const handleSelectWard = (wardCode: WardCode) => {
    if (wardCode === selectedWardCode) return;
    setSelectedWardCode(wardCode);
    const meta = WARDS.find((item) => item.code === wardCode);
    setAnnouncement(meta ? `${meta.nameKo} 선택됨` : `${wardCode} 선택됨`);
  };

  const handleReset = () => {
    if (selectedWardCode === null) return;
    setSelectedWardCode(null);
    setResetToken((token) => token + 1);
    setAnnouncement("전체 지도로 복원됨");
  };

  const showRental = (next: boolean) => {
    if (next === rental) return;
    setRental(next);
    setAnnouncement(next ? "임대 매물로 전환됨" : "매매 가격으로 전환됨");
  };

  return (
    <main className="py-6 lg:py-8">
      {isDemo && (
        <div
          role="status"
          className="mb-5 rounded-xl border border-input bg-secondary px-4 py-2.5 text-sm font-[540] text-foreground"
        >
          {DEMO_NOTICE}
        </div>
      )}

      <div className="flex flex-col gap-2 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-[28px] leading-[1.15] font-[450] tracking-[-0.03em] text-foreground lg:text-[40px]">
            {rental ? "신주쿠구 임대 매물" : "도쿄 23구 맨션 가격"}
          </h1>
          <p className="mt-2 text-base text-muted-foreground">{rental ? "이 컴퓨터에서만 보이는 개인용 화면" : "중고 맨션 · 주택 용도 거래"}</p>
        </div>
        {marketData && !rental && (
          <p className="font-mono text-[13px] text-muted-foreground tabular-nums">
            기준 {marketData.referenceQuarter} · 수집 {formatCollectedDate(marketData.collectedAt)}
          </p>
        )}
      </div>

      {!rental && <div className="mt-6 flex flex-wrap items-center gap-3">
        <WardSelect
          selectedWardCode={selectedWardCode}
          onSelect={handleSelectWard}
          disabled={!marketData}
        />
        <Button
          type="button"
          variant="outline"
          disabled={selectedWardCode === null}
          onClick={handleReset}
        >
          전체 보기
        </Button>
      </div>}

      <div className={cn("mt-4 grid grid-cols-1 items-start gap-6 lg:gap-8", rental ? "lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]" : "lg:grid-cols-[minmax(0,3fr)_minmax(360px,2fr)]")}>
        <WardMap
          marketData={marketData}
          selectedWardCode={rental ? RENTAL_WARD : selectedWardCode}
          onSelect={rental ? () => {} : handleSelectWard}
          resetToken={resetToken}
          onlyWard={rental ? RENTAL_WARD : null}
          toolbar={rentalEnabled && (
            <div role="group" aria-label="지도 종류" className="inline-flex rounded-full bg-secondary p-1">
              {[false, true].map((next) => (
                <button
                  key={String(next)}
                  type="button"
                  aria-pressed={rental === next}
                  onClick={() => showRental(next)}
                  className={cn(
                    "min-h-11 rounded-full px-4 text-sm font-[540] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                    rental === next ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-accent",
                  )}
                >
                  {next ? "임대" : "매매"}
                </button>
              ))}
            </div>
          )}
        />

        {rental ? (
          <Suspense fallback={<p role="status" className="py-6 text-base text-muted-foreground">매물을 불러오는 중</p>}>
            <RentalPanel />
          </Suspense>
        ) : result.error === "unavailable" ? (
          <section
            role="alert"
            aria-label="자료 조회 오류"
            className="flex min-w-0 flex-col items-start gap-3 py-4 lg:py-8"
          >
            <div className="flex items-center gap-2 text-destructive">
              <AlertCircle className="size-5 shrink-0" aria-hidden="true" />
              <h2 className="text-[20px] leading-[1.35] font-[540] tracking-[-0.02em]">
                가격 자료를 불러오지 못했습니다
              </h2>
            </div>
            <p className="text-base text-muted-foreground">
              잠시 후 다시 시도해 주세요.
            </p>
            <Button type="button" variant="outline" onClick={() => window.location.reload()}>
              새로고침
            </Button>
          </section>
        ) : marketData === null ? (
          <section
            role="status"
            aria-label="공개 자료 없음"
            className="flex min-w-0 flex-col items-start gap-2 py-4 lg:py-8"
          >
            <h2 className="text-[20px] leading-[1.35] font-[540] tracking-[-0.02em] text-foreground">
              아직 공개된 가격 자료가 없습니다
            </h2>
            <p className="text-base text-muted-foreground">
              집계 자료가 반영되면 이곳에서 구별 가격과 추이를 확인할 수 있습니다.
            </p>
          </section>
        ) : (
          <WardPanel
            marketData={marketData}
            ward={selectedWard}
            rangeYears={rangeYears}
            onRangeChange={setRangeYears}
          />
        )}
      </div>

      {!rental && <SourceNotes marketData={marketData} />}

      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>
    </main>
  );
}
