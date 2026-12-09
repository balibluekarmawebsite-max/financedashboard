import { describe, expect, it } from "vitest";
import { idr, variance } from "@/lib/finance-format";

describe("variance status", () => {
  it("ahead when above budget", () => expect(variance(105, 100).status).toBe("ahead"));
  it("watch when less than 5% behind", () => expect(variance(97, 100).status).toBe("watch"));
  it("behind when 5% or more behind", () => expect(variance(90, 100).status).toBe("behind"));
  it("inverts for costs", () => expect(variance(0.3, 0.25, false).status).toBe("behind"));
});
describe("idr", () => {
  it("abbreviates billions", () => expect(idr(4_820_000_000)).toBe("Rp 4.82 B"));
});
