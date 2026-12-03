import type { ExchangeRates } from "@lemmido/shared";

// Central banks' reference rates from INR (frankfurter.dev: free, no key)
const RATES_URL = "https://api.frankfurter.dev/v2/rates?base=inr&quotes=usd,gbp,eur,cad";
const REFRESH_MS = 12 * 60 * 60 * 1000;
// After a failed try, the rates we have are used this long before trying again
const RETRY_MS = 10 * 60 * 1000;
const TIMEOUT_MS = 4000;

let rates: ExchangeRates = { INR: 1 };
let refreshAt = 0;
let refreshing: Promise<void> | null = null;

async function refresh() {
  try {
    const res = await fetch(RATES_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rows = (await res.json()) as { quote: string; rate: number }[];
    const rate = (currency: string) => {
      const value = rows.find((row) => row.quote === currency)?.rate;
      if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) throw new Error(`No rate for ${currency}`);
      return value;
    };
    rates = { INR: 1, USD: rate("USD"), GBP: rate("GBP"), EUR: rate("EUR"), CAD: rate("CAD") };
    refreshAt = Date.now() + REFRESH_MS;
  } catch (error) {
    console.error("Couldn't refresh the exchange rates:", error);
    refreshAt = Date.now() + RETRY_MS;
  }
}

// Today's exchange rates, or the last ones we got. Only INR if there never were any.
export async function exchangeRates() {
  if (Date.now() >= refreshAt) {
    refreshing ??= refresh().finally(() => (refreshing = null));
    await refreshing;
  }
  return rates;
}
