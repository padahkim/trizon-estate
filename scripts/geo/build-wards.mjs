/** Offline N03 processor. Reads only an explicitly supplied, checksum-pinned GeoJSON. */
import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, extname } from "node:path";
import { fileURLToPath } from "node:url";
import mapshaper from "mapshaper";
import GeoJSONReader from "jsts/org/locationtech/jts/io/GeoJSONReader.js";
import IsValidOp from "jsts/org/locationtech/jts/operation/valid/IsValidOp.js";
import RelateOp from "jsts/org/locationtech/jts/operation/relate/RelateOp.js";
import InteriorPointArea from "jsts/org/locationtech/jts/algorithm/InteriorPointArea.js";
import { WARDS } from "../../src/lib/domain/wards.ts";

export const SOURCE = Object.freeze({
  sourcePage: "https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2026.html",
  sourceArchive: "https://nlftp.mlit.go.jp/ksj/gml/data/N03/N03-2026/N03-20260101_13_GML.zip",
  sourceEntry: "N03-20260101_13.geojson",
  archiveSha256: "94f10b26256566db970dd74b09d614f059c1e8a432f9244ac9c4add76c32ff16",
  sourceSha256: "4a26ebbc6e8fbdbe3042780e4ed4577c0bdb0fa6b50114353b595f06d55e48ca",
  dataDate: "2026-01-01",
  verifiedAt: "2026-11-08",
  license: "CC-BY-4.0",
  licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
  termsUrl: "https://nlftp.mlit.go.jp/ksj/other/agreement_01.html",
  attribution: "국토교통성(国土交通省) 국토수치정보 N03 행정구역(2026-01-01)을 trizon estate가 구별 병합·단순화·좌표 변환하여 가공했습니다. 국가가 직접 작성한 지도가 아닙니다.",
  upstreamAcknowledgement: "測量法に基づく国土地理院長承認（複製）R 7JHf 351",
  sourceCrs: "EPSG:6668 JGD2011 geographic (GRS80), source GeoJSON longitude/latitude",
  outputCrs: "EPSG:4326 WGS84 longitude/latitude, RFC 7946 (no crs member)",
  transformation: "Mapshaper -proj wgs84 from=EPSG:6668: JGD2011 / GRS80 to WGS84 geographic. Zero-shift datum approximation (no epoch/grid correction); suitable for this simplified overview, not surveying.",
});
const reader = new GeoJSONReader();
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const polygons = (geometry) => geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
const vertexCount = (features) => features.reduce((sum, f) => sum + polygons(f.geometry).flat().reduce((n, ring) => n + ring.length, 0), 0);
const INPUT_CRS = "urn:ogc:def:crs:EPSG::6668";
const DISSOLVE = "-clean -dissolve N03_007";
// Exploding keeps even small island components during keep-shapes simplification.
const SIMPLIFY = "-explode -simplify weighted interval=20m keep-shapes -clean -dissolve N03_007";
const PROJECT = "-proj wgs84 from=EPSG:6668";
const OUTPUT = "-o result.geojson format=geojson precision=0.000001";

export function verifySource(bytes) {
  if (sha256(bytes) !== SOURCE.sourceSha256) throw new Error("Official N03 source checksum mismatch");
}

function checkedGeometry(geometry) {
  if (!geometry || !["Polygon", "MultiPolygon"].includes(geometry.type)) throw new Error("Expected Polygon/MultiPolygon");
  for (const polygon of polygons(geometry)) {
    if (!polygon.length) throw new Error("Empty polygon");
    for (const ring of polygon) {
      if (ring.length < 4) throw new Error("Invalid ring");
      for (const point of ring) {
        if (point.length !== 2 || !point.every(Number.isFinite) || point[0] < 139.5 || point[0] > 140 || point[1] < 35.5 || point[1] > 35.95) {
          throw new Error("Coordinate outside Tokyo ward bounds");
        }
      }
      if (ring[0][0] !== ring.at(-1)[0] || ring[0][1] !== ring.at(-1)[1]) throw new Error("Unclosed ring");
    }
  }
  const geom = reader.read(geometry);
  const validity = new IsValidOp(geom);
  if (geom.isEmpty() || !validity.isValid() || geom.getArea() <= 0) throw new Error(`Invalid polygon: ${validity.getValidationError()}`);
  return geom;
}

function mainland(geometry) {
  return Array.from({ length: geometry.getNumGeometries() }, (_, i) => geometry.getGeometryN(i))
    .sort((a, b) => b.getArea() - a.getArea())[0];
}

// DE-9IM detects any area overlap and tracks shared boundary segments, not just vertices.
function boundaryPairs(geometries) {
  const pairs = [];
  for (let i = 0; i < geometries.length; i++) {
    for (let j = i + 1; j < geometries.length; j++) {
      if (!geometries[i].getEnvelopeInternal().intersects(geometries[j].getEnvelopeInternal())) continue;
      const relation = RelateOp.relate(geometries[i], geometries[j]);
      if (relation.get(0, 0) >= 0) throw new Error(`Ward interiors overlap: ${i}/${j}`);
      if (relation.get(1, 1) === 1) pairs.push(`${i}/${j}`);
    }
  }
  return pairs;
}

export function validateGeometry(geojson, labels) {
  if (geojson.type !== "FeatureCollection" || geojson.features.length !== 23 || geojson.crs !== undefined) throw new Error("Expected RFC7946 collection of 23 wards");
  const geometries = geojson.features.map((feature, i) => {
    const ward = WARDS[i];
    if (feature.type !== "Feature" || feature.id !== ward.code || feature.properties.wardCode !== ward.code || feature.properties.nameKo !== ward.nameKo || feature.properties.nameJa !== ward.nameJa) {
      throw new Error("Unexpected, duplicate or unordered ward");
    }
    return checkedGeometry(feature.geometry);
  });
  if (labels.length !== 23) throw new Error("Expected 23 labels");
  labels.forEach((label, i) => {
    const ward = WARDS[i];
    if (label.wardCode !== ward.code || label.nameKo !== ward.nameKo || label.nameJa !== ward.nameJa || label.coordinates.length !== 2 || !label.coordinates.every(Number.isFinite)) throw new Error("Invalid label");
    const point = reader.read({ type: "Point", coordinates: label.coordinates });
    if (!RelateOp.contains(mainland(geometries[i]), point)) throw new Error(`Label outside mainland interior: ${ward.code}`);
  });
  return { sharedBoundaryPairs: boundaryPairs(geometries).length };
}

async function processFeatures(features, commands) {
  const result = await mapshaper.applyCommands(`-i source.geojson ${commands} ${OUTPUT}`, {
    "source.geojson": JSON.stringify({ type: "FeatureCollection", features }),
  });
  return JSON.parse(result["result.geojson"].toString());
}

export async function buildWardGeometry(input) {
  if (input?.type !== "FeatureCollection" || input.crs?.properties?.name !== INPUT_CRS || !Array.isArray(input.features)) throw new Error("Expected official JGD2011 N03 FeatureCollection");
  const selected = input.features.filter((f) => WARDS.some((w) => w.code === f.properties?.N03_007));
  if (new Set(selected.map((f) => f.properties.N03_007)).size !== 23) throw new Error("Missing ward");
  for (const feature of selected) {
    const ward = WARDS.find((w) => w.code === feature.properties.N03_007);
    if (feature.type !== "Feature" || feature.properties.N03_001 !== "東京都" || feature.properties.N03_004 !== ward.nameJa) throw new Error("Unexpected source prefecture or ward name");
    checkedGeometry(feature.geometry);
  }
  const before = await processFeatures(selected, `${DISSOLVE} ${PROJECT}`);
  const after = await processFeatures(selected, `${DISSOLVE} ${SIMPLIFY} ${PROJECT}`);
  const sort = (features) => features.sort((a, b) => a.properties.N03_007.localeCompare(b.properties.N03_007));
  sort(before.features); sort(after.features);
  const priorGeometries = before.features.map((f) => checkedGeometry(f.geometry));
  const priorPairs = boundaryPairs(priorGeometries);
  const geojson = { type: "FeatureCollection", features: after.features.map((feature) => {
    const ward = WARDS.find((w) => w.code === feature.properties.N03_007);
    return { type: "Feature", id: ward.code, properties: { wardCode: ward.code, nameKo: ward.nameKo, nameJa: ward.nameJa }, geometry: feature.geometry };
  }) };
  const labels = geojson.features.map((f, i) => {
    const geometry = checkedGeometry(f.geometry);
    const coordinate = InteriorPointArea.getInteriorPoint(mainland(geometry));
    const coordinates = [coordinate.x, coordinate.y].map((v) => Number(v.toFixed(6)));
    if (!RelateOp.contains(mainland(priorGeometries[i]), reader.read({ type: "Point", coordinates }))) throw new Error("Label outside original mainland");
    return { ...f.properties, coordinates };
  });
  const validation = validateGeometry(geojson, labels);
  const afterPairs = boundaryPairs(geojson.features.map((f) => checkedGeometry(f.geometry)));
  if (JSON.stringify(afterPairs) !== JSON.stringify(priorPairs)) throw new Error("Shared ward boundary adjacency changed");
  return { geojson, labels, stats: {
    inputFeatures: selected.length, inputVertices: vertexCount(selected), outputVertices: vertexCount(geojson.features),
    inputPolygons: selected.reduce((n, f) => n + polygons(f.geometry).length, 0),
    outputPolygons: geojson.features.reduce((n, f) => n + polygons(f.geometry).length, 0),
    ...validation,
  } };
}

function labelsModule(labels) {
  return `// Generated by npm run geo:build; source and licence: public/geo/tokyo-wards.source.json\nimport type { WardCode } from "../../types/market";\n\nexport const WARD_LABELS = ${JSON.stringify(labels, null, 2)} as const satisfies readonly {\n  wardCode: WardCode;\n  nameKo: string;\n  nameJa: string;\n  coordinates: readonly [number, number];\n}[];\n`;
}

async function main() {
  const [path, ...extra] = process.argv.slice(2);
  if (!path || extra.length || extname(path) !== ".geojson" || path.split(/[\\/]/).some((part) => part.startsWith(".") && part !== "." && part !== "..")) throw new Error("Usage: npm run geo:build -- /tmp/N03-20260101_13.geojson");
  const stat = await lstat(path);
  if (!stat.isFile() || stat.size > 32_000_000) throw new Error("Expected regular source GeoJSON under 32 MB");
  const bytes = await readFile(path);
  verifySource(bytes);
  const { geojson, labels, stats } = await buildWardGeometry(JSON.parse(bytes.toString("utf8")));
  const output = `${JSON.stringify(geojson)}\n`, labelsSource = labelsModule(labels);
  if (Buffer.byteLength(output) >= 500_000) throw new Error("Ward asset exceeds 500 KB budget");
  const packageVersion = async (name) => JSON.parse(await readFile(new URL(`../../node_modules/${name}/package.json`, import.meta.url), "utf8")).version;
  const metadata = { ...SOURCE,
    processing: [DISSOLVE, SIMPLIFY, PROJECT, OUTPUT, "JSTS validity, disjoint interiors, shared boundary adjacency; largest mainland polygon interior point (also checked before simplification)"],
    ...stats, featureCount: geojson.features.length,
    outputBytes: Buffer.byteLength(output), outputSha256: sha256(output), labelsSha256: sha256(labelsSource),
    tools: { mapshaper: await packageVersion("mapshaper"), jsts: await packageVersion("jsts") },
    reproduce: "See docs/ARCHITECTURE.md N03 instructions: npm ci; download and verify Tokyo ZIP; extract only N03-20260101_13.geojson to /tmp; npm run geo:build -- /tmp/N03-20260101_13.geojson",
  };
  const root = new URL("../../", import.meta.url);
  await mkdir(new URL("public/geo/", root), { recursive: true });
  await mkdir(new URL("src/lib/geo/", root), { recursive: true });
  await writeFile(new URL("public/geo/tokyo-wards.geojson", root), output);
  await writeFile(new URL("src/lib/geo/ward-labels.ts", root), labelsSource);
  await writeFile(new URL("public/geo/tokyo-wards.source.json", root), `${JSON.stringify(metadata, null, 2)}\n`);
  console.log(`N03: ${geojson.features.length} wards, ${stats.inputVertices} → ${stats.outputVertices} vertices, ${metadata.outputBytes} bytes`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
