import type { Metadata } from "next";

import type { Fund } from "./types";
import {
  formatAum,
  formatCount,
  formatDate,
  formatPercent,
  formatPercentPrefixed,
  formatPrice,
} from "./format";

/**
 * The sentence a fund's page offers a search engine.
 *
 * Every fund page used to inherit the site's own description, so a few
 * thousand pages made the same claim and none of them described the fund on
 * it. This writes one per fund out of what the page already shows: its
 * identity, its newest price and the date that price is from, the return over
 * the longest window it has history for, and what it costs to hold.
 *
 * The clauses are added while they fit inside `BUDGET`, so the sentence ends
 * on a full clause rather than mid-number — Google truncates around 155–160
 * characters and a description cut mid-figure reads as broken. Order is by
 * what a reader scanning results wants first, so what drops off the end is
 * what matters least.
 */

/** Characters a description is written to, before truncation would show. */
const BUDGET = 158;

/**
 * Characters the per-page `<title>` is written to. The `title.template` in
 * `app/layout.tsx` appends ` · Fondeks` (10 chars) at render time, so this
 * budget is set so title + template stays under the ~60 char SERP cutoff.
 */
const TITLE_BUDGET = 50;

const TITLE_SEO_SUFFIX = " — Getiri, Fiyat, Analiz";
const TITLE_SHORT_SUFFIX = " — Getiri, Fiyat";

/**
 * The `<title>` for a fund's page. Follows the SEO contract
 * `{Name} ({Code}) — Getiri, Fiyat, Analiz` so every snippet names the fund up
 * front and signals the three things people searching a fund code want
 * (current price, return, deeper analysis). Falls back by trimming the suffix
 * and then the name when the fund name is long enough that the full form
 * would overflow the SERP cutoff.
 */
export function fundTitle(fund: Fund): string {
  const idSuffix = ` (${fund.code})`;
  const base = `${fund.name}${idSuffix}`;

  if (base.length + TITLE_SEO_SUFFIX.length <= TITLE_BUDGET) {
    return `${base}${TITLE_SEO_SUFFIX}`;
  }
  if (base.length + TITLE_SHORT_SUFFIX.length <= TITLE_BUDGET) {
    return `${base}${TITLE_SHORT_SUFFIX}`;
  }

  // Last resort: trim the fund name to make room for the code and an ellipsis.
  const room = TITLE_BUDGET - idSuffix.length - 1;
  const trimmed = fund.name.slice(0, Math.max(1, room)).trimEnd();
  return `${trimmed}…${idSuffix}`;
}

/**
 * Joins what fits and stops there, so a description ends on a whole clause
 * rather than mid-figure. The first clause is kept whichever length it is:
 * something that identifies the page beats nothing.
 */
function fit(clauses: string[]): string {
  return clauses.reduce((sentence, clause) => {
    if (!sentence) return clause;
    const extended = `${sentence} ${clause}`;
    return extended.length <= BUDGET ? extended : sentence;
  }, "");
}

function fold(value: string): string {
  return value.toLocaleLowerCase("tr");
}

/**
 * TEFAS names carry the issuer and usually the category — "Ak Portföy Yeni
 * Teknolojiler Yabancı Hisse Senedi Fonu" is all three at once. Repeating them
 * spends a third of the budget saying what the reader has just read, so each
 * is only added when the name does not already carry it.
 */
function identity(fund: Fund): string {
  const name = fold(fund.name);
  const parts: string[] = [];

  if (!name.includes(fold(fund.founder))) parts.push(fund.founder);

  if (!name.includes(fold(fund.category))) {
    const category = fold(fund.category);
    // "Serbest fon", but "hisse senedi fonu" — the suffix follows the noun.
    parts.push(
      fund.category === "Serbest" ? `${category} fon` : `${category} fonu`,
    );
  }

  const suffix = parts.length > 0 ? ` — ${parts.join(", ")}` : "";
  return `${fund.name} (${fund.code})${suffix}.`;
}

/**
 * The longest window the fund has a return for. A fund launched last month has
 * no yearly figure, and a zero there is absence rather than a flat year, so
 * the sentence falls back rather than claiming 0%.
 */
function returnClause(fund: Fund): string | null {
  const windows: [label: string, value: number][] = [
    ["1 yılda", fund.y1],
    ["3 ayda", fund.m3],
    ["1 ayda", fund.m1],
    ["1 haftada", fund.w1],
  ];

  const first = windows.find(([, value]) => value !== 0);
  if (!first) return null;

  const [label, value] = first;
  return `${label} ${formatPercent(value)} getiri`;
}

export function fundDescription(fund: Fund): string {
  const clauses: string[] = [];

  // Identity first: it is what makes the sentence this fund's and no other's.
  clauses.push(identity(fund));

  const performance = returnClause(fund);
  if (performance) clauses.push(`${performance}.`);

  clauses.push(
    `Son fiyat ${formatPrice(fund.price)} TL (${formatDate(fund.priceDate)}).`,
  );

  const fee = `yönetim ücreti ${formatPercentPrefixed(fund.managementFee, 2)}`;
  clauses.push(
    fund.risk === null
      ? `${fee[0].toLocaleUpperCase("tr")}${fee.slice(1)}.`
      : `Risk ${fund.risk}/7, ${fee}.`,
  );

  if (fund.investors !== null && fund.investors > 0) {
    clauses.push(`${formatCount(fund.investors)} yatırımcı.`);
  }

  if (fund.aum > 0) {
    clauses.push(`${formatAum(fund.aum)} TL büyüklük.`);
  }

  // Everything that still fits, in order, so the tail is what matters least.
  return fit(clauses);
}

/**
 * A legal page's description, from the same lead the page shows.
 *
 * These pages are placeholders: the binding text has to come from counsel, and
 * each one says so rather than shipping invented terms. A description that
 * promised a published policy would be the one part of the page claiming
 * otherwise, so it carries the same caveat — where it fits.
 */
export function legalDescription(lead: string): string {
  return fit([lead, "Metin hazırlanıyor."]);
}

/**
 * The market screen's description, named after what it actually shows. The
 * instruments come from the data rather than a list kept here, so adding one
 * changes the sentence with it.
 */
const SITE_NAME = "Fondeks";

/**
 * Every indexable page gets a canonical pointer and an `og:url`, both pinned
 * to the clean path. Google uses canonical as the tiebreaker for slug variants
 * (case, trailing slash, UTM, ?ref=) and `og:url` is what social platforms
 * carry around. The two are kept in lockstep so a share and a crawl agree on
 * the same URL.
 */
export function canonicalMeta(
  path: string,
): Pick<Metadata, "alternates" | "openGraph"> {
  const url = `${process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") || "https://fondeks.com"}${path.startsWith("/") ? path : `/${path}`}`;
  return {
    alternates: { canonical: url },
    openGraph: { url },
  };
}

export function ogMeta(
  title: string,
  description: string,
  path?: string,
): NonNullable<Metadata["openGraph"]> {
  const url = path
    ? `${process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") || "https://fondeks.com"}${path.startsWith("/") ? path : `/${path}`}`
    : undefined;
  return {
    title,
    description,
    siteName: SITE_NAME,
    locale: "tr_TR",
    type: "website",
    ...(url ? { url } : {}),
  };
}

export function twitterMeta(
  title: string,
  description: string,
): NonNullable<Metadata["twitter"]> {
  return {
    card: "summary_large_image",
    title,
    description,
  };
}

export function marketDescription(instruments: string[]): string {
  const named = instruments.slice(0, 4).join(", ");

  return fit([
    named
      ? `${named} ve diğer göstergelerin güncel seviyeleri.`
      : "Piyasa göstergelerinin güncel seviyeleri.",
    "Fon kategorilerinin ortalama yıllık getirisi ve KAP bildirimleri.",
  ]);
}
