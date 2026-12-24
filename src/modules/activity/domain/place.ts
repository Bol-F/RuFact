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
