import { expect, test } from "vitest";
import { cn } from "./utils";

test("caller classes override conflicting Tailwind defaults while retaining conditional classes", () => {
  expect(cn("px-4 text-sm", false, { "font-medium": true }, "px-6")).toBe("text-sm font-medium px-6");
});
