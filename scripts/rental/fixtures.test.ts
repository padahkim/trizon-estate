import assert from "node:assert/strict";
import test from "node:test";
import { buildingHtml, listHtml, rowHtml } from "./fixtures.ts";

test("builds synthetic list markup with independent row groups and pagination", () => {
  const html = listHtml({
    buildings: buildingHtml([rowHtml(), rowHtml({ id: "jnc_900000000002" })]),
    currentPage: 2,
    linkedPages: [1, 3],
  });
  assert.match(html, /합성맨션A/);
  assert.match(html, /합성주소A/);
  assert.equal(html.match(/<tbody>/g)?.length, 2);
  assert.match(html, /\/chintai\/jnc_900000000002\//);
  assert.match(html, /class="pagination-current">2</);
  assert.match(html, /page=3/);
});

test("can generate a zero-result list without building or pagination markup", () => {
  const html = listHtml({ buildings: "", advertisedCount: "0件" });
  assert.match(html, /class="paginate_set-hit">0件/);
  assert.doesNotMatch(html, /class="cassetteitem"|pagination-parts/);
});
