import { parseQuery } from "@/lib/rental/contract";
import { findRentals, isLocalRequest, rentalEnabled } from "@/lib/server/rental";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

/** Local-only. The public build answers 404. */
export function GET(request: Request): Response {
  if (!rentalEnabled() || !isLocalRequest(request.headers)) return new Response(null, { status: 404 });
  const query = parseQuery(new URL(request.url).searchParams);
  if (!query) return Response.json({ error: "invalid" }, { status: 400, headers });
  return Response.json(findRentals(query.filters, query.page), { headers });
}
