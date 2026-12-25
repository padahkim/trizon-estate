export const PRICE_COLORS = ["#655276", "#826B9A", "#A185BE", "#C1A4DE", "#E2C9FA"] as const;
export const UNAVAILABLE_COLOR = "#545454";

export interface PriceBin {
  /** Bounds remain yen/m². Every lower bound is inclusive. */
  lower: number;
  upper: number;
  upperInclusive: boolean;
  color: string;
  /** Display-only conversion to 만 엔/m², without merging distinct bounds. */
  lowerLabel: string;
  upperLabel: string;
}

export interface PriceScale {
  kind: "empty" | "equal" | "range";
  bins: readonly PriceBin[];
  colorFor(price: number | null): string;
}

// Shift the shortest round-trippable decimal, rather than divide and round again.
// This also preserves subnormal prices and adjacent floating-point boundaries.
// These are scale-boundary labels, not a final product-wide price precision policy.
function boundaryLabel(yen: number): string {
  const [coefficient, power] = yen.toExponential().split("e");
  const exponent = Number(power) - 4;
  if (exponent < -6 || exponent >= 15) return `${coefficient}e${exponent >= 0 ? "+" : ""}${exponent}`;
  const digits = coefficient.replace(".", "");
  const position = exponent + 1;
  const decimal = position <= 0 ? `0.${"0".repeat(-position)}${digits}`
    : position >= digits.length ? digits + "0".repeat(position - digits.length)
    : `${digits.slice(0, position)}.${digits.slice(position)}`;
  const [integer, fraction] = decimal.split(".");
  return integer.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (fraction ? `.${fraction}` : "");
}

/** Reversible UI design proposal: five equal intervals of all valid latest prices. */
export function buildPriceScale(prices: readonly (number | null)[]): PriceScale {
  const valid = prices.filter((price): price is number => price !== null && Number.isFinite(price) && price > 0);
  if (!valid.length) return { kind: "empty", bins: [], colorFor: () => UNAVAILABLE_COLOR };
  const min = Math.min(...valid);
  const max = Math.max(...valid);
  const bins: PriceBin[] = [];
  if (min === max) {
    bins.push({ lower: min, upper: max, upperInclusive: true, color: PRICE_COLORS[2], lowerLabel: boundaryLabel(min), upperLabel: boundaryLabel(max) });
  } else {
    const edges = Array.from({ length: 6 }, (_, i) => i === 5 ? max : min + (max - min) * (i / 5));
    for (let i = 0; i < 5; i++) {
      // A range narrower than five representable doubles has fewer drawable bins.
      // Drop zero-width intervals instead of emitting contradictory labels.
      if (edges[i] === edges[i + 1]) continue;
      bins.push({ lower: edges[i], upper: edges[i + 1], upperInclusive: false, color: PRICE_COLORS[i], lowerLabel: boundaryLabel(edges[i]), upperLabel: boundaryLabel(edges[i + 1]) });
    }
    bins[bins.length - 1].upperInclusive = true;
  }
  return {
    kind: min === max ? "equal" : "range", bins,
    colorFor(price) {
      if (price === null || !Number.isFinite(price)) return UNAVAILABLE_COLOR;
      return bins.find(bin => price >= bin.lower && (price < bin.upper || bin.upperInclusive && price === bin.upper))?.color ?? UNAVAILABLE_COLOR;
    },
  };
}
