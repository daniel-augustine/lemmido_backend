import assert from "node:assert/strict";
import { test } from "node:test";
import { isCountry, quoteForCountry } from "./currency.ts";
import type { Quote } from "./pricing.ts";

const QUOTE: Quote = {
  approvalMode: "auto",
  amount: 194500,
  travelAmount: 192500,
  onSiteAmount: 2000,
  billedKm: 77,
  billedDriveHrs: null,
  billedOnSiteHrs: 1,
  overrunRate: 2000,
};

test("converts every amount, and the total is the sum of the charges", () => {
  // ₹1925 → $20.71 (20.7130), ₹20 → $0.22 (0.2152)
  const { currency, quote } = quoteForCountry(QUOTE, "US", { INR: 1, USD: 0.01076 });
  assert.equal(currency, "USD");
  assert.deepEqual(quote, { ...QUOTE, travelAmount: 2071, onSiteAmount: 22, amount: 2093, overrunRate: 22 });
});

test("India pays the INR price unchanged", () => {
  assert.deepEqual(quoteForCountry(QUOTE, "IN", { INR: 1 }), { currency: "INR", quote: QUOTE });
});

test("without an exchange rate the price stays in INR", () => {
  assert.deepEqual(quoteForCountry(QUOTE, "IE", { INR: 1, USD: 0.01 }), { currency: "INR", quote: QUOTE });
});

test("an admin's quote is in the customer's currency", () => {
  const quote: Quote = { approvalMode: "admin", reason: "x" };
  assert.deepEqual(quoteForCountry(quote, "CA", { INR: 1 }), { currency: "CAD", quote });
});

test("only the countries we collect from", () => {
  assert.deepEqual(["IN", "GB", "US", "CA", "IE"].map(isCountry), [true, true, true, true, true]);
  assert.deepEqual(["AE", "toString", "", undefined].map(isCountry), [false, false, false, false]);
});
