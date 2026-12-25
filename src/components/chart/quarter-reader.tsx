"use client";

import type { KeyboardEvent } from "react";
import type { Quarter, QuarterPoint } from "@/types/market";
import { formatPrice, pointStatusReason } from "@/lib/domain/format";
import { Button } from "@/components/ui/button";

export interface QuarterReaderProps {
  points: readonly QuarterPoint[];
  selectedQuarter: Quarter | null;
  onChange: (quarter: Quarter) => void;
  decimals?: number;
}

export function QuarterReader({ points, selectedQuarter, onChange, decimals }: QuarterReaderProps) {
  if (points.length === 0) return null;

  const activeIndex = selectedQuarter ? points.findIndex((p) => p.quarter === selectedQuarter) : points.length - 1;
  const resolvedIndex = activeIndex >= 0 ? activeIndex : points.length - 1;
  const point = points[resolvedIndex];
  const priceText = formatPrice(point.priceYenPerM2, { decimals });
  const reason = pointStatusReason(point);

  const hasPrev = resolvedIndex > 0;
  const hasNext = resolvedIndex < points.length - 1;

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowLeft" && hasPrev) {
      event.preventDefault();
      onChange(points[resolvedIndex - 1].quarter);
    } else if (event.key === "ArrowRight" && hasNext) {
      event.preventDefault();
      onChange(points[resolvedIndex + 1].quarter);
    }
  };

  return (
    <div
      data-quarter-reader
      role="group"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      aria-label="선택 분기 상세 읽기. 좌우 방향키로 분기를 이동할 수 있습니다."
      className="mt-3 rounded-xl border border-border bg-secondary/40 px-4 py-3 text-[13px] leading-[1.5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
          <span className="font-mono font-medium text-foreground">{point.quarter}</span>
          <span aria-hidden="true" className="text-muted-foreground">·</span>
          {priceText !== null ? (
            <span className="font-medium text-foreground">{priceText} 만 엔/㎡</span>
          ) : (
            <span className="text-muted-foreground">{reason}</span>
          )}
          <span aria-hidden="true" className="text-muted-foreground">·</span>
          <span className="text-muted-foreground">집계 {point.sampleCount.toLocaleString("ko-KR")}건</span>
          {point.status === "low_sample" && (
            <span className="inline-flex items-center rounded-full border border-input bg-background px-2.5 py-0.5 text-[13px] text-foreground">
              표본 적음
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!hasPrev}
            onClick={() => hasPrev && onChange(points[resolvedIndex - 1].quarter)}
          >
            이전 분기
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!hasNext}
            onClick={() => hasNext && onChange(points[resolvedIndex + 1].quarter)}
          >
            다음 분기
          </Button>
        </div>
      </div>
    </div>
  );
}
