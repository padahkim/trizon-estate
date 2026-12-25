import type { WardCode } from "../../types/market";

export const WARDS = [
  { code: "13101", nameKo: "지요다구", nameJa: "千代田区" },
  { code: "13102", nameKo: "주오구", nameJa: "中央区" },
  { code: "13103", nameKo: "미나토구", nameJa: "港区" },
  { code: "13104", nameKo: "신주쿠구", nameJa: "新宿区" },
  { code: "13105", nameKo: "분쿄구", nameJa: "文京区" },
  { code: "13106", nameKo: "다이토구", nameJa: "台東区" },
  { code: "13107", nameKo: "스미다구", nameJa: "墨田区" },
  { code: "13108", nameKo: "고토구", nameJa: "江東区" },
  { code: "13109", nameKo: "시나가와구", nameJa: "品川区" },
  { code: "13110", nameKo: "메구로구", nameJa: "目黒区" },
  { code: "13111", nameKo: "오타구", nameJa: "大田区" },
  { code: "13112", nameKo: "세타가야구", nameJa: "世田谷区" },
  { code: "13113", nameKo: "시부야구", nameJa: "渋谷区" },
  { code: "13114", nameKo: "나카노구", nameJa: "中野区" },
  { code: "13115", nameKo: "스기나미구", nameJa: "杉並区" },
  { code: "13116", nameKo: "도시마구", nameJa: "豊島区" },
  { code: "13117", nameKo: "기타구", nameJa: "北区" },
  { code: "13118", nameKo: "아라카와구", nameJa: "荒川区" },
  { code: "13119", nameKo: "이타바시구", nameJa: "板橋区" },
  { code: "13120", nameKo: "네리마구", nameJa: "練馬区" },
  { code: "13121", nameKo: "아다치구", nameJa: "足立区" },
  { code: "13122", nameKo: "가쓰시카구", nameJa: "葛飾区" },
  { code: "13123", nameKo: "에도가와구", nameJa: "江戸川区" },
] as const satisfies readonly { code: WardCode; nameKo: string; nameJa: string }[];

export const WARD_CODES: readonly WardCode[] = WARDS.map(({ code }) => code);

export function isWardCode(value: unknown): value is WardCode {
  return typeof value === "string" && WARD_CODES.some((code) => code === value);
}
