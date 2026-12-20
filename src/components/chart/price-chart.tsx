"use client";

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  ColorType,
  LineSeries,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type MouseEventParams,
  type Time,
} from "lightweight-charts";
import type { Quarter, QuarterPoint } from "@/types/market";
import {
  buildContinuousSegments,
  formatTimeAsQuarter,
  slicePointsByRange,
  type RangeYears,
} from "@/lib/domain/chart-segments";
import { DEFAULT_PRICE_DECIMALS } from "@/lib/domain/format";
import { quarterStartDate } from "@/lib/domain/quarters";
import { Button } from "@/components/ui/button";
import { QuarterReader } from "./quarter-reader";

export const LIGHTWEIGHT_CHARTS_NOTICE =
  "TradingView Lightweight Charts™ · Copyright (c) 2025 TradingView, Inc.";
export const TRADINGVIEW_URL = "https://www.tradingview.com/";

export interface PriceChartProps {
  points: readonly QuarterPoint[];
  rangeYears: RangeYears;
  headingId?: string;
  headingRef?: RefObject<HTMLHeadingElement | null>;
  decimals?: number;
}

export function PriceChart({ points, rangeYears, headingId, headingRef, decimals = DEFAULT_PRICE_DECIMALS }: PriceChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Line">[]>([]);
  const markersRef = useRef<ISeriesMarkersPluginApi<Time>[]>([]);
  const [failed, setFailed] = useState(false);

  const visiblePoints = useMemo(() => slicePointsByRange(points, rangeYears), [points, rangeYears]);
  const segments = useMemo(() => buildContinuousSegments(visiblePoints), [visiblePoints]);
  const hasAnyValid = segments.length > 0;

  const [selectedQuarter, setSelectedQuarter] = useState<Quarter | null>(
    () => visiblePoints.at(-1)?.quarter ?? null,
  );

  const activeQuarter: Quarter | null = useMemo(() => {
    if (visiblePoints.length === 0) return null;
    if (selectedQuarter && visiblePoints.some((p) => p.quarter === selectedQuarter)) {
      return selectedQuarter;
    }
    return visiblePoints[visiblePoints.length - 1].quarter;
  }, [visiblePoints, selectedQuarter]);

  const timeToQuarterRef = useRef<Map<string, Quarter>>(new Map());

  useEffect(() => {
    const map = new Map<string, Quarter>();
    for (const point of visiblePoints) {
      map.set(quarterStartDate(point.quarter), point.quarter);
    }
    timeToQuarterRef.current = map;
  }, [visiblePoints]);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;

    let chart: IChartApi | null = null;
    let observer: ResizeObserver | undefined;
    let disposed = false;

    const handleCrosshairMove = (param: MouseEventParams<Time>) => {
      if (disposed || !param.time) return;
      const quarterText = formatTimeAsQuarter(param.time);
      for (const q of timeToQuarterRef.current.values()) {
        if (q === quarterText) {
          setSelectedQuarter(q);
          break;
        }
      }
    };

    try {
      // The library paints in a later frame, where a missing 2D context cannot be caught here.
      if (!document.createElement("canvas").getContext("2d")) throw new Error("Canvas 2D unavailable");
      const initialHeight = element.clientHeight || 280;
      const initialWidth = element.clientWidth || 320;
      chart = createChart(element, {
        width: initialWidth,
        height: initialHeight,
        layout: {
          background: { type: ColorType.Solid, color: "#1E1E1E" },
          textColor: "#CCCCCC",
          fontSize: 13,
          fontFamily: '"Pretendard Variable", system-ui, sans-serif',
          attributionLogo: true,
        },
        grid: {
          vertLines: { color: "transparent" },
          horzLines: { color: "#444444" },
        },
        rightPriceScale: {
          borderColor: "#444444",
        },
        timeScale: {
          borderColor: "#444444",
          tickMarkFormatter: (time: Time) => formatTimeAsQuarter(time),
        },
        localization: {
          timeFormatter: (time: Time) => formatTimeAsQuarter(time),
        },
        handleScroll: false,
        handleScale: false,
      });

      chartRef.current = chart;
      chart.subscribeCrosshairMove(handleCrosshairMove);

      observer = new ResizeObserver(() => {
        if (disposed || !chart || !element) return;
        const width = element.clientWidth;
        const height = element.clientHeight;
        if (width > 0 && height > 0) {
          chart.applyOptions({ width, height });
          chart.timeScale().fitContent();
        }
      });
      observer.observe(element);
    } catch {
      queueMicrotask(() => {
        if (!disposed) setFailed(true);
      });
    }

    return () => {
      disposed = true;
      observer?.disconnect();
      if (chart) {
        chart.unsubscribeCrosshairMove(handleCrosshairMove);
        markersRef.current.forEach((plugin) => plugin.detach());
        markersRef.current = [];
        seriesRef.current = [];
        chart.remove();
        chartRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || failed) return;

    try {
      markersRef.current.forEach((plugin) => plugin.detach());
      markersRef.current = [];
      for (const existing of seriesRef.current) {
        chart.removeSeries(existing);
      }
      seriesRef.current = [];

      if (visiblePoints.length === 0) return;

      // Whitespace timeline series pins the full quarter axis without affecting price scaling.
      const axisSeries = chart.addSeries(LineSeries, {
        priceScaleId: "",
        visible: false,
        lastValueVisible: false,
        priceLineVisible: false,
        crosshairMarkerVisible: false,
      });
      axisSeries.setData(visiblePoints.map((point) => ({ time: quarterStartDate(point.quarter) as Time })));
      seriesRef.current.push(axisSeries);

      for (const segment of segments) {
        const series = chart.addSeries(LineSeries, {
          color: "#D8B9FF",
          lineWidth: 2,
          priceFormat: { type: "price", precision: decimals, minMove: 1 / 10 ** decimals },
          lastValueVisible: false,
          priceLineVisible: false,
          pointMarkersVisible: segment.isSinglePoint,
          pointMarkersRadius: segment.isSinglePoint ? 4 : 3,
        });
        series.setData(segment.points.map((p) => ({ time: p.time as Time, value: p.value })));
        seriesRef.current.push(series);

        if (segment.isSinglePoint) {
          const markerPlugin = createSeriesMarkers(series, [
            {
              time: segment.points[0].time as Time,
              position: "inBar",
              shape: "circle",
              color: "#D8B9FF",
              size: 1,
            },
          ]);
          markersRef.current.push(markerPlugin);
        }
      }

      chart.timeScale().fitContent();
    } catch {
      // Keep a drawing failure inside the chart area instead of unmounting the page.
      queueMicrotask(() => setFailed(true));
    }
  }, [visiblePoints, segments, failed, decimals]);

  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2">
        <h3
          id={headingId}
          ref={headingRef}
          tabIndex={-1}
          className="scroll-mt-20 text-[18px] leading-[1.35] font-[540] tracking-[-0.02em] text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:text-[20px]"
        >
          분기별 가격 추이
        </h3>
        <span className="text-[13px] text-muted-foreground">만 엔/㎡</span>
      </div>

      <div className="relative mt-3 h-[240px] w-full overflow-hidden rounded-xl border border-border bg-background md:h-[280px]">
        <div
          ref={containerRef}
          className="h-full w-full"
          hidden={failed || !hasAnyValid}
          aria-label="선택한 구의 분기별 가격 추이 차트"
        />
        {failed && (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-4 text-center" role="status">
            <p className="text-sm font-medium text-destructive">차트를 표시하지 못했습니다</p>
            <Button type="button" variant="outline" size="sm" onClick={() => window.location.reload()}>
              새로고침
            </Button>
          </div>
        )}
        {!failed && !hasAnyValid && (
          <div className="flex h-full items-center justify-center p-4 text-center" role="status">
            <p className="text-sm text-muted-foreground">이 기간에 표시할 가격 자료가 없습니다</p>
          </div>
        )}
      </div>

      {!failed && (
        <QuarterReader
          points={visiblePoints}
          selectedQuarter={activeQuarter}
          onChange={setSelectedQuarter}
          decimals={decimals}
        />
      )}

      <p className="mt-2 text-[13px] leading-[1.5] text-muted-foreground">
        {LIGHTWEIGHT_CHARTS_NOTICE}{" "}
        <a
          href={TRADINGVIEW_URL}
          target="_blank"
          rel="noreferrer"
          className="underline underline-offset-4 hover:text-foreground"
        >
          TradingView
        </a>
      </p>
    </div>
  );
}
