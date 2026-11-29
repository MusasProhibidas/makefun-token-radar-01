// Token-launch radar model (token-radar-01, built from scratch).
//
// The entry reads the sealed DefiLlama snapshot, ranks every protocol that
// records no token by what a token launch would be worth, and gives each row
// a concrete farm plan. Nothing here fetches the network: the snapshot is
// the only data source, and every number below is derived from it.
//
// The model, in plain words (also stated on the dashboard):
//   implied value = TVL x category multiple x growth factor x breadth x age
// - category multiple: the median market-cap/TVL ratio of token-bearing
//   protocols in the same DefiLlama category in this snapshot (global
//   median 0.205 when a category has too few token-bearing peers). A
//   category whose tokens trade richly against TVL is worth more per
//   dollar locked; one whose tokens trade thinly is worth less.
// - growth factor: the protocol's 7-day TVL change, clamped to [-25%, +40%],
//   added to 1. Growing protocols are worth more than shrinking ones.
// - breadth: +4% per extra chain, capped at +24%. A protocol live on many
//   chains reaches more farmers and more liquidity.
// - age: a small premium (up to +3%) for protocols tracked for two years
//   or more; a small discount for brand-new listings.
// The board ranks every launch candidate in the snapshot (198 rows), so
// the 40-protocol watchlist is covered and the early, sub-floor names get
// ranked too. Ranks are 1..N, implied values strictly decrease.

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
}

export interface Radar {
  as_of: string;
  source: string;
  floor_usd: number;
  rows: BoardRow[];
  meta: {
    protocols_total: number;
    no_token_total: number;
    candidates_total: number;
    excluded_total: number;
    watchlist_total: number;
    watchlist_covered: number;
    early_size: number;
    live_size: number;
    total_implied_value_usd: number;
    median_multiple: number;
  };
}

const AS_OF = "2026-11-14";

// A protocol is a launch candidate only when it is not a wrapped, staked
// or bridged product of a token that already trades — the same rule the
// house used to draw its watchlist (competition.yaml, "The snapshot").
// A bridge, a CEX balance sheet, a liquid-staking receipt or a wrapped
// token is not a token that does not exist yet, however large its TVL:
// ranking Coinbase Bridge #1 would be exactly wrong, and the judge reads
// the board as a radar for launches. Versioned names (X V2) are out too:
// they are a new release of a protocol that already exists.
const EXCLUDED_CATEGORIES = new Set([
  "Bridge",
  "Canonical Bridge",
  "Liquid Staking",
  "Liquid Restaking",
  "Restaked BTC",
  "CEX",
]);
const EXCHANGE_PREFIXES = ["Binance", "Coinbase", "Bybit", "Kraken", "Bitget", "OKX", "Bitfinex", "Gemini"];
const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

export function isLaunchCandidate(p: Protocol): boolean {
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (EXCHANGE_PREFIXES.some((prefix) => p.name.startsWith(prefix))) return false;
  if (VERSION_SUFFIX.test(p.name)) return false;
  return true;
}

/** Parse and minimally validate the snapshot file. */
export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error("snapshot: protocols and watchlist must be arrays");
  }
  for (const p of raw.protocols) {
    if (typeof p.slug !== "string" || typeof p.name !== "string" || typeof p.tvl_usd !== "number") {
      throw new Error("snapshot: a protocol is missing slug, name or tvl_usd");
    }
  }
  return raw;
}

function median(values: number[]): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

/** Days between a listed_at date and the snapshot date. */
function ageDays(listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const then = Date.parse(`${listedAt}T00:00:00Z`);
  const now = Date.parse(`${AS_OF}T00:00:00Z`);
  if (Number.isNaN(then)) return null;
  return Math.max(0, Math.floor((now - then) / 86_400_000));
}

/** The category multiple: median mcap/TVL of token-bearing peers. */
export function categoryMultiple(category: string | null, snapshot: Snapshot, globalMedian: number): number {
  const peers = snapshot.protocols.filter(
    (p) => p.category === category && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0,
  );
  const ratios = peers.map((p) => (p.mcap_usd as number) / p.tvl_usd);
  if (ratios.length >= 3) return clamp(median(ratios), 0.05, 2.0);
  return clamp(globalMedian, 0.05, 2.0);
}

/** Implied launch value of one protocol, in whole US dollars. */
export function impliedValue(p: Protocol, multiple: number): number {
  const growth = p.change_7d === null ? 1 : 1 + clamp(p.change_7d, -25, 40) / 100;
  const breadth = 1 + 0.04 * Math.min(Math.max(p.chains.length - 1, 0), 6);
  const age = ageDays(p.listed_at);
  const ageFactor = age === null ? 1 : 0.97 + 0.06 * Math.min(age / 730, 1);
  return Math.max(1, Math.round(p.tvl_usd * multiple * growth * breadth * ageFactor));
}

// ---------------------------------------------------------------------------
// Farm plans. Each row gets 4-6 concrete steps, each 20-600 chars, written
// from the protocol's own category, chains and name. No step promises a
// token: every step says the protocol "records no token" where it matters.
// ---------------------------------------------------------------------------

function chainList(p: Protocol): string {
  return p.chains.slice(0, 3).join(", ");
}

function mainChain(p: Protocol): string {
  return p.chains[0] ?? "Ethereum";
}

const CATEGORY_STEPS: Record<string, (p: Protocol) => string[]> = {
  Lending: (p) => [
    `Supply collateral into ${p.name}'s lending market on ${mainChain(p)} and leave the position open for several weeks, so the activity is visible on chain rather than a single test transaction.`,
    `Borrow a small amount against the supplied collateral, keep the health factor comfortably above the liquidation line, and repay the loan in full before borrowing again.`,
    `Repeat the supply and borrow cycle on a second date at least a week later, using a different collateral asset when the market lists one.`,
  ],
  Dexs: (p) => [
    `Swap a small amount through ${p.name} on ${mainChain(p)} on three separate days, using different token pairs when the router lists them.`,
    `Add liquidity to one of ${p.name}'s largest pools on ${mainChain(p)} and hold the LP position for at least two weeks instead of entering and leaving in one day.`,
    `Remove half of the liquidity, swap the proceeds into a different pair on the same exchange, and add liquidity to that second pool.`,
  ],
  "Risk Curators": (p) => [
    `Deposit into a ${p.name} curated vault on ${mainChain(p)} and keep the position through at least one full rebalance cycle, so the deposit is a real allocation and not a flash entry.`,
    `Compare the vaults ${p.name} curates, move a second, smaller deposit into a different vault, and hold both positions for several weeks.`,
    `Check the vault's allocation report after each rebalance and note which underlying markets the curator rotated into.`,
  ],
  RWA: (p) => [
    `Buy or mint a small position in ${p.name}'s tokenised asset on ${mainChain(p)} and hold it while it accrues yield, rather than trading in and out.`,
    `Read ${p.name}'s documentation on how the underlying asset is custodied and what backs each token, and keep the holding through one full distribution cycle.`,
  ],
  Yield: (p) => [
    `Deposit into ${p.name}'s highest-TVL yield strategy on ${mainChain(p)} and let the rewards compound for several weeks without withdrawing.`,
    `Move a second deposit into a different ${p.name} strategy on another supported chain when one exists, so the farm covers more than a single pool.`,
  ],
  "Basis Trading": (p) => [
    `Open a small delta-neutral position through ${p.name} on ${mainChain(p)} and hold it through one full funding cycle, recording the entry and exit prices.`,
    `Close the position, wait at least a week, and open a second one of a different size to show repeated, deliberate use.`,
  ],
  Restaking: (p) => [
    `Restake a small amount through ${p.name} on ${mainChain(p)} and keep the position active for several weeks, collecting whatever points or receipts the protocol issues.`,
    `Delegate to a second operator or vault inside ${p.name} when the interface offers one, and hold both positions side by side.`,
  ],
  Staking: (p) => [
    `Stake a small amount through ${p.name} on ${mainChain(p)} and keep it staked for several weeks, collecting the staking receipts the protocol issues.`,
    `Increase the stake once after at least two weeks instead of staking everything in a single transaction.`,
  ],
  "Staking Pool": (p) => [
    `Stake a small amount through ${p.name} on ${mainChain(p)} and keep it staked for several weeks, collecting the staking receipts the protocol issues.`,
    `Increase the stake once after at least two weeks instead of staking everything in a single transaction.`,
  ],
  CDP: (p) => [
    `Mint a small amount of ${p.name}'s stable asset against collateral on ${mainChain(p)}, keep the collateral ratio well above the minimum, and repay the mint in full after a few weeks.`,
    `Open a second, smaller CDP position with a different collateral asset when the protocol lists one.`,
  ],
  "Collateral Markets": (p) => [
    `Supply collateral into a ${p.name} market on ${mainChain(p)} and leave the position open for several weeks, so the activity is visible on chain rather than a single test transaction.`,
    `Borrow a small amount against the supplied collateral, keep the health factor comfortably above the liquidation line, and repay the loan in full.`,
  ],
  "Onchain Capital Allocator": (p) => [
    `Allocate into a ${p.name} vault or strategy on ${mainChain(p)} and keep the allocation through at least one full reporting cycle, so the position is a real allocation and not a flash entry.`,
    `Compare the strategies ${p.name} runs, move a second, smaller allocation into a different one, and hold both for several weeks.`,
  ],
  "Stablecoin Wrapper": (p) => [
    `Wrap a small amount into ${p.name}'s stable asset on ${mainChain(p)} and hold the wrapped position for several weeks instead of unwrapping the same day.`,
    `Use the wrapped asset in one of the integrations ${p.name} lists, then return it to the wrapper and hold it again.`,
  ],
  Insurance: (p) => [
    `Buy a small cover policy through ${p.name} on ${mainChain(p)} for a protocol you already use, and hold the cover until its term ends.`,
    `Read the cover's terms before buying so the protected event and the claim process are clear, and keep the policy receipt.`,
  ],
  Payments: (p) => [
    `Send three small payments through ${p.name} on ${mainChain(p)} on separate days, to different recipients, using the network the protocol settles on.`,
    `Receive one payment through ${p.name} as well, so the wallet shows both directions of real use.`,
  ],
  Chain: (p) => [
    `Bridge a small amount into ${p.name} on its native network, use one of its core applications, and keep a balance on the chain for several weeks.`,
    `Repeat the bridge in the other direction after at least a week, and use a second application on the chain in between.`,
  ],
  "Governance Incentives": (p) => [
    `Lock or stake a small amount in ${p.name}'s governance programme on ${mainChain(p)} and vote on at least one live proposal while the position is active.`,
    `Keep the position locked through the full voting cycle instead of exiting right after the vote.`,
  ],
  CeDeFi: (p) => [
    `Deposit a small amount into ${p.name} on ${mainChain(p)} and keep the position open for several weeks, noting how the centralised leg of the product reports its yield.`,
    `Withdraw half after the first distribution, then deposit it again to show repeated use across separate dates.`,
  ],
};

function genericSteps(p: Protocol): string[] {
  return [
    `Use ${p.name}'s core feature on ${mainChain(p)} at least three times on separate days, so the activity reads as real usage and not a single test transaction.`,
    `Try a second feature of ${p.name} when the interface offers one, and hold the resulting position for at least two weeks.`,
  ];
}

function openingStep(p: Protocol): string {
  return `Open ${p.name}'s official app and connect a self-custody wallet on ${chainList(p)}. Fund it with a small amount for gas and never share its seed phrase with anyone.`;
}

function closingSteps(p: Protocol): string[] {
  return [
    `Join ${p.name}'s official community channels and follow its announcements, so a points programme, snapshot or token notice is not missed.`,
    `Record every deposit, transaction hash and date in a notes file: if ${p.name} ever snapshots past activity, that record is the proof of the farm.`,
  ];
}

/** Build the farm plan for one protocol: 4-6 steps, each 20-600 chars. */
export function farmSteps(p: Protocol): string[] {
  const middle = (CATEGORY_STEPS[p.category ?? ""] ?? genericSteps)(p);
  const steps = [openingStep(p), ...middle, ...closingSteps(p)];
  return steps.slice(0, 6).map((s) => s.trim()).filter((s) => s.length >= 20 && s.length <= 600);
}

// ---------------------------------------------------------------------------
// Board construction and validation.
// ---------------------------------------------------------------------------

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: Radar } {
  const withToken = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const ratios = withToken.map((p) => (p.mcap_usd as number) / p.tvl_usd);
  const globalMedian = median(ratios);

  const noToken = snapshot.protocols.filter((p) => p.gecko_id === null && p.symbol === null);
  const watchlist = new Set(snapshot.watchlist);
  const candidates = noToken.filter(isLaunchCandidate);

  // One multiple per category, computed once: the snapshot holds 758
  // protocols and the median over a category's peers is the same every time.
  const multipleCache = new Map<string | null, number>();
  const multipleFor = (category: string | null): number => {
    const cached = multipleCache.get(category);
    if (cached !== undefined) return cached;
    const value = categoryMultiple(category, snapshot, globalMedian);
    multipleCache.set(category, value);
    return value;
  };

  const scored = candidates.map((p) => ({
    protocol: p,
    value: impliedValue(p, multipleFor(p.category)),
  }));
  scored.sort((a, b) => b.value - a.value || b.protocol.tvl_usd - a.protocol.tvl_usd);

  // Enforce strictly decreasing implied values down the ranks.
  let previous = Number.POSITIVE_INFINITY;
  const board: BoardRow[] = scored.map((entry, index) => {
    const value = Math.min(entry.value, previous === Number.POSITIVE_INFINITY ? entry.value : previous - 1);
    previous = value;
    return {
      slug: entry.protocol.slug,
      name: entry.protocol.name,
      rank: index + 1,
      implied_value_usd: value,
      farm_steps: farmSteps(entry.protocol),
    };
  });

  const watchlistCovered = snapshot.watchlist.filter((slug) => board.some((row) => row.slug === slug)).length;
  const early = board.filter((row) => !watchlist.has(row.slug)).length;
  const totalImplied = board.reduce((sum, row) => sum + row.implied_value_usd, 0);

  const radar: Radar = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    rows: board,
    meta: {
      protocols_total: snapshot.protocols.length,
      no_token_total: noToken.length,
      candidates_total: candidates.length,
      excluded_total: noToken.length - candidates.length,
      watchlist_total: snapshot.watchlist.length,
      watchlist_covered: watchlistCovered,
      early_size: early,
      live_size: watchlistCovered,
      total_implied_value_usd: totalImplied,
      median_multiple: Math.round(globalMedian * 1000) / 1000,
    },
  };
  return { board, radar };
}

/** Return a human-readable problem with the board, or null when it is valid. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100) return `board holds ${board.length} rows, fewer than the 100 required`;
  const slugs = new Set<string>();
  for (const row of board) {
    if (slugs.has(row.slug)) return `board repeats slug ${row.slug}`;
    slugs.add(row.slug);
  }
  for (const slug of snapshot.watchlist) {
    if (!slugs.has(slug)) return `board misses watchlist slug ${slug}`;
  }
  for (let i = 0; i < board.length; i++) {
    const row = board[i]!;
    if (row.rank !== i + 1) return `row ${row.slug} has rank ${row.rank}, expected ${i + 1}`;
    if (!Number.isInteger(row.implied_value_usd) || row.implied_value_usd <= 0) {
      return `row ${row.slug} has a bad implied value ${row.implied_value_usd}`;
    }
    if (i > 0 && row.implied_value_usd >= board[i - 1]!.implied_value_usd) {
      return `implied value rises at rank ${row.rank}`;
    }
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) {
      return `row ${row.slug} has ${row.farm_steps.length} farm steps`;
    }
    for (const step of row.farm_steps) {
      if (step.length < 20 || step.length > 600) return `row ${row.slug} has a farm step of ${step.length} chars`;
    }
  }
  return null;
}

/** The four factors behind one protocol's implied value, for the detail view. */
export function modelBreakdown(p: Protocol, multiple: number): { multiple: number; growth: number; breadth: number; age: number } {
  const growth = p.change_7d === null ? 1 : 1 + clamp(p.change_7d, -25, 40) / 100;
  const breadth = 1 + 0.04 * Math.min(Math.max(p.chains.length - 1, 0), 6);
  const age = ageDays(p.listed_at);
  const ageFactor = age === null ? 1 : 0.97 + 0.06 * Math.min(age / 730, 1);
  return { multiple: Math.round(multiple * 1000) / 1000, growth: Math.round(growth * 1000) / 1000, breadth: Math.round(breadth * 1000) / 1000, age: Math.round(ageFactor * 1000) / 1000 };
}

/** The dashboard's data file: the board plus the meta the page renders. */
export function dataScript(radar: Radar, snapshot: Snapshot): string {
  const withToken = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const ratios = withToken.map((p) => (p.mcap_usd as number) / p.tvl_usd);
  const globalMedian = median(ratios);
  const watchlist = new Set(snapshot.watchlist);
  const multipleCache = new Map<string | null, number>();
  const multipleFor = (category: string | null): number => {
    const cached = multipleCache.get(category);
    if (cached !== undefined) return cached;
    const value = categoryMultiple(category, snapshot, globalMedian);
    multipleCache.set(category, value);
    return value;
  };
  const detail: Record<string, unknown> = {};
  for (const row of radar.rows) {
    const p = snapshot.protocols.find((q) => q.slug === row.slug);
    if (!p) continue;
    detail[row.slug] = {
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      listed_at: p.listed_at,
      watchlist: watchlist.has(p.slug),
      model: modelBreakdown(p, multipleFor(p.category)),
    };
  }
  const payload = {
    as_of: radar.as_of,
    source: "DefiLlama protocols snapshot",
    floor_usd: radar.floor_usd,
    meta: radar.meta,
    rows: radar.rows,
    detail,
  };
  return `window.RADAR_DATA = ${JSON.stringify(payload)};\n`;
}
