import type { PriceScale } from "@/lib/domain/price-scale";
import { UNAVAILABLE_COLOR } from "@/lib/domain/price-scale";

export function MapLegend({ scale }: { scale: PriceScale }) {
  return (
    <div className="map-legend" role="group" aria-label="가격 범례">
      {scale.kind === "empty" ? <p>표시할 가격 자료가 없습니다</p> : <>
        {scale.kind === "range" && <p className="map-legend-heading"><span>낮음 → 높음</span><span>만 엔/㎡</span></p>}
        <ul className="map-legend-bins">
          {scale.bins.map(bin => <li key={bin.lower}>
            <span className="map-legend-swatch" style={{ backgroundColor: bin.color }} aria-hidden="true" />
            <span>{scale.kind === "equal" ? `동일 가격 · ${bin.lowerLabel} 만 엔/㎡` : `${bin.lowerLabel} 이상 · ${bin.upperLabel} ${bin.upperInclusive ? "이하" : "미만"}`}</span>
          </li>)}
        </ul>
      </>}
      <p className="map-legend-unavailable"><span className="map-legend-swatch" style={{ backgroundColor: UNAVAILABLE_COLOR }} aria-hidden="true" />회색: 표본 부족 또는 거래 자료 없음</p>
    </div>
  );
}
