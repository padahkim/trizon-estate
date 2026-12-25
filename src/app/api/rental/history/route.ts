import { isLocalRequest, priceHistory, rentalEnabled } from "@/lib/server/rental";

export const dynamic = "force-dynamic";

export function GET(request: Request): Response {
  if (!rentalEnabled() || !isLocalRequest(request.headers)) return new Response(null, { status: 404 });
  const points = priceHistory(new URL(request.url).searchParams.get("id") ?? "");
  return points ? Response.json(points, { headers: { "Cache-Control": "no-store" } }) : new Response(null, { status: 404 });
}
