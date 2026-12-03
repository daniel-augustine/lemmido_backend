// Converting prices to the currency of the customer's country. Our rates are in INR;
// every currency here has 100 minor units (paise, pence, cents), so one factor converts both.

import type { Quote } from "./pricing.ts";

// The countries we collect payments from, and what they pay in
export const COUNTRY_CURRENCY = { IN: "INR", GB: "GBP", US: "USD", CA: "CAD", IE: "EUR" } as const;

export type Country = keyof typeof COUNTRY_CURRENCY;
export type Currency = (typeof COUNTRY_CURRENCY)[Country];

// What ₹1 is worth in each currency. One we have no rate for is left out.
export type ExchangeRates = { INR: 1 } & Partial<Record<Currency, number>>;

export function isCountry(value: unknown): value is Country {
  return typeof value === "string" && Object.hasOwn(COUNTRY_CURRENCY, value);
}

// An INR quote at `rate`. The total is the sum of the converted charges, so it always
// matches the lines above it. A quote an admin still has to price has nothing to convert.
export function convertQuote(quote: Quote, rate: number): Quote {
  if (quote.approvalMode === "admin") return quote;
  const travelAmount = Math.round(quote.travelAmount * rate);
  const onSiteAmount = Math.round(quote.onSiteAmount * rate);
  return {
    ...quote,
    travelAmount,
    onSiteAmount,
    amount: travelAmount + onSiteAmount,
    overrunRate: Math.round(quote.overrunRate * rate),
  };
}

// An INR quote in the country's currency, or still in INR when there's no rate for it
export function quoteForCountry(quote: Quote, country: Country, rates: ExchangeRates): { currency: Currency; quote: Quote } {
  const currency = COUNTRY_CURRENCY[country];
  const rate = rates[currency];
  // An admin enters the price in the customer's currency, so no rate is needed
  if (quote.approvalMode === "admin") return { currency, quote };
  return rate === undefined ? { currency: "INR", quote } : { currency, quote: convertQuote(quote, rate) };
}
