import assert from "node:assert/strict";
import { test } from "node:test";
import { convertAmount, isCountry, quoteForCountry, roundCharge } from "./currency.ts";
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

test("converts every amount, rounds the total up, and the charges add up to it", () => {
  // ₹1925 → $20.71, ₹20 → $0.22: $20.93, charged as $20.99
  const { currency, quote } = quoteForCountry(QUOTE, "US", { INR: 1, USD: 0.01076 });
  assert.equal(currency, "USD");
  assert.deepEqual(quote, { ...QUOTE, travelAmount: 2077, onSiteAmount: 22, amount: 2099, overrunRate: 22 });
});

test("charges end in .49 or .99, never less than the price; INR is unchanged", () => {
  assert.deepEqual(
    [2300, 2349, 2350, 2399, 2400, 1].map((amount) => roundCharge(amount, "CAD")),
    [2349, 2349, 2399, 2399, 2449, 49],
  );
  assert.equal(roundCharge(0, "CAD"), 0);
  assert.equal(roundCharge(194500, "INR"), 194500);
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

test("an amount in every currency with a rate", () => {
  assert.deepEqual(convertAmount(150000, { INR: 1, CAD: 0.01536 }), { INR: 150000, CAD: 2349 });
});

test("only the countries we collect from", () => {
  assert.deepEqual(["IN", "GB", "US", "CA", "IE"].map(isCountry), [true, true, true, true, true]);
  assert.deepEqual(["AE", "toString", "", undefined].map(isCountry), [false, false, false, false]);
});
