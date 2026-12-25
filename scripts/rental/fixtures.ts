// Synthetic markup only. The structure mirrors the list, all property values are invented.
interface RowOptions {
  id?: string;
  href?: string;
  sourceIds?: string[];
  floor?: string;
  layout?: string;
  area?: string;
  rent?: string;
  fee?: string;
  deposit?: string;
  keyMoney?: string;
}

export function rowHtml({
  id = "jnc_900000000001",
  href = `/chintai/${id}/`,
  sourceIds = ["900000000011"],
  floor = "6階",
  layout = "1LDK",
  area = "42.25m<sup>2</sup>",
  rent = "16.5万円",
  fee = "8000円",
  deposit = "-",
  keyMoney = "16.5万円",
}: RowOptions = {}): string {
  return `<tr class="js-cassette_link">
    <td><input type="checkbox" name="selection"></td>
    <td><img alt="합성 이미지"></td>
    <td>${floor}</td>
    <td><span class="cassetteitem_price--rent">${rent}</span>
      <span class="cassetteitem_price--administration">${fee}</span></td>
    <td><span class="cassetteitem_price--deposit">${deposit}</span>
      <span class="cassetteitem_price--gratuity">${keyMoney}</span></td>
    <td><span class="cassetteitem_madori">${layout}</span>
      <span class="cassetteitem_menseki">${area}</span></td>
    <td>${sourceIds.map((bc) => `<input type="hidden" name="bc" value="${bc}">`).join("")}
      <a class="js-cassette_link_href" href="${href}">詳細</a></td>
    <td>합성 문의 정보</td>
  </tr>`;
}

interface BuildingOptions {
  name?: string;
  address?: string;
  kind?: string;
  age?: string;
  stories?: string;
}

export function buildingHtml(rows = [rowHtml()], {
  name = "합성맨션A",
  address = "합성주소A",
  kind = "賃貸マンション",
  age = "築8年",
  stories = "10階建",
}: BuildingOptions = {}): string {
  return `<div class="cassetteitem">
    <div class="cassetteitem_content-label">${kind}</div>
    <div class="cassetteitem_content-title">${name}</div>
    <div class="cassetteitem_detail-col1">${address}</div>
    <div class="cassetteitem_detail-col2">
      <div class="cassetteitem_detail-text">合成線/合成駅 歩8分</div>
      <div class="cassetteitem_detail-text">合成別線/合成別駅 バス10分</div>
    </div>
    <div class="cassetteitem_detail-col3"><div>${age}</div><div>${stories}</div></div>
    <table><thead><tr><th></th><th></th><th class="cassetteitem_other-col03">階</th></tr></thead>
      ${rows.map((row) => `<tbody>${row}</tbody>`).join("")}
    </table>
  </div>`;
}

interface ListOptions {
  buildings?: string;
  advertisedCount?: string | null;
  currentPage?: number;
  linkedPages?: number[];
  beforeList?: string;
  afterList?: string;
}

export function listHtml({
  buildings = buildingHtml(),
  advertisedCount = "98765件",
  currentPage = 1,
  linkedPages = [],
  beforeList = "",
  afterList = "",
}: ListOptions = {}): string {
  const pagination = currentPage === 1 && linkedPages.length === 0 ? "" : `
    <ol class="pagination-parts">
      <li class="pagination-current">${currentPage}</li>
      ${linkedPages.map((page) => `<li><a href="?page=${page}">${page}</a></li>`).join("")}
    </ol>`;
  const count = advertisedCount === null ? "" : `<span class="paginate_set-hit">${advertisedCount}</span>`;
  return `<!doctype html><html lang="ja"><head><title>合成賃貸一覧</title></head><body>
    ${beforeList}${count}${buildings}${pagination}${afterList}
  </body></html>`;
}
