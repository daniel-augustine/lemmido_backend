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

// What's charged for a converted amount: rounded up to end in .49 or .99. INR prices are
// set in whole rupees and stay as they are. (lemmido_frontend src/lib/currency.ts has a copy.)
export function roundCharge(amount: number, currency: string) {
  if (currency === "INR" || amount === 0) return amount;
  return Math.ceil((amount + 1) / 50) * 50 - 1;
}

// An INR quote in `currency`, at `rate`. The travel charge takes the rounding, so the
// charges always add up to the total. A quote an admin still has to price has nothing to convert.
export function convertQuote(quote: Quote, currency: string, rate: number): Quote {
  if (quote.approvalMode === "admin") return quote;
  const onSiteAmount = Math.round(quote.onSiteAmount * rate);
  const amount = roundCharge(Math.round(quote.travelAmount * rate) + onSiteAmount, currency);
  return {
    ...quote,
    travelAmount: amount - onSiteAmount,
    onSiteAmount,
    amount,
    overrunRate: Math.round(quote.overrunRate * rate),
  };
}

// An INR quote in the country's currency, or still in INR when there's no rate for it
export function quoteForCountry(quote: Quote, country: Country, rates: ExchangeRates): { currency: Currency; quote: Quote } {
  const currency = COUNTRY_CURRENCY[country];
  const rate = rates[currency];
  // An admin enters the price in the customer's currency, so no rate is needed
  if (quote.approvalMode === "admin") return { currency, quote };
  return rate === undefined ? { currency: "INR", quote } : { currency, quote: convertQuote(quote, currency, rate) };
}

// An INR price in every currency there's a rate for, rounded as it's charged
export function convertAmount(amount: number, rates: ExchangeRates): Partial<Record<Currency, number>> {
  return Object.fromEntries(Object.entries(rates).map(([currency, rate]) => [currency, roundCharge(Math.round(amount * rate), currency)]));
}
