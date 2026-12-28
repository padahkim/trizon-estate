"use client";

import type { MarketData } from "@/types/market";
import { formatCollectedDate } from "@/lib/domain/format";
import { LIGHTWEIGHT_CHARTS_NOTICE, TRADINGVIEW_URL } from "@/components/chart/price-chart";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";

export interface SourceNotesProps {
  marketData: MarketData | null;
}

export function SourceNotes({ marketData }: SourceNotesProps) {
  return (
    <div className="mt-8 space-y-4 lg:mt-12">
      <section
        id="data-notes"
        aria-labelledby="data-notes-title"
        tabIndex={-1}
        className="rounded-3xl border border-border bg-[#2D3526] p-5 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background md:p-6 lg:p-8"
      >
        <div className="flex flex-col gap-4">
          <div>
            <h2
              id="data-notes-title"
              className="text-[18px] leading-[1.35] font-[540] tracking-[-0.02em] text-[#D8EDAA] lg:text-[20px]"
            >
              자료를 읽는 방법
            </h2>
            <p className="mt-2 max-w-3xl text-base text-foreground">
              국토교통성 공개 거래 자료를 구·분기별로 집계한 ㎡당 가격 중앙값입니다. 거래된 주택의
              구성이 분기마다 달라 같은 집의 가격 상승률을 뜻하지 않습니다.
            </p>
          </div>

          <Accordion type="single" collapsible>
            <AccordionItem value="details">
              <AccordionTrigger>자세히 보기</AccordionTrigger>
              <AccordionContent className="max-w-3xl space-y-3 text-sm leading-relaxed text-foreground">
                <p>
                  도쿄 23구의 주택 용도 중고 맨션 거래 자료에서 거래별 총액 ÷ 전유면적의 중앙값을
                  구·분기별로 계산합니다. 표시 건수는 집계에 사용한 공개 자료 행 수이며 시장 전체
                  거래량이 아닙니다.
                </p>
                {marketData && (
                  <p>
                    현재 화면에 적용된 표본 기준은 {marketData.minSampleCount}건 미만 표본 부족(가격
                    숨김),{" "}
                    {marketData.lowSampleThreshold > marketData.minSampleCount &&
                      `${marketData.minSampleCount}건 이상 ${marketData.lowSampleThreshold - 1}건 이하 표본 적음, `}
                    {marketData.lowSampleThreshold}건 이상 정상입니다.
                  </p>
                )}
                <p>
                  개인정보 보호를 위해 국토교통성 원자료의 전유면적은 5㎡ 단위 등으로 반올림되어
                  공표되며, 분기별 공표에는 시차가 있습니다.
                </p>
                <p>
                  표본 부족이나 거래 자료 없음은 0원·0%로 대체하거나 차트에서 직선으로 잇지 않습니다.
                  이 집계는 품질 보정 지수, 물가 조정 실질가격, 또는 투자 판단 근거가 아닙니다.
                </p>
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        </div>
      </section>

      <footer className="space-y-1.5 px-1 pb-8 text-[13px] leading-[1.6] text-muted-foreground">
        <p>
          거래 원자료 출처:{" "}
          <a
            href="https://www.reinfolib.mlit.go.jp/help/apiManual/xit001"
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-4 hover:text-foreground"
          >
            국토교통성 부동산정보라이브러리 (XIT001)
          </a>
          {marketData && (
            <>
              {" "}
              · 기준 <span className="font-mono">{marketData.referenceQuarter}</span> · 수집{" "}
              <span className="font-mono">{formatCollectedDate(marketData.collectedAt)}</span>
            </>
          )}
          . 국토교통성 원자료를 본 서비스가 집계·가공하여 작성했으며 국가가 직접 작성한 통계가
          아닙니다.
        </p>
        <p>
          행정구역 경계 출처:{" "}
          <a
            href="https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2026.html"
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-4 hover:text-foreground"
          >
            국토교통성 국토수치정보 (N03, 2026)
          </a>{" "}
          · 본 서비스에서 도쿄 23구 단위로 병합·단순화·좌표 변환하여 가공했습니다.
        </p>
        <p>
          차트: {LIGHTWEIGHT_CHARTS_NOTICE}{" "}
          <a
            href={TRADINGVIEW_URL}
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-4 hover:text-foreground"
          >
            TradingView
          </a>
        </p>
      </footer>
    </div>
  );
}
