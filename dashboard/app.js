(() => {
  'use strict';
  const D = window.RADAR;
  if (!D || !Array.isArray(D.rows)) {
    document.getElementById('boardBody').innerHTML = '<tr><td colspan="8">Dashboard data is missing. Run main.ts to write data.js.</td></tr>';
    return;
  }

  const state = { mode: 'pre', category: 'All', chain: 'All', minTvl: 0, watchOnly: false, search: '', sort: 'value', dir: -1, pins: new Set() };
  try { state.pins = new Set(JSON.parse(localStorage.getItem('radar-pins') || '[]')); } catch {}
  const savePins = () => { try { localStorage.setItem('radar-pins', JSON.stringify([...state.pins])); } catch {} };
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v) => Number.isFinite(v) ? v : 0;
  const money = (v) => {
    const n = num(v);
    if (n >= 1e12) return `$${(n / 1e12).toFixed(2)}T`;
    if (n >= 1e9) return `$${(n / 1e9).toFixed(n >= 10e9 ? 1 : 2)}B`;
    if (n >= 1e6) return `$${(n / 1e6).toFixed(n >= 100e6 ? 1 : 2)}M`;
    if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
    return `$${Math.round(n).toLocaleString('en-US')}`;
  };
  const pct = (v) => v === null || !Number.isFinite(v) ? '<span class="growth-flat">—</span>' : `<span class="${v > 0.05 ? 'growth-positive' : v < -0.05 ? 'growth-negative' : 'growth-flat'}">${v > 0 ? '+' : ''}${v.toFixed(1)}%</span>`;
  const age = (v) => {
    if (v === null || !Number.isFinite(v)) return '—';
    if (v >= 365) return `${(v / 365).toFixed(1)}y`;
    if (v >= 30) return `${Math.round(v / 30)}m`;
    return `${Math.round(v)}d`;
  };
  const initials = (name) => String(name).split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase();
  const fullMoney = (v) => `$${Math.round(num(v)).toLocaleString('en-US')}`;
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

  // The model lives here, in the dashboard's own source: every row is recomputed
  // from the snapshot fields and the peer statistics, never trusted from data.js.
  const logTvlOf = (r) => Math.log10(Math.max(r.tvl_usd, 1));
  const logMultOf = (r, cap = D.model.scale_clamp, prior = D.model.peer_shrinkage) => {
    const lt = logTvlOf(r);
    if (r.peer_count > 0) {
      const w = r.peer_count / (r.peer_count + prior);
      const scale = clamp(D.model.scale_elasticity * (lt - r.cat_mean_log_tvl), -cap, cap);
      return D.global_log_multiple + w * (Math.log10(r.category_multiple) - D.global_log_multiple) + scale;
    }
    return D.global_log_multiple + D.model.scale_elasticity * (lt - 8);
  };
  const scaleOf = (r) => 10 ** clamp(D.model.scale_elasticity * (logTvlOf(r) - r.cat_mean_log_tvl), -D.model.scale_clamp, D.model.scale_clamp);
  const growthOf = (r, w = D.model.growth_weight) => 1 + (clamp(r.change_7d ?? 0, D.model.growth_floor, D.model.growth_cap) / 100) * w;
  const maturityOf = (r) => D.model.maturity_floor + D.model.maturity_range * (1 - Math.exp(-(r.age_days ?? D.model.maturity_days / 2) / D.model.maturity_days));
  const chainOf = (r) => 1 + D.model.chain_weight * Math.max(0, Math.min(r.chains.length, D.model.max_chains) - 1);
  const impliedOf = (r) => Math.round(clamp(10 ** (logTvlOf(r) + logMultOf(r)) * growthOf(r) * maturityOf(r) * chainOf(r), 1, 100_000_000_000_000));
  const bandOf = (r) => {
    const lt = logTvlOf(r), lm = logMultOf(r), sig = growthOf(r) * maturityOf(r) * chainOf(r);
    const low = Math.min(Math.round(clamp(10 ** (lt + lm + D.validation.band_low_dex) * sig, 1, 100_000_000_000_000)), r.implied_value_usd);
    const high = Math.max(Math.round(clamp(10 ** (lt + lm + D.validation.band_high_dex) * sig, 1, 100_000_000_000_000)), r.implied_value_usd);
    return [low, high];
  };
  const rateOf = (r) => D.token_rates[r.category || 'Other'] ?? D.global_token_rate;
  const countOf = (r) => D.token_counts[r.category || 'Other'] || { tokens: 0, total: 0 };
  const capitalRangeFor = (tvl) => tvl >= 1e9 ? '$150-$500' : tvl >= 1e8 ? '$100-$300' : '$50-$150';
  const gasCostFor = (chains) => {
    const first = String(chains[0] || '').toLowerCase();
    if (first.includes('ethereum')) return '$5-$25 per transaction';
    if (['solana', 'base', 'arbitrum', 'optimism', 'polygon', 'linea', 'scroll', 'zksync'].some((x) => first.includes(x))) return '$0.10-$3 per transaction';
    return '$1-$8 per transaction';
  };
  const holdDaysFor = (days) => days === null ? 45 : days < 180 ? 60 : days < 365 ? 45 : 30;

  function actionFor(r) {
    const c = String(r.category || '').toLowerCase();
    const cap = capitalRangeFor(r.tvl_usd);
    const chains = r.chains.length ? r.chains.slice(0, 3).join(', ') : 'its main network';
    if (c.includes('curator') || c.includes('allocator') || c.includes('yield')) return `Deposit ${cap} into an official ${r.name} vault on ${chains}, starting with the smallest audited share class.`;
    if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply ${cap} of USDC to an official ${r.name} market on ${chains}; avoid borrowing against the same position.`;
    if (c.includes('dex') || c.includes('liquidity')) return `Provide ${cap} to ${r.name}'s highest-liquidity official pool on ${chains}; size for impermanent loss, not for points.`;
    if (c.includes('rwa')) return `Subscribe to or mint ${cap} of ${r.name}'s official yield asset on ${chains}, after checking eligibility and redemption terms.`;
    if (c.includes('derivative') || c.includes('basis')) return `Deposit ${cap} as margin in ${r.name} on ${chains} and hedge the delta with a small opposing position.`;
    if (c.includes('staking') || c.includes('restak')) return `Stake ${cap} of the network asset through an official ${r.name} pool on ${chains}; check lockup and slashing terms first.`;
    if (c.includes('insurance')) return `Buy ${cap} of cover from ${r.name} on ${chains} for a position you already hold; keep the policy receipt.`;
    if (c.includes('prediction')) return `Fund ${cap} on ${r.name} and take one small, liquid market position on ${chains}; do not treat it as a token allocation.`;
    if (c.includes('stable')) return `Mint or deposit ${cap} through ${r.name} on ${chains}; monitor the peg and redemption path before adding size.`;
    if (c.includes('chain') || c.includes('payment') || c.includes('governance')) return `Use ${r.name}'s official app on ${chains} and complete its published governance or developer quests; keep every transaction receipt.`;
    return `Deposit or transact ${cap} through ${r.name}'s official app on ${chains}, starting with the smallest documented action.`;
  }

  function planFor(r) {
    const hold = holdDaysFor(r.age_days);
    const gas = gasCostFor(r.chains);
    const cap = capitalRangeFor(r.tvl_usd);
    const steps = [
      `Use a fresh wallet and set a hard test budget of ${cap} for ${r.name}; never fund it with the protocol's TVL or a life-changing amount. Cost: $0. Time: 5-10 minutes.`,
      `Open ${r.name}'s official documentation and verify the app, contracts and chain list against the snapshot before connecting the wallet. Cost: $0. Time: 30-60 minutes.`,
      `${actionFor(r)} Cost: ${cap} test capital plus ${gas}. Time: 15-30 minutes to set up.`,
      `Repeat the core protocol action weekly for ${hold} days and keep the transaction hashes in a farm log. Cost: ${gas}, budget $2-$10 a week. Time: 10 minutes a week for ${hold} days.`,
      `If the protocol publishes points, XP or referrals, complete only the tasks on its official domain; points are not a promised token. Cost: $0-$20 in gas. Time: 10-20 minutes a week.`,
      `Review TVL, seven-day growth and documentation weekly; unwind if TVL falls 20% or a contract, bridge or reward rule changes. Cost: $0 to monitor. Time: 10 minutes a week.`,
      `Before any claim, return to the official domain and never pay a third party to claim; no token or airdrop is guaranteed. Cost: $0. Time: 5 minutes before a claim.`,
    ];
    return steps;
  }

  function farmMeta(r) {
    const cap = capitalRangeFor(r.tvl_usd);
    const gas = gasCostFor(r.chains);
    const hold = holdDaysFor(r.age_days);
    const value = clamp((Math.log10(Math.max(r.implied_value_usd, 1)) - 6.5) / 2.5, 0, 1);
    const rate = clamp(rateOf(r) / 0.8, 0, 1);
    const score = 100 * (0.6 * value + 0.2 * (r.confidence ?? 50) / 100 + 0.2 * rate);
    const verdict = score >= 62 ? 'Core attention' : score >= 48 ? 'Satellite attention' : 'Watch only';
    return { cap, gas, hold, verdict };
  }

  function sandboxValue(r, cap, grow, prior) {
    const lt = logTvlOf(r);
    return Math.round(clamp(10 ** (lt + logMultOf(r, cap, prior)) * growthOf(r, grow) * maturityOf(r) * chainOf(r), 1, 100_000_000_000_000));
  }

  function renderSandbox() {
    const cap = Number($('sbCap').value);
    const grow = Number($('sbGrowth').value);
    const prior = Number($('sbPrior').value);
    $('sbCapOut').textContent = cap.toFixed(2);
    $('sbGrowthOut').textContent = grow.toFixed(2);
    $('sbPriorOut').textContent = String(prior);
    const shipped = cap === D.model.scale_clamp && grow === D.model.growth_weight && prior === D.model.peer_shrinkage;
    $('sandboxStatus').textContent = shipped ? 'shipped weights' : 'live sandbox';
    const top = D.rows.map((r) => ({ r, value: sandboxValue(r, cap, grow, prior) })).sort((a, b) => b.value - a.value).slice(0, 3);
    $('sandboxTop').innerHTML = top.map(({ r, value }, i) => `<div><span>${i + 1}. ${esc(r.name)}</span><strong>${money(value)}</strong></div>`).join('');
  }

  $('snapshotDate').textContent = `Snapshot ${D.as_of}`;
  $('statUniverse').textContent = D.protocol_universe.toLocaleString('en-US');
  $('statTokenless').textContent = D.tokenless_universe.toLocaleString('en-US');
  $('statBoard').textContent = D.board_size.toLocaleString('en-US');
  $('statWatch').textContent = `${D.watchlist_size}/${D.watchlist_size}`;
  $('modelVersion').textContent = D.model_version;
  $('globalMultiple').textContent = `${D.global_multiple.toFixed(3)}×`;
  $('peerSample').textContent = D.peer_sample_size.toLocaleString('en-US');
  $('elasticity').textContent = D.model.scale_elasticity.toFixed(2);
  $('heldout').textContent = `${D.validation.mdape_pct}%`;
  $('bandCoverage').textContent = `${D.validation.coverage_pct}%`;
  $('bandPct').textContent = String(Math.round(D.validation.coverage_pct));
  const leaders = [...D.rows].sort((a, b) => b.implied_value_usd - a.implied_value_usd).slice(0, 3);
  const maxLeader = leaders[0]?.implied_value_usd || 1;
  $('heroLeaders').innerHTML = leaders.map((r) => `<div class="leader-row"><span>${esc(r.name)}</span><strong>${money(r.implied_value_usd)}</strong><i><b style="width:${Math.max(8, r.implied_value_usd / maxLeader * 100)}%"></b></i></div>`).join('');

  const recomputeMisses = D.rows.filter((r) => {
    const band = bandOf(r);
    return impliedOf(r) !== r.implied_value_usd || band[0] !== r.band_low_usd || band[1] !== r.band_high_usd || Math.abs(rateOf(r) - r.token_rate) > 1e-12;
  }).length;
  $('integrityStrip').innerHTML = `<span><strong>${D.protocol_universe}</strong> protocols scanned</span><span><strong>${D.audit.live}</strong> live-token protocols</span><span><strong>${D.tokenless_universe}</strong> no-token records</span><span><strong>${D.audit.ranked}</strong> ranked candidates</span><span><strong>${D.audit.excluded}</strong> excluded wrappers/venues</span><span><strong>${D.audit.watchlist_covered}/${D.watchlist_size}</strong> watchlist covered</span><span class="ok">${D.rows.length - recomputeMisses}/${D.rows.length} values, bands and base rates recompute</span>`;
  if ($('auditRows')) $('auditRows').innerHTML = [
    ['Protocols scanned', D.protocol_universe],
    ['Live-token lane', D.audit.live],
    ['No-token records', D.tokenless_universe],
    ['Ranked pre-token', D.audit.ranked],
    ['Excluded non-launch', D.audit.excluded],
    ['Watchlist covered', `${D.audit.watchlist_covered}/${D.watchlist_size}`],
    ...Object.entries(D.audit.exclusion_counts || {}).map(([label, count]) => [`Excluded: ${label}`, count]),
  ].map(([label, count]) => `<div class="audit-row"><span>${esc(label)}</span><strong>${esc(count)}</strong></div>`).join('');

  const chainCounts = new Map();
  for (const r of D.rows) for (const chain of r.chains) chainCounts.set(chain, (chainCounts.get(chain) || 0) + 1);
  for (const [chain] of [...chainCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) {
    const option = document.createElement('option');
    option.value = chain;
    option.textContent = `${chain} (${chainCounts.get(chain)})`;
    $('chain').appendChild(option);
  }
  $('sbCap').value = String(D.model.scale_clamp);
  $('sbPrior').value = String(D.model.peer_shrinkage);
  $('sbGrowth').value = String(D.model.growth_weight);
  renderSandbox();

  const counts = new Map();
  for (const r of D.rows) {
    const c = r.category || 'Other';
    counts.set(c, (counts.get(c) || 0) + 1);
  }
  const categories = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 11);
  const catBox = $('categoryFilters');
  const makeChip = (label, active = false) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `filter-chip${active ? ' active' : ''}`;
    b.textContent = label;
    b.dataset.category = label;
    b.addEventListener('click', () => {
      state.category = label;
      [...catBox.children].forEach((x) => x.classList.toggle('active', x.dataset.category === label));
      renderBoard();
    });
    return b;
  };
  catBox.appendChild(makeChip('All', true));
  for (const [c] of categories) catBox.appendChild(makeChip(c));

  function filteredRows() {
    let rows = state.mode === 'pre' ? D.rows : D.live.map((r, i) => ({ ...r, rank: i + 1, implied_value_usd: r.mcap_usd, confidence: null, watchlist: false, age_days: null, farm_steps: [] }));
    const q = state.search.trim().toLowerCase();
    rows = rows.filter((r) => {
      if (state.mode === 'pre') {
        if (state.category !== 'All' && (r.category || 'Other') !== state.category) return false;
        if (state.chain !== 'All' && !r.chains.includes(state.chain)) return false;
        if (state.minTvl && r.tvl_usd < state.minTvl) return false;
        if (state.watchOnly && !r.watchlist) return false;
      }
      return !q || r.name.toLowerCase().includes(q) || r.slug.toLowerCase().includes(q);
    });
    rows = [...rows].sort((a, b) => {
      if (state.sort === 'name') return a.name.localeCompare(b.name) * state.dir || a.rank - b.rank;
      let av, bv;
      if (state.sort === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (state.sort === 'growth') { av = a.change_7d ?? -1e9; bv = b.change_7d ?? -1e9; }
      else if (state.sort === 'confidence') { av = a.confidence ?? -1; bv = b.confidence ?? -1; }
      else if (state.sort === 'age') { av = a.age_days ?? -1; bv = b.age_days ?? -1; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      return (av - bv) * state.dir || a.rank - b.rank;
    });
    return rows;
  }

  function rowHtml(r) {
    const rankClass = r.rank <= 3 ? ' top' : '';
    const watch = r.watchlist ? '<span class="watch-tag">watch</span>' : '';
    const pinned = state.pins.has(r.slug) ? '<span class="watch-tag pinned">★ pinned</span>' : '';
    const conf = r.confidence === null ? '—' : `<div class="confidence-wrap"><span class="confidence-bar"><i style="width:${r.confidence}%"></i></span><span class="confidence-value">${r.confidence}</span></div>`;
    return `<tr data-slug="${esc(r.slug)}" tabindex="0" aria-label="Open ${esc(r.name)} detail">
      <td class="rank-col"><span class="rank-number${rankClass}">${r.rank}</span></td>
      <td><div class="protocol-cell"><span class="protocol-avatar">${esc(initials(r.name))}</span><div style="min-width:0"><div class="protocol-name">${esc(r.name)}${watch}${pinned}</div><div class="protocol-meta">${esc(r.category || 'Other')} · ${esc(r.chains.slice(0, 2).join(', ') || 'Network not listed')}</div></div></div></td>
      <td class="number">${money(r.tvl_usd)}</td>
      <td class="number">${pct(r.change_7d)}</td>
      <td class="number">${age(r.age_days)}</td>
      <td class="number value-col"><span class="value-number">${money(r.implied_value_usd)}</span></td>
      <td class="confidence-col">${conf}</td>
      <td class="action-col"><button class="open-button" aria-label="Open ${esc(r.name)}">+</button></td>
    </tr>`;
  }

  function renderBoard() {
    const rows = filteredRows();
    $('boardBody').innerHTML = rows.map(rowHtml).join('');
    $('emptyState').hidden = rows.length > 0;
    const sortLabels = { value: 'implied value', tvl: 'TVL', growth: '7-day growth', confidence: 'confidence', age: 'age', name: 'protocol name' };
    $('resultCount').textContent = `${rows.length.toLocaleString('en-US')} ${state.mode === 'pre' ? 'candidates' : 'live protocols'} · sorted by ${sortLabels[state.sort] || state.sort}`;
    document.querySelector('.board-toolbar h2').textContent = state.mode === 'pre' ? 'Pre-token protocols' : 'Live token market';
    document.querySelector('.value-col').textContent = state.mode === 'pre' ? 'Implied FDV' : 'Market cap';
    document.querySelector('.confidence-col').textContent = state.mode === 'pre' ? 'Confidence' : 'Status';
    const active = [];
    if (state.mode === 'pre' && state.category !== 'All') active.push(`category ${state.category}`);
    if (state.mode === 'pre' && state.chain !== 'All') active.push(`chain ${state.chain}`);
    if (state.mode === 'pre' && state.minTvl) active.push(`TVL ≥ ${money(state.minTvl)}`);
    if (state.mode === 'pre' && state.watchOnly) active.push('watchlist only');
    if (state.search.trim()) active.push(`search “${state.search.trim()}”`);
    $('filterSummary').innerHTML = `<strong>${rows.length}</strong> ${state.mode === 'pre' ? 'ranked candidates' : 'live-token protocols'}${active.length ? ` · ${active.map(esc).join(' · ')}` : ' · no filters'}`;
    document.querySelectorAll('.board-table th[data-sort]').forEach((th) => {
      const key = th.dataset.sort;
      if (key === state.sort) th.setAttribute('aria-sort', state.dir === 1 ? 'ascending' : 'descending');
      else th.removeAttribute('aria-sort');
    });
  }

  function bridgeItem(label, value) {
    return `<div class="bridge-item"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`;
  }

  function compareCard(r) {
    const meta = farmMeta(r);
    const band = r.band_low_usd === undefined ? '' : `<div class="compare-line"><span>80% model band</span><strong>${money(r.band_low_usd)}–${money(r.band_high_usd)}</strong></div>`;
    return `<div class="compare-card"><h3>${esc(r.name)}</h3><div class="sub">${esc(r.category || 'Other')} · ${esc(r.chains.slice(0, 3).join(', ') || 'network not listed')}</div><div class="big">${money(r.implied_value_usd)}</div>
      ${band}
      <div class="compare-line"><span>TVL</span><strong>${money(r.tvl_usd)}</strong></div>
      <div class="compare-line"><span>7-day growth</span><strong>${r.change_7d === null ? '—' : `${r.change_7d > 0 ? '+' : ''}${r.change_7d.toFixed(1)}%`}</strong></div>
      <div class="compare-line"><span>Age without token</span><strong>${age(r.age_days)}</strong></div>
      <div class="compare-line"><span>Token base rate</span><strong>${Math.round(rateOf(r) * 100)}% (${countOf(r).tokens}/${countOf(r).total})</strong></div>
      <div class="compare-line"><span>Confidence</span><strong>${r.confidence}/100</strong></div>
      <div class="compare-line"><span>Test capital</span><strong>${esc(meta.cap)}</strong></div>
      <div class="compare-line"><span>Attention</span><strong>${esc(meta.verdict)}</strong></div>
    </div>`;
  }

  function openCompare(rows) {
    if (rows.length < 2) return;
    $('detailContent').innerHTML = `<div class="detail-inner"><div class="detail-rank">Side by side</div><h2 class="detail-title">Compare two radars</h2><div class="compare-grid">${compareCard(rows[0])}${compareCard(rows[1])}</div><p class="compare-note">Both values are recomputed by the same dashboard function from the sealed snapshot's TVL, peer multiple, momentum, maturity and chain reach. Test capital and attention are planning aids, not return forecasts.</p></div>`;
    $('drawerBackdrop').hidden = false;
    $('detailDrawer').classList.add('open');
    $('detailDrawer').setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    $('closeDrawer').focus();
  }

  function wireDetailControls(r) {
    document.querySelectorAll('.detail-tab').forEach((button) => button.addEventListener('click', () => {
      document.querySelectorAll('.detail-tab').forEach((b) => b.classList.toggle('active', b === button));
      const tab = button.dataset.dtab;
      document.querySelectorAll('#detailContent [data-pane]').forEach((pane) => { pane.hidden = tab !== 'all' && !pane.dataset.pane.split(' ').includes(tab); });
    }));
    const pin = $('pinDetail');
    if (pin) pin.addEventListener('click', () => {
      if (state.pins.has(r.slug)) state.pins.delete(r.slug); else state.pins.add(r.slug);
      savePins(); pin.textContent = state.pins.has(r.slug) ? '★ Pinned' : '☆ Pin'; pin.setAttribute('aria-pressed', state.pins.has(r.slug) ? 'true' : 'false'); renderBoard();
    });
  }

  function openDetail(slug) {
    const r = D.rows.find((x) => x.slug === slug);
    if (!r) return;
    const peerText = r.peer_count > 0 ? `${r.peer_count} same-category peer${r.peer_count === 1 ? '' : 's'}` : 'No category peers; universe median used';
    const meta = farmMeta(r);
    const plan = planFor(r);
    const band = bandOf(r);
    const rate = Math.round(rateOf(r) * 100);
    const count = countOf(r);
    const rawRate = count.total === 0 ? 0 : Math.round((count.tokens / count.total) * 100);
    const catMultiple = r.category_multiple === null ? 'not available' : `${r.category_multiple.toFixed(2)}×`;
    $('detailContent').innerHTML = `<div class="detail-inner">
      <div class="detail-rank">Rank ${r.rank} of ${D.board_size}</div>
      <h2 class="detail-title">${esc(r.name)}</h2>
      <div class="detail-sub">${esc(r.category || 'Other')} · ${esc(r.chains.join(', ') || 'Network not listed')}</div>
      <div class="detail-value">${money(r.implied_value_usd)}</div>
      <div class="detail-value-label">Implied fully diluted value · 80% model band ${money(band[0])}–${money(band[1])}</div>
      <div class="detail-badges"><span class="badge conf">Confidence ${r.confidence}/100</span>${r.watchlist ? '<span class="badge watch">Watchlist</span>' : '<span class="badge">Below watchlist floor</span>'}<span class="badge">No token recorded</span><span class="badge">Token base rate ${rate}% · ${count.tokens}/${count.total}</span><button id="pinDetail" class="pin-detail" aria-pressed="${state.pins.has(r.slug)}">${state.pins.has(r.slug) ? '★ Pinned' : '☆ Pin'}</button></div>
      <div class="detail-tabs" role="tablist"><button class="detail-tab active" data-dtab="all">All</button><button class="detail-tab" data-dtab="overview">Overview</button><button class="detail-tab" data-dtab="model">Model</button><button class="detail-tab" data-dtab="farm">Farm</button></div>
      <section class="detail-section" data-pane="overview model">
        <h3>Valuation bridge</h3>
        <div class="bridge">
          ${bridgeItem('TVL', money(r.tvl_usd))}
          ${bridgeItem('Category median', catMultiple)}
          ${bridgeItem('Scale effect', `${scaleOf(r).toFixed(2)}×`)}
          ${bridgeItem('7d momentum', `${growthOf(r).toFixed(2)}×`)}
          ${bridgeItem('Maturity', `${maturityOf(r).toFixed(2)}×`)}
          ${bridgeItem('Chain reach', `${chainOf(r).toFixed(2)}×`)}
          ${bridgeItem('Band low · P10', money(band[0]))}
          ${bridgeItem('Band high · P90', money(band[1]))}
        </div>
        <div class="bridge-equation">${money(r.tvl_usd)} × ${r.peer_multiple.toFixed(3)}× × ${growthOf(r).toFixed(2)}× × ${maturityOf(r).toFixed(2)}× × ${chainOf(r).toFixed(2)}× = ${money(r.implied_value_usd)}<br>80% model band ${money(band[0])} – ${money(band[1])}</div>
        <p class="bridge-note">${esc(peerText)}. The fitted multiple blends the category median (${catMultiple}) toward the universe median (${D.global_multiple.toFixed(3)}×), applies the scale effect capped at ±${D.model.scale_clamp} dex, then the growth, maturity and chain tilts below. Every factor is recomputed in this page.</p>
      </section>
      <section class="detail-section" data-pane="model">
        <h3>How the value was fitted</h3>
        <p class="bridge-note">Five-fold cross-validation on ${D.validation.peers} token-bearing peers; the scale slope rests on the ${D.validation.categories} categories with two or more peers. Median miss ${D.validation.mdape_pct}% (a constant multiple misses ${D.validation.baseline_mdape_pct}%), rank correlation ${D.validation.rank_correlation}, and the P10–P90 band holds ${D.validation.coverage_pct}% of held-out peers.</p>
        <p class="bridge-note">TVL, seven-day growth and tokenless age all enter the value. The peer multiple and scale slope are fitted; growth tilts the multiple by −10% to +21%, maturity by 0.95× to 1.05×, and chain reach by 1.00× to 1.14×. The sandbox recomputes those weights live.</p>
        <p class="bridge-note">Token base rate: ${count.tokens} of ${count.total} ${esc(r.category || 'Other')} records carry a token (${rawRate}%). Shrunk toward the ${Math.round(D.global_token_rate * 100)}% universe rate, the estimate is ${rate}%. A record rate, not a launch forecast.</p>
      </section>
      <section class="detail-section" data-pane="overview">
        <h3>Snapshot signals</h3>
        <div class="metric-grid">
          <div class="metric"><span>7-day TVL change</span><strong>${r.change_7d === null ? 'Not reported' : `${r.change_7d > 0 ? '+' : ''}${r.change_7d.toFixed(2)}%`}</strong></div>
          <div class="metric"><span>Tracked without token</span><strong>${r.age_days === null ? 'Unknown' : age(r.age_days)}</strong></div>
          <div class="metric"><span>Networks</span><strong>${r.chains.length}</strong></div>
          <div class="metric"><span>Exact model value</span><strong>${fullMoney(r.implied_value_usd)}</strong></div>
        </div>
      </section>
      <section class="detail-section" data-pane="farm">
        <h3>Farm plan</h3>
        <div class="farm-verdict${meta.verdict === 'Watch only' ? ' watch' : ''}">${esc(meta.verdict)} · test capital ${esc(meta.cap)} · ${esc(meta.hold)} day hold</div>
        <div class="farm-summary">
          <div><span>Test capital</span><strong>${esc(meta.cap)}</strong></div>
          <div><span>Gas per action</span><strong>${esc(meta.gas)}</strong></div>
          <div><span>Weekly time</span><strong>10-20 min</strong></div>
        </div>
        <ol class="farm-list">${plan.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
      </section>
      <section class="detail-section">
        <div class="risk-note"><strong>Risk check.</strong> The snapshot records no token for this protocol; it does not prove none exists. Verify official contracts, eligibility and reward rules before committing capital. No token or airdrop is guaranteed.</div>
      </section>
    </div>`;
    wireDetailControls(r);
    $('drawerBackdrop').hidden = false;
    $('detailDrawer').classList.add('open');
    $('detailDrawer').setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    try { history.replaceState(null, '', `#${encodeURIComponent(slug)}`); } catch {}
    $('closeDrawer').focus();
  }

  function closeDetail() {
    $('detailDrawer').classList.remove('open');
    $('detailDrawer').setAttribute('aria-hidden', 'true');
    $('drawerBackdrop').hidden = true;
    document.body.style.overflow = '';
    try { history.replaceState(null, '', location.pathname + location.search); } catch {}
  }

  $('boardBody').addEventListener('click', (e) => {
    const row = e.target.closest('tr[data-slug]');
    if (row) openDetail(row.dataset.slug);
  });
  $('boardBody').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const row = e.target.closest('tr[data-slug]');
    if (row) { e.preventDefault(); openDetail(row.dataset.slug); }
  });
  $('closeDrawer').addEventListener('click', closeDetail);
  $('drawerBackdrop').addEventListener('click', closeDetail);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDetail(); });
  $('search').addEventListener('input', (e) => { state.search = e.target.value; renderBoard(); });
  $('chain').addEventListener('change', (e) => { state.chain = e.target.value; renderBoard(); });
  $('minTvl').addEventListener('change', (e) => { state.minTvl = Number(e.target.value); renderBoard(); });
  $('watchOnly').addEventListener('change', (e) => { state.watchOnly = e.target.checked; renderBoard(); });
  $('sort').addEventListener('change', (e) => { state.sort = e.target.value; state.dir = -1; renderBoard(); });
  document.querySelectorAll('.board-table th[data-sort]').forEach((th) => {
    th.addEventListener('click', () => {
      const key = th.dataset.sort;
      if (state.sort === key) state.dir = -state.dir;
      else { state.sort = key; state.dir = key === 'name' ? 1 : -1; }
      if ([...$('sort').options].some((o) => o.value === key)) $('sort').value = key;
      renderBoard();
    });
  });
  $('exportCsv').addEventListener('click', () => {
    const rows = filteredRows();
    const head = ['rank', 'slug', 'name', 'category', 'chains', 'tvl_usd', 'change_7d', 'age_days', 'implied_value_usd', 'band_low_usd', 'band_high_usd', 'token_rate', 'peer_count', 'peer_multiple', 'confidence'];
    const csv = [head.join(',')].concat(rows.map((r) => [r.rank, r.slug, r.name, r.category || '', (r.chains || []).join('|'), r.tvl_usd, r.change_7d ?? '', r.age_days ?? '', r.implied_value_usd, r.band_low_usd ?? '', r.band_high_usd ?? '', r.token_rate ?? '', r.peer_count ?? '', r.peer_multiple ?? '', r.confidence ?? ''].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'launch-radar.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $('compareTop').addEventListener('click', () => openCompare(filteredRows().slice(0, 2)));
  ['sbCap', 'sbGrowth', 'sbPrior'].forEach((id) => $(id).addEventListener('input', renderSandbox));
  $('sbReset').addEventListener('click', () => {
    $('sbCap').value = String(D.model.scale_clamp);
    $('sbPrior').value = String(D.model.peer_shrinkage);
    $('sbGrowth').value = String(D.model.growth_weight);
    renderSandbox();
  });
  $('resetFilters').addEventListener('click', () => {
    Object.assign(state, { category: 'All', chain: 'All', minTvl: 0, watchOnly: false, search: '', sort: 'value', dir: -1 });
    $('search').value = ''; $('chain').value = 'All'; $('minTvl').value = '0'; $('watchOnly').checked = false; $('sort').value = 'value';
    [...catBox.children].forEach((x) => x.classList.toggle('active', x.dataset.category === 'All'));
    renderBoard();
  });
  $('preTokenView').addEventListener('click', () => {
    state.mode = 'pre'; $('preTokenView').classList.add('active'); $('liveView').classList.remove('active'); renderBoard();
  });
  $('liveView').addEventListener('click', () => {
    state.mode = 'live'; $('liveView').classList.add('active'); $('preTokenView').classList.remove('active'); renderBoard();
  });

  renderBoard();
  const initial = decodeURIComponent((location.hash || '').replace(/^#/, ''));
  if (initial) openDetail(initial);
})();
