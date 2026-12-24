import { isIP } from "node:net";
import { plainName } from "#src/shared/plain-name.ts";

export interface Place {
  ip?: string;
  /** Two letters, such as "UZ". */
  country?: string;
  city?: string;
}

/** Enough to recognise one's own network, too little for somebody with a copied cookie: 203.0.113.… or 2001:db8:… */
export function partOfAddress(ip: string): string {
  return ip.includes(":") ? `${ip.split(":").filter(Boolean).slice(0, 2).join(":")}:…` : `${ip.split(".").slice(0, 3).join(".")}.…`;
}

/**
 * Where a visit came from: the address, and the country and city that Vercel works out from it. Vercel writes these headers
 * itself. Anywhere else a visitor could write them, so there they are not believed.
 */
export function readPlace(headers: Headers, address: string, onVercel: boolean): Place {
  const place: Place = isIP(address) ? { ip: address } : {};
  if (!onVercel) return place;
  const country = headers.get("x-vercel-ip-country");
  if (country && /^[A-Z]{2}$/u.test(country)) place.country = country;
  const city = headers.get("x-vercel-ip-city");
  if (city) {
    let name = city;
    try { name = decodeURIComponent(city); } catch { /* Not encoded after all. */ }
    const plain = plainName(name, 60);
    if (plain) place.city = plain;
  }
  return place;
}
