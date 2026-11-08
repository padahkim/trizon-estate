import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createHash } from "node:crypto";
import { WARDS } from "../../src/lib/domain/wards.ts";
import { buildWardGeometry, validateGeometry, verifySource, SOURCE } from "./build-wards.mjs";

const root = new URL("../../", import.meta.url);
const readJson = async (path) => JSON.parse(await readFile(new URL(path, root), "utf8"));
// Small synthetic shapes exercise the processor only; never written to the public asset.
function sample() {
  const features = WARDS.map(({ code, nameJa }, i) => {
    const x = 139.6 + i * 0.01;
    return { type: "Feature", properties: { N03_001: "東京都", N03_004: nameJa, N03_007: code },
      geometry: { type: "Polygon", coordinates: [[[x, 35.7], [x + 0.01, 35.7], [x + 0.01, 35.71], [x, 35.71], [x, 35.7]]] } };
  });
  return { type: "FeatureCollection", crs: { type: "name", properties: { name: "urn:ogc:def:crs:EPSG::6668" } }, features };
}

test("merges repeated ward parts, retains islands, and generates one interior mainland label per ward", async () => {
  const input = sample();
  const extra = structuredClone(input.features[0]);
  extra.geometry.coordinates[0] = [[139.5, 35.6], [139.501, 35.6], [139.501, 35.601], [139.5, 35.601], [139.5, 35.6]];
  input.features.push(extra);
  const result = await buildWardGeometry(input);
  assert.equal(result.geojson.features.length, 23);
  assert.deepEqual(result.geojson.features.map((f) => f.id), WARDS.map((w) => w.code));
  assert.equal(result.geojson.features[0].geometry.type, "MultiPolygon");
  assert.equal(result.labels.length, 23);
  assert.ok(result.labels[0].coordinates[0] > 139.6);
  assert.ok(result.labels.every((label) => label.coordinates.length === 2));
  validateGeometry(result.geojson, result.labels);
  assert.deepEqual(await buildWardGeometry(input), result);
});

test("simplifies a shared jagged boundary once without introducing gaps or overlaps", async () => {
  const input = sample();
  const left = input.features[0], right = input.features[1];
  const edge = [[139.61, 35.7], [139.61001, 35.702], [139.61, 35.704], [139.61001, 35.706], [139.61, 35.708], [139.61, 35.71]];
  left.geometry.coordinates[0] = [[139.6, 35.7], ...edge, [139.6, 35.71], [139.6, 35.7]];
  right.geometry.coordinates[0] = [[139.61, 35.7], [139.62, 35.7], [139.62, 35.71], ...edge.toReversed()];
  const result = await buildWardGeometry(input);
  assert.ok(result.stats.outputVertices < result.stats.inputVertices);
  assert.ok(result.stats.sharedBoundaryPairs >= 1);
  validateGeometry(result.geojson, result.labels);
});


test("places the label inside a mainland with a central hole rather than in the hole", async () => {
  const input = sample();
  input.features[0].geometry.coordinates.push([[139.603, 35.703], [139.603, 35.707], [139.607, 35.707], [139.607, 35.703], [139.603, 35.703]]);
  const result = await buildWardGeometry(input);
  validateGeometry(result.geojson, result.labels);
  const [x, y] = result.labels[0].coordinates;
  assert.ok(x < 139.603 || x > 139.607 || y < 35.703 || y > 35.707);
});

for (const [name, change] of [
  ["missing ward", (s) => s.features.pop()],
  ["wrong CRS", (s) => { s.crs.properties.name = "EPSG:3857"; }],
  ["wrong prefecture", (s) => { s.features[0].properties.N03_001 = "千葉県"; }],
  ["wrong ward name", (s) => { s.features[0].properties.N03_004 = "不明区"; }],
  ["invalid polygon", (s) => { s.features[0].geometry.coordinates[0] = [[139.6, 35.7], [139.61, 35.71], [139.6, 35.71], [139.61, 35.7], [139.6, 35.7]]; }],
  ["out of Tokyo", (s) => { s.features[0].geometry.coordinates[0][1][0] = 160; }],
]) test(`rejects ${name} before producing assets`, async () => {
  const input = sample(); change(input);
  await assert.rejects(buildWardGeometry(input));
});

test("pinned official source hash rejects changed or synthetic input", () => {
  assert.throws(() => verifySource(Buffer.from(JSON.stringify(sample()))), /checksum/i);
  assert.throws(() => verifySource(Buffer.from("{}")), /checksum/i);
});

test("committed official asset is valid, bounded, unique, small and agrees with one mainland label per ward", async () => {
  const geojson = await readJson("public/geo/tokyo-wards.geojson");
  const { WARD_LABELS } = await import("../../src/lib/geo/ward-labels.ts");
  assert.equal(geojson.features.length, 23);
  assert.equal(WARD_LABELS.length, 23);
  assert.deepEqual(geojson.features.map((f) => f.id), WARDS.map((w) => w.code));
  assert.equal(geojson.crs, undefined); // RFC 7946 lon/lat, no legacy JGD2011 declaration.
  assert.ok((await readFile(new URL("public/geo/tokyo-wards.geojson", root))).length < 500_000);
  assert.ok(geojson.features.some((f) => f.geometry.type === "MultiPolygon"));
  validateGeometry(geojson, WARD_LABELS);
  const invalid = structuredClone(WARD_LABELS);
  invalid[0].coordinates = [139.5, 35.5];
  assert.throws(() => validateGeometry(geojson, invalid), /label/i);
});

test("asset provenance records the official Tokyo download, dates, CC BY, conversion, versions and reproducible hashes", async () => {
  const metadata = await readJson("public/geo/tokyo-wards.source.json");
  const bytes = await readFile(new URL("public/geo/tokyo-wards.geojson", root));
  const labels = await readFile(new URL("src/lib/geo/ward-labels.ts", root));
  assert.equal(metadata.sourcePage, "https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2026.html");
  assert.equal(metadata.sourceArchive, "https://nlftp.mlit.go.jp/ksj/gml/data/N03/N03-2026/N03-20260101_13_GML.zip");
  assert.equal(metadata.dataDate, "2026-01-01");
  assert.equal(metadata.archiveSha256, "94f10b26256566db970dd74b09d614f059c1e8a432f9244ac9c4add76c32ff16");
  assert.equal(metadata.inputPolygons, 118);
  assert.equal(metadata.outputPolygons, metadata.inputPolygons);
  assert.equal(metadata.sharedBoundaryPairs, 56);
  assert.equal(metadata.license, "CC-BY-4.0");
  assert.match(metadata.attribution, /国土交通省/);
  assert.match(metadata.attribution, /가공/);
  assert.match(metadata.sourceCrs, /6668/);
  assert.match(metadata.outputCrs, /4326/);
  assert.match(metadata.transformation, /GRS80/);
  assert.match(metadata.transformation, /WGS84/);
  assert.ok(metadata.processing.some((step) => step.includes("dissolve")));
  assert.ok(metadata.processing.some((step) => step.includes("simplify")));
  assert.equal(metadata.sourceSha256, SOURCE.sourceSha256);
  assert.equal(metadata.outputSha256, createHash("sha256").update(bytes).digest("hex"));
  assert.equal(metadata.labelsSha256, createHash("sha256").update(labels).digest("hex"));
  assert.equal(metadata.outputBytes, bytes.length);
  assert.equal(metadata.featureCount, 23);
  assert.ok(metadata.outputVertices < metadata.inputVertices);
  assert.match(metadata.reproduce, /geo:build/);
  for (const name of ["mapshaper", "jsts"]) {
    const pkg = await readJson(`node_modules/${name}/package.json`);
    assert.equal(metadata.tools[name], pkg.version);
  }
});
