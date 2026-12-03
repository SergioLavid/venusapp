import { describe, expect, it } from "vitest";
import { isCompatible } from "@/lib/venus";

describe("isCompatible", () => {
  it("a man seeking women sees only women", () => {
    const me = { gender: "hombre", interested_in: "mujeres" };
    expect(isCompatible(me, { gender: "mujer", interested_in: "hombres" })).toBe(true);
    expect(isCompatible(me, { gender: "hombre", interested_in: "hombres" })).toBe(false);
  });
  it("a woman seeking men sees only men", () => {
    const me = { gender: "mujer", interested_in: "hombres" };
    expect(isCompatible(me, { gender: "hombre", interested_in: "mujeres" })).toBe(true);
    expect(isCompatible(me, { gender: "mujer", interested_in: "ambos" })).toBe(false);
  });
});
