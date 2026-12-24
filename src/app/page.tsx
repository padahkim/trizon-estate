import { loadMarketData } from "@/lib/server/market-data";
import { rentalEnabled } from "@/lib/server/rental";
import { MarketExplorer } from "@/components/market/market-explorer";

export const dynamic = "force-dynamic";

export default async function Page() {
  const result = await loadMarketData();
  const isDemo = result.marketData !== null && result.isDemo === true;
  return <MarketExplorer result={result} isDemo={isDemo} rentalEnabled={rentalEnabled()} />;
}
