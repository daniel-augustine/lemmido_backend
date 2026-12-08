// The airports an airport transfer can go to or come from. The backend sets a leg's
// airport end from here, so the browser can't move it. lemmido_frontend keeps a copy
// (src/components/airport-form/airports.ts).

export const AIRPORT_CODES = ["cok", "trv"] as const;
export type AirportCode = (typeof AIRPORT_CODES)[number];

export const AIRPORTS: Record<AirportCode, { name: string; address: string; lat: number; lng: number }> = {
  cok: {
    name: "Cochin International Airport",
    address: "Cochin International Airport (COK), Nedumbassery, Kochi, Kerala 683111",
    lat: 10.152,
    lng: 76.4019,
  },
  trv: {
    name: "Thiruvananthapuram International Airport",
    address: "Thiruvananthapuram International Airport (TRV), Thiruvananthapuram, Kerala 695008",
    lat: 8.4821,
    lng: 76.92,
  },
};

export function isAirportCode(value: unknown): value is AirportCode {
  return typeof value === "string" && (AIRPORT_CODES as readonly string[]).includes(value);
}
