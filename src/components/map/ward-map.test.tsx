// @vitest-environment jsdom
import { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createSyntheticMarketData } from "@/lib/dev/market-fixture";
import { WARD_LABELS } from "@/lib/geo/ward-labels";
import { PRICE_COLORS, UNAVAILABLE_COLOR } from "@/lib/domain/price-scale";
import { WardMap } from "./ward-map";

const mock = vi.hoisted(() => ({ maps: [] as FakeMap[], markers: [] as FakeMarker[], observers: [] as FakeObserver[], fail: false }));
type Handler = (event?: { features?: { properties: { wardCode: string } }[] }) => void;
class FakeMap {
  handlers = new Map<string, Handler>();
  canvas = document.createElement("canvas");
  fitBounds = vi.fn(); resize = vi.fn(); remove = vi.fn(); zoomIn = vi.fn(); zoomOut = vi.fn();
  setPaintProperty = vi.fn(); setFilter = vi.fn();
  constructor(public options: Record<string, unknown>) {
    if (mock.fail) throw new Error("private engine details must not be displayed");
    mock.maps.push(this);
  }
  on(event: string, layerOrHandler: string | Handler, handler?: Handler) { this.handlers.set(event + (handler ? `:${layerOrHandler}` : ""), handler ?? layerOrHandler as Handler); return this; }
  off(event: string, layerOrHandler: string | Handler, handler?: Handler) { this.handlers.delete(event + (handler ? `:${layerOrHandler}` : "")); return this; }
  getCanvas() { return this.canvas; }
  fire(event: string, value?: Parameters<Handler>[0]) { this.handlers.get(event)?.(value); }
}
class FakeMarker {
  remove = vi.fn(); coordinates: unknown;
  constructor(public options: { element: HTMLElement }) { mock.markers.push(this); }
  setLngLat(value: unknown) { this.coordinates = value; return this; }
  addTo() { return this; }
  getElement() { return this.options.element; }
}
class FakeObserver {
  observe = vi.fn(); disconnect = vi.fn();
  constructor(public callback: () => void) { mock.observers.push(this); }
}
vi.mock("maplibre-gl", () => ({
  Map: function(options: Record<string, unknown>) { return new FakeMap(options); },
  Marker: function(options: { element: HTMLElement }) { return new FakeMarker(options); },
  setWorkerUrl: vi.fn(),
}));

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  mock.maps.length = mock.markers.length = mock.observers.length = 0; mock.fail = false;
  vi.stubGlobal("ResizeObserver", FakeObserver);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(() => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

test("one mounted instance uses a local static source, text-only 23 mainland labels and no external style resources", async () => {
  await act(() => root.render(<WardMap marketData={null} selectedWardCode={null} onSelect={vi.fn()} resetToken={0} />));
  expect(mock.maps).toHaveLength(1);
  const map = mock.maps[0];
  const style = map.options.style as { sources: unknown; glyphs?: string; sprite?: string; layers: { type: string; paint: Record<string, unknown> }[] };
  expect(style.sources).toEqual({ wards: { type: "geojson", data: "/geo/tokyo-wards.geojson" } });
  expect(style.glyphs).toBeUndefined(); expect(style.sprite).toBeUndefined();
  expect(style.layers[0].paint["background-color"]).toBe("#28243A");
  expect(mock.markers).toHaveLength(23);
  mock.markers.forEach((marker, index) => {
    expect(marker.coordinates).toEqual(WARD_LABELS[index].coordinates);
    expect(marker.options.element.textContent).toContain(WARD_LABELS[index].nameKo);
    expect(marker.options.element.querySelector('[lang="ja"]')?.textContent).toBe(WARD_LABELS[index].nameJa);
    expect(marker.options.element.tabIndex).toBe(-1);
    expect(marker.options.element.querySelector("button,a,input")).toBeNull();
  });
  expect(container.textContent).toContain("표시할 가격 자료가 없습니다");
});

test("data/selection/callback/reset updates before and after load reuse the instance and preserve latest-quarter colors", async () => {
  const onSelect = vi.fn(); const newerOnSelect = vi.fn();
  const data = createSyntheticMarketData();
  await act(() => root.render(<WardMap marketData={null} selectedWardCode={null} onSelect={onSelect} resetToken={0} />));
  await act(() => root.render(<WardMap marketData={data} selectedWardCode="13101" onSelect={newerOnSelect} resetToken={0} />));
  const map = mock.maps[0];
  await act(() => map.fire("load"));
  const fill = map.setPaintProperty.mock.calls.findLast((call) => call[1] === "fill-color")?.[2];
  expect(fill).toContain(PRICE_COLORS[2]);
  // low_sample keeps the same valid price color; insufficient/no_data stay gray.
  expect(fill[fill.indexOf("13102") + 1]).toBe(PRICE_COLORS[2]);
  expect(fill[fill.indexOf("13103") + 1]).toBe(UNAVAILABLE_COLOR);
  expect(fill[fill.indexOf("13104") + 1]).toBe(UNAVAILABLE_COLOR);
  const paint = JSON.stringify(fill);
  const initialFits = map.fitBounds.mock.calls.length;
  await act(() => root.render(<WardMap marketData={data} selectedWardCode="13113" onSelect={newerOnSelect} resetToken={0} />));
  expect(mock.maps).toHaveLength(1);
  expect(JSON.stringify(map.setPaintProperty.mock.calls.findLast((call) => call[1] === "fill-color")?.[2])).toBe(paint);
  expect(map.setFilter.mock.calls.slice(-2).every((call) => JSON.stringify(call).includes("13113"))).toBe(true);
  expect(map.fitBounds).toHaveBeenCalledTimes(initialFits);
  await act(() => {
    map.fire("click:wards-fill", { features: [] });
    map.fire("click:wards-fill", { features: [{ properties: { wardCode: "13113" } }] });
    map.fire("click:wards-fill", { features: [{ properties: { wardCode: "invalid" } }] });
  });
  expect(newerOnSelect).not.toHaveBeenCalled();
  await act(() => map.fire("click:wards-fill", { features: [{ properties: { wardCode: "13102" } }] }));
  expect(newerOnSelect).toHaveBeenCalledExactlyOnceWith("13102"); expect(onSelect).not.toHaveBeenCalled();
  await act(() => root.render(<WardMap marketData={data} selectedWardCode={null} onSelect={onSelect} resetToken={1} />));
  expect(map.fitBounds).toHaveBeenCalledTimes(initialFits + 1);
  expect(map.fitBounds.mock.calls.at(-1)?.[1]).toMatchObject({ duration: 0 });
  const changed = structuredClone(data); changed.wards[0].points[19] = { ...changed.wards[0].points[19], status: "ok", priceYenPerM2: 2_000_000 };
  await act(() => root.render(<WardMap marketData={changed} selectedWardCode={null} onSelect={onSelect} resetToken={1} />));
  expect(mock.maps).toHaveLength(1);
  expect(JSON.stringify(map.setPaintProperty.mock.calls.at(-1)?.[2])).not.toBe(paint);
  await act(() => mock.observers[0].callback());
  expect(map.resize).toHaveBeenCalled();
  await act(() => root.unmount()); root = createRoot(container);
  expect(map.remove).toHaveBeenCalledTimes(1); expect(map.handlers.size).toBe(0);
  expect(mock.markers.every((marker) => marker.remove.mock.calls.length === 1)).toBe(true);
  expect(mock.observers[0].disconnect).toHaveBeenCalledTimes(1);
});

test.each(["error", "webglcontextlost"])("%s is contained in the map region and releases resources", async (event) => {
  await act(() => root.render(<WardMap marketData={createSyntheticMarketData()} selectedWardCode={null} onSelect={vi.fn()} resetToken={0} />));
  const map = mock.maps[0];
  await act(() => map.fire(event));
  expect(container.textContent).toContain("지도를 표시하지 못했습니다. 위에서 구를 선택해 주세요");
  expect(map.remove).toHaveBeenCalledTimes(1); expect(map.handlers.size).toBe(0);
  expect(mock.observers[0].disconnect).toHaveBeenCalledTimes(1);
  expect(mock.markers.every((marker) => marker.remove.mock.calls.length === 1)).toBe(true);
});

test("covered labels are hidden, and the selected ward's label always wins", async () => {
  await act(() => root.render(<WardMap marketData={null} selectedWardCode={null} onSelect={vi.fn()} resetToken={0} />));
  const elements = mock.markers.map((marker) => marker.options.element);
  elements.forEach((element, index) => {
    // The first two labels overlap; the rest are far apart.
    const left = index < 2 ? index * 10 : index * 100;
    element.getBoundingClientRect = () => new DOMRect(left, 0, 50, 40);
  });
  await act(() => mock.maps[0].fire("load"));
  expect(elements.filter((element) => element.style.visibility === "hidden")).toEqual([elements[1]]);
  await act(() => root.render(<WardMap marketData={null} selectedWardCode="13102" onSelect={vi.fn()} resetToken={0} />));
  expect(elements.filter((element) => element.style.visibility === "hidden")).toEqual([elements[0]]);
  elements[0].getBoundingClientRect = () => new DOMRect(-500, 0, 50, 40);
  await act(() => mock.maps[0].fire("moveend"));
  expect(elements.every((element) => element.style.visibility === "visible")).toBe(true);
});

test("constructor failure gives safe area guidance without throwing", async () => {
  mock.fail = true;
  await act(() => root.render(<WardMap marketData={null} selectedWardCode={null} onSelect={vi.fn()} resetToken={0} />));
  expect(container.textContent).toContain("지도를 표시하지 못했습니다");
  expect(container.textContent).not.toContain("private engine");
});

test("StrictMode remount removes the first instance and unmount removes the second", async () => {
  await act(() => root.render(<StrictMode><WardMap marketData={null} selectedWardCode={null} onSelect={vi.fn()} resetToken={0} /></StrictMode>));
  expect(mock.maps).toHaveLength(2);
  expect(mock.maps[0].remove).toHaveBeenCalledTimes(1);
  expect(mock.maps[1].remove).not.toHaveBeenCalled();
});

test("hides labels covered by toolbar or controls and recalculates on resize and onlyWard change", async () => {
  await act(() => root.render(<WardMap marketData={null} selectedWardCode={null} onSelect={vi.fn()} resetToken={0} toolbar={<div>switch</div>} />));
  const toolbarEl = container.querySelector<HTMLElement>(".ward-map-toolbar")!;
  const controlsEl = container.querySelector<HTMLElement>(".ward-map-controls")!;
  toolbarEl.getBoundingClientRect = () => new DOMRect(200, 0, 120, 44);
  controlsEl.getBoundingClientRect = () => new DOMRect(0, 400, 96, 44);

  const elements = mock.markers.map((marker) => marker.options.element);
  elements.forEach((element, index) => {
    if (index === 0) element.getBoundingClientRect = () => new DOMRect(210, 10, 50, 40);
    else if (index === 1) element.getBoundingClientRect = () => new DOMRect(10, 410, 50, 40);
    else element.getBoundingClientRect = () => new DOMRect(index * 100 + 500, 100, 50, 40);
  });

  await act(() => mock.maps[0].fire("load"));
  expect(elements[0].style.visibility).toBe("hidden");
  expect(elements[1].style.visibility).toBe("hidden");
  expect(elements[2].style.visibility).toBe("visible");
  expect(elements[3].style.visibility).toBe("visible");

  // ResizeObserver recalculates collisions.
  elements[2].getBoundingClientRect = () => new DOMRect(790, 100, 50, 40);
  await act(() => mock.observers[0].callback());
  expect(mock.maps[0].resize).toHaveBeenCalled();
  expect(elements[3].style.visibility).toBe("hidden");

  // Changing onlyWard recalculates collisions as well.
  elements[3].getBoundingClientRect = () => new DOMRect(900, 200, 50, 40);
  await act(() => root.render(<WardMap marketData={null} selectedWardCode="13104" onSelect={vi.fn()} resetToken={0} onlyWard="13104" toolbar={<div>switch</div>} />));
  expect(elements[3].style.visibility).toBe("visible");
});

test("switches aria-label for rental mode and blocks clicks on non-onlyWard wards", async () => {
  const onSelect = vi.fn();
  await act(() => root.render(<WardMap marketData={null} selectedWardCode={null} onSelect={onSelect} resetToken={0} />));
  const section = container.querySelector("section.ward-map")!;
  const map = mock.maps[0];
  expect(section.getAttribute("aria-label")).toBe("도쿄 23구 가격 지도");
  expect(map.getCanvas().getAttribute("aria-label")).toContain("구 선택창");

  await act(() => root.render(<WardMap marketData={null} selectedWardCode="13104" onSelect={onSelect} resetToken={0} onlyWard="13104" />));
  expect(section.getAttribute("aria-label")).toBe("도쿄 23구 임대 제공 지도 (신주쿠구)");
  expect(map.getCanvas().getAttribute("aria-label")).toBe("도쿄 23구 임대 제공 지도 (신주쿠구)");

  await act(() => map.fire("click:wards-fill", { features: [{ properties: { wardCode: "13112" } }] }));
  expect(onSelect).not.toHaveBeenCalled();
});
