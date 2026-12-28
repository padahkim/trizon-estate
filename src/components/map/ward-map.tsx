"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Map as LibreMap, Marker, setWorkerUrl, type ExpressionSpecification, type MapLayerMouseEvent, type StyleSpecification } from "maplibre-gl";
import type { MarketData, WardCode } from "@/types/market";
import { buildPriceScale, PRICE_COLORS, UNAVAILABLE_COLOR, type PriceScale } from "@/lib/domain/price-scale";
import { isWardCode } from "@/lib/domain/wards";
import { WARD_LABELS } from "@/lib/geo/ward-labels";
import { Button } from "@/components/ui/button";
import { MapLegend } from "./map-legend";
import "maplibre-gl/dist/maplibre-gl.css";
import "./ward-map.css";

export interface WardMapProps {
  marketData: MarketData | null;
  selectedWardCode: WardCode | null;
  onSelect: (wardCode: WardCode) => void;
  resetToken: number;
  /** Rental mode: only this ward has data. Prices are hidden, the map instance is kept. */
  onlyWard?: WardCode | null;
  toolbar?: ReactNode;
}

const RENTAL_COLOR = PRICE_COLORS[2];
const PENDING_COLOR = "#3A3550";

// Extents of the committed N03 asset, including its offshore components.
const BOUNDS: [number, number, number, number] = [139.562786, 35.528198, 139.918901, 35.817706];
const FIT_OPTIONS = { padding: 32, duration: 0 };

// Pixel nudges that keep all 23 labels at least 2px apart in the desktop overview, even where a
// fallback font draws Hangul a full em wide (Linux, Windows).
const LABEL_OFFSETS: Partial<Record<WardCode, [number, number]>> = {
  "13101": [14, -6], "13102": [8, 7], "13103": [-5, 0], "13104": [0, 6], "13105": [-4, -6], "13106": [-5, -2],
  "13107": [9, 1], "13109": [0, 4], "13110": [-6, -6], "13114": [-3, 0], "13115": [-8, 1], "13116": [-10, -1],
  "13118": [4, 1],
};

/** Where labels still collide (small screens), show the selected ward first and hide covered ones until zoomed in. */
function hideCoveredLabels(markers: readonly Marker[], selected: WardCode | null, viewport: HTMLElement | null) {
  const elements = markers.map(marker => marker.getElement());
  elements.sort((a, b) => Number(b.dataset.wardCode === selected) - Number(a.dataset.wardCode === selected));
  const shown: DOMRect[] = [];
  if (viewport) {
    for (const selector of [".ward-map-toolbar", ".ward-map-controls"]) {
      const box = viewport.querySelector(selector)?.getBoundingClientRect();
      if (box && box.width > 0 && box.height > 0) shown.push(box);
    }
  }
  for (const element of elements) {
    const box = element.getBoundingClientRect();
    const covered = shown.some(other => box.left < other.right && other.left < box.right && box.top < other.bottom && other.top < box.bottom);
    element.style.visibility = covered ? "hidden" : "visible";
    if (!covered) shown.push(box);
  }
}

function mapAriaLabels(onlyWard: WardCode | null) {
  if (!onlyWard) {
    return {
      section: "도쿄 23구 가격 지도",
      canvas: "도쿄 23구 가격 지도. 키보드 탐색은 지도 앞 구 선택창을 이용하세요.",
    };
  }
  const nameKo = WARD_LABELS.find((ward) => ward.wardCode === onlyWard)?.nameKo ?? onlyWard;
  const label = `도쿄 23구 임대 제공 지도 (${nameKo})`;
  return { section: label, canvas: label };
}

function mapStyle(): StyleSpecification {
  return {
    version: 8,
    sources: { wards: { type: "geojson", data: "/geo/tokyo-wards.geojson" } },
    layers: [
      { id: "background", type: "background", paint: { "background-color": "#28243A" } },
      { id: "wards-fill", type: "fill", source: "wards", paint: { "fill-color": UNAVAILABLE_COLOR, "fill-opacity": 1 } },
      { id: "wards-boundary", type: "line", source: "wards", paint: { "line-color": "#1E1E1E", "line-width": 1 } },
      { id: "selected-casing", type: "line", source: "wards", filter: ["==", ["get", "wardCode"], ""], paint: { "line-color": "#1E1E1E", "line-width": 6 } },
      { id: "selected-outline", type: "line", source: "wards", filter: ["==", ["get", "wardCode"], ""], paint: { "line-color": "#FFFFFF", "line-width": 2 } },
    ],
  };
}

function applyPrices(map: LibreMap, data: MarketData | null, scale: PriceScale, onlyWard: WardCode | null) {
  if (onlyWard) {
    map.setPaintProperty("wards-fill", "fill-color", ["match", ["get", "wardCode"], onlyWard, RENTAL_COLOR, PENDING_COLOR]);
    return;
  }
  if (!data || !data.wards.length) {
    map.setPaintProperty("wards-fill", "fill-color", UNAVAILABLE_COLOR);
    return;
  }
  const [first, ...remaining] = data.wards.map(ward => {
    const point = ward.points.find(point => point.quarter === data.referenceQuarter);
    return [ward.wardCode, scale.colorFor(point?.priceYenPerM2 ?? null)] as const;
  });
  const colors: ExpressionSpecification = ["match", ["get", "wardCode"], first[0], first[1], ...remaining.flat(), UNAVAILABLE_COLOR];
  map.setPaintProperty("wards-fill", "fill-color", colors);
}

function applySelection(map: LibreMap, selected: WardCode | null) {
  for (const layer of ["selected-casing", "selected-outline"]) map.setFilter(layer, ["==", ["get", "wardCode"], selected ?? ""]);
}

export function WardMap({ marketData, selectedWardCode, onSelect, resetToken, onlyWard = null, toolbar }: WardMapProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LibreMap | null>(null);
  const loaded = useRef(false);
  const markersRef = useRef<Marker[]>([]);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const scale = useMemo(() => buildPriceScale(marketData?.wards.map(ward => ward.points.find(point => point.quarter === marketData.referenceQuarter)?.priceYenPerM2 ?? null) ?? []), [marketData]);
  const latest = useRef({ marketData, selectedWardCode, onSelect, scale, onlyWard });
  const previousReset = useRef(resetToken);
  const hasToolbar = Boolean(toolbar);
  const ariaLabels = mapAriaLabels(onlyWard);

  useEffect(() => {
    latest.current = { marketData, selectedWardCode, onSelect, scale, onlyWard };
  }, [marketData, selectedWardCode, onSelect, scale, onlyWard]);

  useEffect(() => {
    if (mapRef.current && loaded.current) applyPrices(mapRef.current, marketData, scale, onlyWard);
  }, [marketData, scale, onlyWard]);

  useEffect(() => {
    if (mapRef.current && loaded.current) applySelection(mapRef.current, selectedWardCode);
    hideCoveredLabels(markersRef.current, selectedWardCode, viewportRef.current);
  }, [selectedWardCode, onlyWard, hasToolbar]);

  useEffect(() => {
    mapRef.current?.getCanvas().setAttribute("aria-label", mapAriaLabels(onlyWard).canvas);
  }, [onlyWard]);

  useEffect(() => {
    if (!container.current) return;
    let map: LibreMap | undefined;
    const markers: Marker[] = [];
    let observer: ResizeObserver | undefined;
    let disposed = false;
    const cleanup = () => {
      if (disposed) return;
      disposed = true;
      loaded.current = false;
      mapRef.current = null;
      observer?.disconnect();
      markersRef.current = [];
      if (map) {
        map.off("load", onLoad);
        map.off("error", onFailure);
        map.off("webglcontextlost", onFailure);
        map.off("click", "wards-fill", onClick);
        map.off("moveend", onMoveEnd);
        markers.forEach(marker => marker.remove());
        map.remove();
      }
    };
    const onFailure = () => {
      if (disposed) return;
      cleanup();
      setFailed(true);
      setReady(false);
    };
    const onClick = (event: MapLayerMouseEvent) => {
      const code: unknown = event.features?.[0]?.properties.wardCode;
      if (latest.current.onlyWard && code !== latest.current.onlyWard) return;
      if (isWardCode(code) && code !== latest.current.selectedWardCode) latest.current.onSelect(code);
    };
    const onMoveEnd = () => hideCoveredLabels(markers, latest.current.selectedWardCode, viewportRef.current);
    const onLoad = () => {
      if (!map || disposed) return;
      try {
        applyPrices(map, latest.current.marketData, latest.current.scale, latest.current.onlyWard);
        applySelection(map, latest.current.selectedWardCode);
        loaded.current = true;
        onMoveEnd();
        setReady(true);
      } catch { onFailure(); }
    };
    try {
      if (typeof setWorkerUrl === "function") {
        setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).toString());
      }
      map = new LibreMap({
        container: container.current, style: mapStyle(), attributionControl: false,
        renderWorldCopies: false, dragRotate: false, pitchWithRotate: false,
        minZoom: 8, maxZoom: 16, trackResize: false,
      });
      mapRef.current = map;
      map.fitBounds(BOUNDS, FIT_OPTIONS);
      map.on("load", onLoad);
      map.on("error", onFailure);
      map.on("webglcontextlost", onFailure);
      map.on("click", "wards-fill", onClick);
      map.getCanvas().setAttribute("aria-label", mapAriaLabels(latest.current.onlyWard).canvas);
      for (const ward of WARD_LABELS) {
        const element = document.createElement("div");
        element.className = "ward-map-label";
        element.dataset.wardCode = ward.wardCode;
        // The external combobox is the keyboard equivalent; labels add no tab stops.
        element.setAttribute("aria-hidden", "true");
        const ko = document.createElement("span"); ko.textContent = ward.nameKo;
        const ja = document.createElement("span"); ja.lang = "ja"; ja.textContent = ward.nameJa;
        element.append(ko, ja);
        markers.push(new Marker({ element, offset: LABEL_OFFSETS[ward.wardCode] ?? [0, 0] }).setLngLat([...ward.coordinates]).addTo(map));
      }
      markersRef.current = markers;
      // Registered after the markers so their positions are already updated.
      map.on("moveend", onMoveEnd);
      observer = new ResizeObserver(() => {
        if (!disposed) {
          map?.resize();
          hideCoveredLabels(markers, latest.current.selectedWardCode, viewportRef.current);
        }
      });
      observer.observe(container.current);
    } catch {
      // Constructor failures may be synchronous; defer the area state update.
      queueMicrotask(onFailure);
    }
    return cleanup;
  }, []);

  useEffect(() => {
    if (resetToken !== previousReset.current) {
      previousReset.current = resetToken;
      mapRef.current?.fitBounds(BOUNDS, FIT_OPTIONS);
    }
  }, [resetToken]);

  return (
    <section className="ward-map" aria-label={ariaLabels.section} data-map-ready={ready}>
      <div ref={viewportRef} className="ward-map-viewport">
        <div ref={container} className="ward-map-canvas" hidden={failed} />
        {failed ? <p className="ward-map-error" role="status">지도를 표시하지 못했습니다. 위에서 구를 선택해 주세요</p>
          : <div className="ward-map-controls" role="group" aria-label="지도 배율">
            <Button variant="outline" size="icon" aria-label="지도 축소" onClick={() => mapRef.current?.zoomOut({ duration: 0 })}>−</Button>
            <Button variant="outline" size="icon" aria-label="지도 확대" onClick={() => mapRef.current?.zoomIn({ duration: 0 })}>+</Button>
          </div>}
        {toolbar && <div className="ward-map-toolbar">{toolbar}</div>}
      </div>
      {!failed && (onlyWard ? (
        <div className="map-legend" role="group" aria-label="임대 제공 범례">
          <ul className="map-legend-bins">
            <li><span className="map-legend-swatch" style={{ backgroundColor: RENTAL_COLOR }} aria-hidden="true" />임대 제공</li>
            <li><span className="map-legend-swatch" style={{ backgroundColor: PENDING_COLOR }} aria-hidden="true" />준비 중</li>
          </ul>
        </div>
      ) : <MapLegend scale={scale} />)}
      <p className="ward-map-source">경계: <a href="https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2026.html" target="_blank" rel="noreferrer">국토교통성 N03 (2026)</a> · 본 서비스에서 병합·단순화·좌표 변환 가공</p>
    </section>
  );
}
