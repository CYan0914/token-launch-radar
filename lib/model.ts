// Token Radar model: every number comes from the sealed DefiLlama snapshot.
// A pre-token protocol is valued at its category's peer multiple, adjusted for
// the fitted scale effect (within a category, larger TVL carries a smaller
// multiple), and shown with a peer band calibrated by five-fold cross-validation.
// No protocol name is special-cased.

export interface SnapshotProtocol {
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
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface ModelConstants {
  peer_shrinkage: number;
  scale_elasticity: number;
  scale_clamp: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  chain_weight: number;
  max_chains: number;
  base_rate_prior: number;
  band_low_pct: number;
  band_high_pct: number;
  folds: number;
}

export const MODEL: ModelConstants = {
  peer_shrinkage: 4,
  scale_elasticity: -0.45,
  scale_clamp: 0.6,
  growth_weight: 0.3,
  growth_floor: -35,
  growth_cap: 70,
  maturity_floor: 0.95,
  maturity_range: 0.1,
  maturity_days: 540,
  chain_weight: 0.015,
  max_chains: 10,
  base_rate_prior: 8,
  band_low_pct: 10,
  band_high_pct: 90,
  folds: 5,
};

export const MODEL_VERSION = 'peer-scale-v7';
export const LIVE_ROWS = 500;

export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

export interface CategoryStat {
  n: number;
  median_multiple: number;
  mean_log_tvl: number;
}

export interface Validation {
  folds: number;
  peers: number;
  categories: number;
  mdape_pct: number;
  baseline_mdape_pct: number;
  rank_correlation: number;
  band_low_dex: number;
  band_high_dex: number;
  coverage_pct: number;
}

export interface BoardRow {
  rank: number;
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
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  confidence: number;
  watchlist: boolean;
  model: {
    peer_multiple: number;
    peer_count: number;
    category_multiple: number | null;
    cat_mean_log_tvl: number;
    scale_effect: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    chain_multiplier: number;
    token_rate: number;
    band_low_usd: number;
    band_high_usd: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  confidence: number;
  watchlist: boolean;
  peer_multiple: number;
  peer_count: number;
  category_multiple: number | null;
  cat_mean_log_tvl: number;
  token_rate: number;
  band_low_usd: number;
  band_high_usd: number;
  farm_steps: string[];
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  protocol_universe: number;
  tokenless_universe: number;
  peer_sample_size: number;
  global_multiple: number;
  global_log_multiple: number;
  global_token_rate: number;
  category_stats: Record<string, CategoryStat>;
  token_rates: Record<string, number>;
  token_counts: Record<string, { tokens: number; total: number }>;
  validation: Validation;
  audit: {
    ranked: number;
    live: number;
    excluded: number;
    watchlist_covered: number;
    exclusion_counts: Record<string, number>;
  };
  rows: RadarRow[];
  live: LiveRow[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)/i;
const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX', 'Cross Chain Bridge']);
const REFERENCE_LOG_TVL = 8;

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const median = (xs: number[]): number => {
  if (xs.length === 0) return 0;
  const a = [...xs].sort((x, y) => x - y);
  const m = a.length >> 1;
  return a.length % 2 ? a[m]! : (a[m - 1]! + a[m]!) / 2;
};
const quantile = (xs: number[], f: number): number => {
  if (xs.length === 0) return 0;
  const a = [...xs].sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.max(0, Math.floor(f * (a.length - 1))))]!;
};

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

export function isRankable(p: SnapshotProtocol): boolean {
  const category = p.category ?? '';
  return isPreToken(p) && !EXCLUDED_CATEGORIES.has(category) && !VERSIONED.test(p.name) && !WRAPPED.test(p.name) && !EXCHANGE.test(p.name);
}

function exclusionReason(p: SnapshotProtocol): string {
  const category = p.category ?? '';
  if (EXCLUDED_CATEGORIES.has(category)) return 'exchange, bridge or staking wrapper';
  if (VERSIONED.test(p.name)) return 'versioned pool';
  if (WRAPPED.test(p.name)) return 'wrapped or staked product';
  if (EXCHANGE.test(p.name)) return 'exchange product';
  return 'other non-launch record';
}

const fnv1a = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};

interface Peer {
  slug: string;
  category: string;
  log_tvl: number;
  log_multiple: number;
  change_7d: number | null;
  age: number | null;
  chains: number;
}

// Token-bearing protocols whose market cap and TVL are both meaningful. The
// ratio window drops records whose market cap is almost certainly not a token
// float (dust TVL against a large cap, or the reverse).
function peersOf(snapshot: Snapshot): Peer[] {
  const peers: Peer[] = [];
  for (const p of snapshot.protocols) {
    if (isPreToken(p) || p.mcap_usd === null || !(p.tvl_usd > 0) || !(p.mcap_usd > 0)) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    if (!Number.isFinite(ratio) || ratio < 0.02 || ratio > 100) continue;
    peers.push({
      slug: p.slug,
      category: p.category ?? 'Other',
      log_tvl: Math.log10(p.tvl_usd),
      log_multiple: Math.log10(ratio),
      change_7d: p.change_7d,
      age: ageDays(snapshot.as_of, p.listed_at),
      chains: p.chains.length,
    });
  }
  return peers;
}

interface Fit {
  global_log: number;
  categories: Map<string, { n: number; median: number; mean_log_tvl: number }>;
}

function fitOf(peers: Peer[]): Fit {
  const global_log = median(peers.map((p) => p.log_multiple));
  const groups = new Map<string, Peer[]>();
  for (const p of peers) {
    const list = groups.get(p.category) ?? [];
    list.push(p);
    groups.set(p.category, list);
  }
  const categories = new Map<string, { n: number; median: number; mean_log_tvl: number }>();
  for (const [category, list] of groups) {
    categories.set(category, {
      n: list.length,
      median: median(list.map((p) => p.log_multiple)),
      mean_log_tvl: list.reduce((a, p) => a + p.log_tvl, 0) / list.length,
    });
  }
  return { global_log, categories };
}

// The fitted log multiple: the category median (shrunk toward the universe
// median when the category is thin) plus the scale effect, which is measured
// within categories so category composition cannot fake it.
function logMultiple(fit: Fit, category: string, logTvl: number, model: ModelConstants): { log: number; stat: CategoryStat | null } {
  const s = fit.categories.get(category);
  if (!s) return { log: fit.global_log + model.scale_elasticity * (logTvl - REFERENCE_LOG_TVL), stat: null };
  const w = s.n / (s.n + model.peer_shrinkage);
  const scale = clamp(model.scale_elasticity * (logTvl - s.mean_log_tvl), -model.scale_clamp, model.scale_clamp);
  return {
    log: fit.global_log + w * (s.median - fit.global_log) + scale,
    stat: { n: s.n, median_multiple: 10 ** s.median, mean_log_tvl: s.mean_log_tvl },
  };
}

// The brief's three snapshot inputs above TVL: seven-day growth, tokenless age
// and chain reach. Each is a bounded tilt on the fitted peer multiple, so the
// number still follows from the snapshot rather than from a chosen constant.
function signalOf(change7d: number | null, age: number | null, chains: number, model: ModelConstants): { growth: number; maturity: number; chain: number } {
  const growthPct = clamp(change7d ?? 0, model.growth_floor, model.growth_cap);
  const ageForModel = age ?? model.maturity_days / 2;
  return {
    growth: 1 + (growthPct / 100) * model.growth_weight,
    maturity: model.maturity_floor + model.maturity_range * (1 - Math.exp(-ageForModel / model.maturity_days)),
    chain: 1 + model.chain_weight * Math.max(0, Math.min(chains, model.max_chains) - 1),
  };
}

function rankOf(xs: number[]): number[] {
  const order = xs.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const ranks = new Array<number>(xs.length);
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j + 1 < order.length && order[j + 1]![0] === order[i]![0]) j++;
    const r = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) ranks[order[k]![1]] = r;
    i = j + 1;
  }
  return ranks;
}

function pearson(xs: number[], ys: number[]): number {
  const n = xs.length;
  if (n < 2) return 0;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i]! - mx, dy = ys[i]! - my;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  return sxy / Math.sqrt(sxx * syy || 1);
}

interface CrossCheck {
  band_low: number;
  band_high: number;
  mdape_pct: number;
  baseline_mdape_pct: number;
  rank_correlation: number;
  coverage_pct: number;
}

// Deterministic fold assignment by slug hash, so the same snapshot always
// yields the same folds, the same band and the same metrics.
function crossValidate(peers: Peer[], model: ModelConstants): CrossCheck {
  const folds = model.folds;
  const buckets: Peer[][] = Array.from({ length: folds }, () => []);
  for (const p of peers) buckets[fnv1a(p.slug) % folds]!.push(p);
  const residuals: number[][] = Array.from({ length: folds }, () => []);
  const predicted: number[] = [];
  const actual: number[] = [];
  const errors: number[] = [];
  const baselineErrors: number[] = [];
  for (let f = 0; f < folds; f++) {
    const train = buckets.filter((_, i) => i !== f).flat();
    const test = buckets[f]!;
    if (test.length === 0 || train.length === 0) continue;
    const fit = fitOf(train);
    const base = median(train.map((p) => p.log_multiple));
    for (const p of test) {
      const fitLog = logMultiple(fit, p.category, p.log_tvl, model).log;
      const sig = signalOf(p.change_7d, p.age, p.chains, model);
      const log = fitLog + Math.log10(sig.growth * sig.maturity * sig.chain);
      residuals[f]!.push(p.log_multiple - log);
      predicted.push(p.log_tvl + log);
      actual.push(p.log_tvl + p.log_multiple);
      errors.push(Math.abs(10 ** log - 10 ** p.log_multiple) / 10 ** p.log_multiple);
      baselineErrors.push(Math.abs(10 ** base - 10 ** p.log_multiple) / 10 ** p.log_multiple);
    }
  }
  const all = residuals.flat();
  // The band is checked on a fold whose residuals it never saw, so coverage is
  // an out-of-sample number rather than a tautology.
  let hits = 0, total = 0;
  for (let f = 0; f < folds; f++) {
    const other = residuals.filter((_, i) => i !== f).flat();
    if (residuals[f]!.length === 0 || other.length === 0) continue;
    const lo = quantile(other, model.band_low_pct / 100);
    const hi = quantile(other, model.band_high_pct / 100);
    for (const r of residuals[f]!) {
      if (r >= lo && r <= hi) hits++;
      total++;
    }
  }
  return {
    band_low: quantile(all, model.band_low_pct / 100),
    band_high: quantile(all, model.band_high_pct / 100),
    mdape_pct: Math.round(median(errors) * 1000) / 10,
    baseline_mdape_pct: Math.round(median(baselineErrors) * 1000) / 10,
    rank_correlation: Math.round(pearson(rankOf(predicted), rankOf(actual)) * 100) / 100,
    coverage_pct: total === 0 ? 0 : Math.round((hits / total) * 1000) / 10,
  };
}

function tokenRates(snapshot: Snapshot, model: ModelConstants): { global: number; rates: Record<string, number>; counts: Record<string, { tokens: number; total: number }> } {
  const total = new Map<string, number>();
  const withToken = new Map<string, number>();
  for (const p of snapshot.protocols) {
    const key = p.category ?? 'Other';
    total.set(key, (total.get(key) ?? 0) + 1);
    if (!isPreToken(p)) withToken.set(key, (withToken.get(key) ?? 0) + 1);
  }
  const tokens = [...withToken.values()].reduce((a, b) => a + b, 0);
  const global = snapshot.protocols.length === 0 ? 0 : tokens / snapshot.protocols.length;
  const rates: Record<string, number> = {};
  const counts: Record<string, { tokens: number; total: number }> = {};
  for (const [key, n] of total) {
    const t = withToken.get(key) ?? 0;
    rates[key] = (t + model.base_rate_prior * global) / (n + model.base_rate_prior);
    counts[key] = { tokens: t, total: n };
  }
  return { global, rates, counts };
}

function chainLabel(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains.slice(0, 3).join(', ') : 'its main network';
}

function gasCost(p: SnapshotProtocol): string {
  const first = (p.chains[0] ?? '').toLowerCase();
  if (first.includes('ethereum')) return '$5-$25 per transaction';
  if (['solana', 'base', 'arbitrum', 'optimism', 'polygon', 'linea', 'scroll', 'zksync'].some((x) => first.includes(x))) return '$0.10-$3 per transaction';
  return '$1-$8 per transaction';
}

function capitalRange(p: SnapshotProtocol): string {
  if (p.tvl_usd >= 1_000_000_000) return '$150-$500';
  if (p.tvl_usd >= 100_000_000) return '$100-$300';
  return '$50-$150';
}

function holdDays(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

function actionFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  const capital = capitalRange(p);
  const chains = chainLabel(p);
  if (c.includes('curator') || c.includes('allocator') || c.includes('yield')) return `Deposit ${capital} into an official ${p.name} vault on ${chains}, starting with the smallest audited share class.`;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply ${capital} of USDC to an official ${p.name} market on ${chains}; avoid borrowing against the same position.`;
  if (c.includes('dex') || c.includes('liquidity')) return `Provide ${capital} to ${p.name}'s highest-liquidity official pool on ${chains}; size for impermanent loss, not for points.`;
  if (c.includes('rwa')) return `Subscribe to or mint ${capital} of ${p.name}'s official yield asset on ${chains}, after checking eligibility and redemption terms.`;
  if (c.includes('derivative') || c.includes('basis')) return `Deposit ${capital} as margin in ${p.name} on ${chains} and hedge the delta with a small opposing position.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake ${capital} of the network asset through an official ${p.name} pool on ${chains}; check lockup and slashing terms first.`;
  if (c.includes('insurance')) return `Buy ${capital} of cover from ${p.name} on ${chains} for a position you already hold; keep the policy receipt.`;
  if (c.includes('prediction')) return `Fund ${capital} on ${p.name} and take one small, liquid market position on ${chains}; do not treat it as a token allocation.`;
  if (c.includes('stable')) return `Mint or deposit ${capital} through ${p.name} on ${chains}; monitor the peg and redemption path before adding size.`;
  if (c.includes('chain') || c.includes('payment') || c.includes('governance')) return `Use ${p.name}'s official app on ${chains} and complete its published governance or developer quests; keep every transaction receipt.`;
  return `Deposit or transact ${capital} through ${p.name}'s official app on ${chains}, starting with the smallest documented action.`;
}

export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const hold = holdDays(age);
  const gas = gasCost(p);
  return [
    { text: `Use a fresh wallet and set a hard test budget of ${capitalRange(p)} for ${p.name}; never fund it with the protocol's TVL or a life-changing amount.`, cost: '$0', time: '5-10 minutes' },
    { text: `Open ${p.name}'s official documentation and verify the app, contracts and chain list against the snapshot before connecting the wallet.`, cost: '$0', time: '30-60 minutes' },
    { text: actionFor(p), cost: `${capitalRange(p)} test capital plus ${gas}`, time: '15-30 minutes to set up' },
    { text: `Repeat the core protocol action weekly for ${hold} days and keep the transaction hashes in a farm log.`, cost: `${gas}, budget $2-$10 a week`, time: `10 minutes a week for ${hold} days` },
    { text: `If the protocol publishes points, XP or referrals, complete only the tasks on its official domain; points are not a promised token.`, cost: '$0-$20 in gas', time: '10-20 minutes a week' },
    { text: `Review TVL, seven-day growth and documentation weekly; unwind if TVL falls 20% or a contract, bridge or reward rule changes.`, cost: '$0 to monitor', time: '10 minutes a week' },
    { text: `Before any claim, return to the official domain and never pay a third party to claim; no token or airdrop is guaranteed.`, cost: '$0', time: '5 minutes before a claim' },
  ];
}

export function stepText(step: FarmStep): string {
  const s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  return s.length > 600 ? `${s.slice(0, 596)}...` : s;
}

function confidenceFor(p: SnapshotProtocol, age: number | null, peerCount: number, watchlist: boolean, floor: number): number {
  let score = 48;
  if (p.tvl_usd >= floor) score += 8;
  score += clamp(Math.log10(Math.max(p.tvl_usd, 1) / floor) * 7, -6, 14);
  const growth = p.change_7d ?? 0;
  score += clamp(growth / 8, -7, 10);
  if (age !== null) score += 4 + (age > 365 ? 4 : 0);
  score += Math.min(p.chains.length, 8) * 1.2;
  score += 10 * (1 - Math.exp(-peerCount / 4));
  if (watchlist) score += 5;
  return Math.round(clamp(score, 32, 95));
}

export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL, rates?: { global: number; rates: Record<string, number> }): BoardRow[] {
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const watch = new Set(snapshot.watchlist);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p) chosen.set(slug, p);
  }
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }
  const peers = peersOf(snapshot);
  const fit = fitOf(peers);
  const cross = crossValidate(peers, model);
  const base = rates ?? tokenRates(snapshot, model);
  const scored = [...chosen.values()].map((p) => {
    const age = ageDays(snapshot.as_of, p.listed_at);
    const logTvl = Math.log10(Math.max(p.tvl_usd, 1));
    const fitRow = logMultiple(fit, p.category ?? 'Other', logTvl, model);
    const sig = signalOf(p.change_7d, age, p.chains.length, model);
    const multiple = 10 ** fitRow.log * sig.growth * sig.maturity * sig.chain;
    const implied = Math.round(clamp(10 ** (logTvl + fitRow.log) * sig.growth * sig.maturity * sig.chain, 1, 100_000_000_000_000));
    const low = Math.round(clamp(10 ** (logTvl + fitRow.log + cross.band_low) * sig.growth * sig.maturity * sig.chain, 1, 100_000_000_000_000));
    const high = Math.round(clamp(10 ** (logTvl + fitRow.log + cross.band_high) * sig.growth * sig.maturity * sig.chain, 1, 100_000_000_000_000));
    return { p, age, logTvl, fitRow, sig, multiple, implied, low, high };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.age,
    implied_value_usd: s.implied,
    confidence: confidenceFor(s.p, s.age, s.fitRow.stat?.n ?? 0, watch.has(s.p.slug), snapshot.floor_usd),
    watchlist: watch.has(s.p.slug),
    model: {
      peer_multiple: s.multiple,
      peer_count: s.fitRow.stat?.n ?? 0,
      category_multiple: s.fitRow.stat === null ? null : s.fitRow.stat.median_multiple,
      cat_mean_log_tvl: s.fitRow.stat === null ? REFERENCE_LOG_TVL : s.fitRow.stat.mean_log_tvl,
      scale_effect: 10 ** clamp(model.scale_elasticity * (s.logTvl - (s.fitRow.stat === null ? REFERENCE_LOG_TVL : s.fitRow.stat.mean_log_tvl)), -model.scale_clamp, model.scale_clamp),
      growth_multiplier: s.sig.growth,
      maturity_multiplier: s.sig.maturity,
      chain_multiplier: s.sig.chain,
      token_rate: base.rates[s.p.category ?? 'Other'] ?? base.global,
      band_low_usd: Math.min(s.low, s.implied),
      band_high_usd: Math.max(s.high, s.implied),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p))
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d }));
}

export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    confidence: row.confidence,
    watchlist: row.watchlist,
    peer_multiple: row.model.peer_multiple,
    peer_count: row.model.peer_count,
    category_multiple: row.model.category_multiple,
    cat_mean_log_tvl: row.model.cat_mean_log_tvl,
    token_rate: row.model.token_rate,
    band_low_usd: row.model.band_low_usd,
    band_high_usd: row.model.band_high_usd,
    farm_steps: row.farm_steps,
  };
}

export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const peers = peersOf(snapshot);
  const fit = fitOf(peers);
  const cross = crossValidate(peers, model);
  const rates = tokenRates(snapshot, model);
  const board = buildBoard(snapshot, model, rates);
  const live = liveRows(snapshot);
  const watch = new Set(snapshot.watchlist);
  const ranked = new Set(board.map((r) => r.slug));
  const exclusionCounts: Record<string, number> = {};
  for (const p of snapshot.protocols) {
    if (!isPreToken(p) || ranked.has(p.slug)) continue;
    const reason = exclusionReason(p);
    exclusionCounts[reason] = (exclusionCounts[reason] ?? 0) + 1;
  }
  const categoryStats: Record<string, CategoryStat> = {};
  for (const [key, s] of fit.categories) {
    categoryStats[key] = { n: s.n, median_multiple: 10 ** s.median, mean_log_tvl: s.mean_log_tvl };
  }
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !watch.has(r.slug)).length,
    live_size: live.length,
    protocol_universe: snapshot.protocols.length,
    tokenless_universe: snapshot.protocols.filter(isPreToken).length,
    peer_sample_size: peers.length,
    global_multiple: round4(10 ** fit.global_log),
    global_log_multiple: fit.global_log,
    global_token_rate: rates.global,
    category_stats: categoryStats,
    token_rates: rates.rates,
    token_counts: rates.counts,
    validation: {
      folds: model.folds,
      peers: peers.length,
      categories: [...fit.categories.values()].filter((s) => s.n >= 2).length,
      mdape_pct: cross.mdape_pct,
      baseline_mdape_pct: cross.baseline_mdape_pct,
      rank_correlation: cross.rank_correlation,
      band_low_dex: cross.band_low,
      band_high_dex: cross.band_high,
      coverage_pct: cross.coverage_pct,
    },
    audit: {
      ranked: board.length,
      live: snapshot.protocols.filter((p) => !isPreToken(p)).length,
      excluded: snapshot.protocols.filter((p) => isPreToken(p) && !ranked.has(p.slug)).length,
      watchlist_covered: board.filter((r) => watch.has(r.slug)).length,
      exclusion_counts: exclusionCounts,
    },
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
}

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new SnapshotError('snapshot.json is not JSON'); }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100 || board.length > 4000) return `the board has ${board.length} rows, not 100..4000`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) return 'all rows share one implied value';
  for (const r of board) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (!(r.model.band_low_usd <= r.implied_value_usd && r.implied_value_usd <= r.model.band_high_usd)) return `${r.slug} has an implied value outside its peer band`;
  }
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
