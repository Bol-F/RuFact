// Supplemental discovery vocabulary. These forms do not establish ownership of
// a channel or a position. The registry supplies those facts after review.
export interface SupplementalForms {
  readonly names?: readonly string[];
  readonly acronyms?: readonly string[];
  readonly former?: {
    readonly names?: readonly string[];
    readonly acronyms?: readonly string[];
    /** Inclusive discovery window. Link to an earlier body only through the reviewed registry. */
    readonly from?: string;
    readonly through?: string;
  };
}

export const ENTITY_FORMS: ReadonlyMap<string, SupplementalForms> = new Map([
  ["uz.cbu", { names: ["Central Bank", "Центральный банк", "Центрального банка"], acronyms: ["MB"] }],
  ["uz.ssv", {
    names: ["Ministry of Health", "Health Ministry", "Минздрава", "Минздраву", "Минздравом"],
    acronyms: ["SSV", "МЗ РУз"],
  }],
  ["uz.gov", {
    names: ["Cabinet of Ministers", "Bosh vazir", "Prime Minister", "премьер-министр"],
    acronyms: ["VM", "VMQ"],
  }],
  ["uz.railway", { acronyms: ["UTY", "ЎТЙ"] }],
  ["uz.mfa", { names: ["Foreign Ministry", "Ministry of Foreign Affairs"], acronyms: ["TIV"] }],
  ["uz.iiv", { names: ["Interior Ministry", "Ministry of Internal Affairs"] }],
  ["uz.prokuratura", { names: ["Bosh prokuror"], acronyms: ["ГП Узбекистана"] }],
  ["uz.president", { names: [
    "President", "президента", "президента Узбекистана", "президентом",
    "Mirziyoyev", "Mirziyoev", "Sh. Mirziyoyev", "Sh. M. Mirziyoyev", "Shavkat Mirziyoev",
    "Шавката Мирзиёева", "Мирзиёева", "Мирзиёеву", "Мирзиёевым",
    "Prezident Shavkat Mirziyoyev", "President Shavkat Mirziyoyev",
  ] }],
  ["uz.soliq", {
    // PF-269. DSQ can also mean Davlat statistika qoʻmitasi.
    former: {
      names: ["Davlat soliq qoʻmitasi", "Государственный налоговый комитет"],
      acronyms: ["DSQ", "ГНК"],
      through: "2022-12-31",
    },
  }],
  ["uz.imv", {
    names: ["Минэкономфин"],
    former: {
      names: ["Moliya vazirligi", "Министерство финансов", "Минфин", "Минфина", "Минфину", "Минфином"],
      through: "2022-12-31",
    },
  }],
  ["uz.stat", {
    names: ["stat.uz", "National Statistics Committee"],
    // Use the successor's actual registry start as the upper bound (PQ-75).
    former: { names: ["Statistika agentligi", "Агентство статистики"], from: "2023-01-01" },
  }],
  ["intl.who", { acronyms: ["JSST"] }],
  ["intl.imf", { acronyms: ["XVF"] }],
]);
