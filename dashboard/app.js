(() => {
  'use strict';
  const D = window.RADAR;
  if (!D || !Array.isArray(D.rows)) {
    document.getElementById('boardBody').innerHTML = '<tr><td colspan="8">Dashboard data is missing. Run main.ts to write data.js.</td></tr>';
    return;
  }

  const state = { mode: 'pre', category: 'All', minTvl: 0, watchOnly: false, search: '', sort: 'value' };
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

  $('snapshotDate').textContent = `Snapshot ${D.as_of}`;
  $('statUniverse').textContent = D.protocol_universe.toLocaleString('en-US');
  $('statTokenless').textContent = D.tokenless_universe.toLocaleString('en-US');
  $('statBoard').textContent = D.board_size.toLocaleString('en-US');
  $('statWatch').textContent = `${D.watchlist_size}/${D.watchlist_size}`;
  $('modelVersion').textContent = D.model_version;
  $('globalMultiple').textContent = `${D.global_multiple.toFixed(3)}×`;
  $('peerSample').textContent = D.peer_sample_size.toLocaleString('en-US');
  $('shrinkage').textContent = `${D.model.peer_shrinkage} prior observations`;
  const leaders = [...D.rows].sort((a, b) => b.implied_value_usd - a.implied_value_usd).slice(0, 3);
  const maxLeader = leaders[0]?.implied_value_usd || 1;
  $('heroLeaders').innerHTML = leaders.map((r) => `<div class="leader-row"><span>${esc(r.name)}</span><strong>${money(r.implied_value_usd)}</strong><i><b style="width:${Math.max(8, r.implied_value_usd / maxLeader * 100)}%"></b></i></div>`).join('');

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
        if (state.minTvl && r.tvl_usd < state.minTvl) return false;
        if (state.watchOnly && !r.watchlist) return false;
      }
      return !q || r.name.toLowerCase().includes(q) || r.slug.toLowerCase().includes(q);
    });
    const dir = 1;
    rows = [...rows].sort((a, b) => {
      let av, bv;
      if (state.sort === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (state.sort === 'growth') { av = a.change_7d ?? -1e9; bv = b.change_7d ?? -1e9; }
      else if (state.sort === 'confidence') { av = a.confidence ?? -1; bv = b.confidence ?? -1; }
      else if (state.sort === 'age') { av = a.age_days ?? -1; bv = b.age_days ?? -1; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      return (bv - av) * dir || a.rank - b.rank;
    });
    return rows;
  }

  function rowHtml(r) {
    const rankClass = r.rank <= 3 ? ' top' : '';
    const watch = r.watchlist ? '<span class="watch-tag">watch</span>' : '';
    const conf = r.confidence === null ? '—' : `<div class="confidence-wrap"><span class="confidence-bar"><i style="width:${r.confidence}%"></i></span><span class="confidence-value">${r.confidence}</span></div>`;
    return `<tr data-slug="${esc(r.slug)}" tabindex="0" aria-label="Open ${esc(r.name)} detail">
      <td class="rank-col"><span class="rank-number${rankClass}">${r.rank}</span></td>
      <td><div class="protocol-cell"><span class="protocol-avatar">${esc(initials(r.name))}</span><div style="min-width:0"><div class="protocol-name">${esc(r.name)}${watch}</div><div class="protocol-meta">${esc(r.category || 'Other')} · ${esc(r.chains.slice(0, 2).join(', ') || 'Network not listed')}</div></div></div></td>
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
    $('resultCount').textContent = `${rows.length.toLocaleString('en-US')} ${state.mode === 'pre' ? 'candidates' : 'live protocols'} · sorted by ${$('sort').selectedOptions[0].textContent.toLowerCase()}`;
    document.querySelector('.board-toolbar h2').textContent = state.mode === 'pre' ? 'Pre-token protocols' : 'Live token market';
    document.querySelector('.value-col').textContent = state.mode === 'pre' ? 'Implied FDV' : 'Market cap';
    document.querySelector('.confidence-col').textContent = state.mode === 'pre' ? 'Confidence' : 'Status';
  }

  function bridgeItem(label, value) {
    return `<div class="bridge-item"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`;
  }

  function openDetail(slug) {
    const r = D.rows.find((x) => x.slug === slug);
    if (!r) return;
    const peerText = r.peer_count > 0 ? `${r.peer_count} same-category peer${r.peer_count === 1 ? '' : 's'}` : 'No category peers; universe median used';
    $('detailContent').innerHTML = `<div class="detail-inner">
      <div class="detail-rank">Rank ${r.rank} of ${D.board_size}</div>
      <h2 class="detail-title">${esc(r.name)}</h2>
      <div class="detail-sub">${esc(r.category || 'Other')} · ${esc(r.chains.join(', ') || 'Network not listed')}</div>
      <div class="detail-value">${money(r.implied_value_usd)}</div>
      <div class="detail-value-label">Implied fully diluted value</div>
      <div class="detail-badges"><span class="badge conf">Confidence ${r.confidence}/100</span>${r.watchlist ? '<span class="badge watch">Watchlist</span>' : '<span class="badge">Below watchlist floor</span>'}<span class="badge">No token recorded</span></div>
      <section class="detail-section">
        <h3>Valuation bridge</h3>
        <div class="bridge">
          ${bridgeItem('TVL', money(r.tvl_usd))}
          ${bridgeItem('Peer multiple', `${r.peer_multiple.toFixed(3)}×`)}
          ${bridgeItem('Scale', `${r.tvl_scale_multiplier.toFixed(3)}×`)}
          ${bridgeItem('7d momentum', `${r.growth_multiplier.toFixed(3)}×`)}
          ${bridgeItem('Maturity', `${r.maturity_multiplier.toFixed(3)}×`)}
          ${bridgeItem('Chain reach', `${r.chain_multiplier.toFixed(3)}×`)}
        </div>
        <div class="bridge-equation">${money(r.tvl_usd)} × ${r.peer_multiple.toFixed(3)} × ${r.tvl_scale_multiplier.toFixed(3)} × ${r.growth_multiplier.toFixed(3)} × ${r.maturity_multiplier.toFixed(3)} × ${r.chain_multiplier.toFixed(3)} = ${money(r.implied_value_usd)}</div>
        <p class="bridge-note">${esc(peerText)}. Universe median ${D.global_multiple.toFixed(3)}×; category median ${r.category_multiple === null ? 'not available' : `${r.category_multiple.toFixed(3)}×`}. Sparse categories are pulled toward the universe median so one peer cannot set the whole rank.</p>
      </section>
      <section class="detail-section">
        <h3>Snapshot signals</h3>
        <div class="metric-grid">
          <div class="metric"><span>7-day TVL change</span><strong>${r.change_7d === null ? 'Not reported' : `${r.change_7d > 0 ? '+' : ''}${r.change_7d.toFixed(2)}%`}</strong></div>
          <div class="metric"><span>Tracked without token</span><strong>${r.age_days === null ? 'Unknown' : age(r.age_days)}</strong></div>
          <div class="metric"><span>Networks</span><strong>${r.chains.length}</strong></div>
          <div class="metric"><span>Exact model value</span><strong>${fullMoney(r.implied_value_usd)}</strong></div>
        </div>
      </section>
      <section class="detail-section">
        <h3>Farm plan</h3>
        <ol class="farm-list">${r.farm_steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
      </section>
      <section class="detail-section">
        <div class="risk-note"><strong>Risk check.</strong> The snapshot records no token for this protocol; it does not prove none exists. Verify official contracts, eligibility and reward rules before committing capital. No token or airdrop is guaranteed.</div>
      </section>
    </div>`;
    $('drawerBackdrop').hidden = false;
    $('detailDrawer').classList.add('open');
    $('detailDrawer').setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    $('closeDrawer').focus();
  }

  function closeDetail() {
    $('detailDrawer').classList.remove('open');
    $('detailDrawer').setAttribute('aria-hidden', 'true');
    $('drawerBackdrop').hidden = true;
    document.body.style.overflow = '';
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
  $('minTvl').addEventListener('change', (e) => { state.minTvl = Number(e.target.value); renderBoard(); });
  $('watchOnly').addEventListener('change', (e) => { state.watchOnly = e.target.checked; renderBoard(); });
  $('sort').addEventListener('change', (e) => { state.sort = e.target.value; renderBoard(); });
  $('resetFilters').addEventListener('click', () => {
    Object.assign(state, { category: 'All', minTvl: 0, watchOnly: false, search: '', sort: 'value' });
    $('search').value = ''; $('minTvl').value = '0'; $('watchOnly').checked = false; $('sort').value = 'value';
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
})();
