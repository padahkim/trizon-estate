"use client";

import { useRef } from "react";
import type { MarketData, WardMarket } from "@/types/market";
import type { RangeYears } from "@/lib/domain/chart-segments";
import { formatPrice, formatYoy } from "@/lib/domain/format";
import { WARDS } from "@/lib/domain/wards";
import { Button } from "@/components/ui/button";
import { PriceChart } from "@/components/chart/price-chart";

export interface WardPanelProps {
  marketData: MarketData | null;
  ward: WardMarket | null;
  rangeYears: RangeYears;
  onRangeChange: (years: RangeYears) => void;
  decimals?: number;
}

const RANGE_OPTIONS: readonly RangeYears[] = [1, 3, 5];

export function WardPanel({ marketData, ward, rangeYears, onRangeChange, decimals }: WardPanelProps) {
  const chartHeadingRef = useRef<HTMLHeadingElement>(null);

  if (!marketData) return null;

  if (!ward) {
    return (
      <section aria-label="구 상세 정보" className="flex min-w-0 flex-col justify-center py-4 lg:py-8">
        <h2 className="text-[20px] leading-[1.35] font-[540] tracking-[-0.02em] text-foreground">
          구를 선택해 가격을 살펴보세요
        </h2>
        <p className="mt-4 text-base text-muted-foreground">
          지도의 구를 누르거나 위에서 구를 선택하세요.
        </p>
        <p className="mt-2 text-base text-muted-foreground">
          선택하면 이곳에 가격과 최근 5년 추이를 보여드립니다.
        </p>
      </section>
    );
  }

  const wardMeta = WARDS.find((item) => item.code === ward.wardCode);
  const latestPoint = ward.points.find((point) => point.quarter === marketData.referenceQuarter) ?? ward.points.at(-1);
  const priceText = latestPoint ? formatPrice(latestPoint.priceYenPerM2, { decimals }) : null;
  const yoy = formatYoy(ward.latestYoyPct, ward.yoyStatus);

  const handleJumpToChart = () => {
    const heading = chartHeadingRef.current;
    if (!heading) return;
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    heading.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
    heading.focus({ preventScroll: true });
  };

  return (
    <section aria-label="선택 구 상세 정보" className="min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[24px] leading-[1.25] font-[540] tracking-[-0.025em] text-foreground lg:text-[28px]">
            {wardMeta?.nameKo ?? ward.wardCode}
          </h2>
          {wardMeta && (
            <p lang="ja" className="mt-0.5 text-[13px] leading-[1.5] text-muted-foreground lg:text-[14px]">
              {wardMeta.nameJa}
            </p>
          )}
        </div>
        <Button type="button" size="sm" onClick={handleJumpToChart} className="lg:hidden">
          차트 보기
        </Button>
      </div>

      <div className="mt-6">
        <p className="text-sm text-muted-foreground">㎡당 가격 중앙값</p>

        {latestPoint?.status === "ok" || latestPoint?.status === "low_sample" ? (
          <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-1 tabular-nums">
            <span className="text-[44px] leading-[1.05] font-[450] tracking-[-0.04em] text-foreground lg:text-[56px]">
              {priceText}
            </span>
            <span className="text-[16px] leading-[1.4] tracking-[-0.01em] text-muted-foreground lg:text-[18px]">
              만 엔/㎡
            </span>
          </div>
        ) : latestPoint?.status === "insufficient_sample" ? (
          <div className="mt-2">
            <p className="text-[24px] leading-[1.25] font-[540] text-foreground">표본 부족</p>
            <p className="mt-1 text-sm text-muted-foreground">
              가격을 표시할 만큼 집계 건수가 충분하지 않습니다
            </p>
          </div>
        ) : (
          <div className="mt-2">
            <p className="text-[24px] leading-[1.25] font-[540] text-foreground">거래 자료 없음</p>
            <p className="mt-1 text-sm text-muted-foreground">
              이 분기에 집계된 거래 자료가 없습니다
            </p>
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm tabular-nums">
          <span className={yoy.isMissing ? "text-muted-foreground" : "text-foreground"}>{yoy.label}</span>
          {latestPoint && (
            <span className="text-muted-foreground">
              집계 {latestPoint.sampleCount.toLocaleString("ko-KR")}건
            </span>
          )}
          {latestPoint?.status === "low_sample" && (
            <span className="inline-flex items-center rounded-full border border-input bg-background px-2.5 py-0.5 text-[13px] text-foreground">
              표본 적음
            </span>
          )}
        </div>

        <p className="mt-2 font-mono text-[13px] text-muted-foreground">
          기준 {marketData.referenceQuarter}
        </p>
      </div>

      <hr className="my-6 border-border lg:my-8" />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="차트 표시 기간"
          className="inline-flex rounded-full bg-secondary p-1"
        >
          {RANGE_OPTIONS.map((years) => {
            const active = rangeYears === years;
            return (
              <button
                key={years}
                type="button"
                aria-pressed={active}
                onClick={() => onRangeChange(years)}
                className={
                  active
                    ? "min-h-11 rounded-full bg-primary px-4 text-sm font-[540] text-primary-foreground transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                    : "min-h-11 rounded-full px-4 text-sm font-[540] text-foreground transition-colors duration-150 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                }
              >
                {years}년
              </button>
            );
          })}
        </div>
      </div>

      <PriceChart
        points={ward.points}
        rangeYears={rangeYears}
        headingId="ward-chart-title"
        headingRef={chartHeadingRef}
        decimals={decimals}
      />
    </section>
  );
}
