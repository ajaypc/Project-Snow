import { describe, expect, it } from "vitest";
import { formatCurrency } from "@/lib/utils";

describe("formatCurrency", () => {
  it.each([
    [42.5, "$42.50"], [42.55, "$42.55"], [250, "$250"], [0, "$0"], [1234.1, "$1,234.10"], [-3.5, "-$3.50"],
    [99.999, "$100"], [0.1 + 0.2, "$0.30"],
  ])("%s is %s", (amount, shown) => expect(formatCurrency(amount)).toBe(shown));
});
