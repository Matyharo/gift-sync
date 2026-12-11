'use strict';
const $ = id => document.getElementById(id);
const C = GiftCore;

const DEFAULT_SHOPS = {
  cz: ['depilujeme.cz'],
  sk: ['kozmetickyobchod.sk']
};

let state = {};
let levels = { ...C.levels };
let shops = { cz: [...DEFAULT_SHOPS.cz], sk: [...DEFAULT_SHOPS.sk] };
let history = [];
let report = null;
let allItems = [];
let kindFilter = null;
let activeTabInfo = null;
let busy = false;
let ready = false;
let msgTimer = null;

const normalizeHost = h => String(h || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');

const text = (tag, value, cls) => {
  const e = document.createElement(tag);
  e.textContent = value;
  if (cls) e.className = cls;
  return e;
};

const fmt = r => r ? `${r.amount ?? '?'} ${r.currency ?? ''} · ${r.vat ? 's DPH' : 'bez DPH'}`.trim() : '-';

const msg = (s, tone = 'info') => {
  clearTimeout(msgTimer);
  const wrap = $('message-wrap');
  const el = $('message');
  el.textContent = s || '';
  if (!s) {
    wrap.hidden = true;
    wrap.className = '';
    return;
  }
  wrap.hidden = false;
  if (tone === true || tone === 'error') {
    wrap.className = 'error';
  } else if (tone === 'ok') {
    wrap.className = 'ok';
    msgTimer = setTimeout(() => {
      if (wrap.className === 'ok') msg('');
    }, 5000);
  } else if (tone === 'loading') {
    wrap.className = 'loading';
  } else {
    wrap.className = '';
    msgTimer = setTimeout(() => {
      if (wrap.className === '') msg('');
    }, 5000);
  }
};

const route = () => ({
  sk: ['cz', 'sk', 'EUR', 'EUR'],
  sk2cz: ['sk', 'cz', 'EUR', 'EUR'],
  eur: ['cz', 'cz', 'CZK', 'EUR'],
  czk: ['cz', 'cz', 'EUR', 'CZK']
}[$('direction').value]);

function shopName(side) {
  const host = state[side]?.host || shops[side]?.[0];
  const bare = normalizeHost(host);
  if (bare) return bare;
  return side === 'cz' ? 'CZ e-shop' : 'SK e-shop';
}

function matchHostSide(hostname) {
  const bare = normalizeHost(hostname);
  if (!bare) return null;
  if (shops.cz.map(normalizeHost).includes(bare)) return 'cz';
  if (shops.sk.map(normalizeHost).includes(bare)) return 'sk';
  return null;
}

async function save() {
  await chrome.storage.local.set({ giftSyncV2: { state, levels, shops, history } });
}

async function detectActiveTab() {
  try {
    const [t] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!t?.url) {
      activeTabInfo = { tabId: t?.id ?? null, isGiftPage: false, host: null, matchedSide: null };
      return activeTabInfo;
    }
    const u = new URL(t.url);
    const isGiftPage = u.protocol === 'https:' && u.pathname.replace(/\/+$/, '') === '/admin/darky-k-objednavce';
    activeTabInfo = {
      tabId: t.id,
      isGiftPage,
      host: u.hostname,
      bareHost: normalizeHost(u.hostname),
      matchedSide: isGiftPage ? matchHostSide(u.hostname) : null
    };
    return activeTabInfo;
  } catch {
    activeTabInfo = { tabId: null, isGiftPage: false, host: null, matchedSide: null };
    return activeTabInfo;
  }
}

async function active() {
  const info = await detectActiveTab();
  if (!info.tabId || !info.host) {
    throw Error('Otevři administraci a klikni na ikonu rozšíření.');
  }
  if (!info.isGiftPage) {
    throw Error('Otevři stránku Dárky k objednávce (/admin/darky-k-objednavce/) v administraci Shoptetu.');
  }
  return info.tabId;
}

async function exec(func, args = [], id) {
  const [r] = await chrome.scripting.executeScript({ target: { tabId: id ?? await active() }, func, args });
  if (r?.result?.giftError) throw Error(r.result.giftError);
  if (r?.result === undefined) throw Error('Stránka neodpověděla.');
  return r.result;
}

function table(parent, heads, rows) {
  const t = document.createElement('table');
  const h = t.createTHead().insertRow();
  heads.forEach(v => h.append(text('th', v)));
  const b = t.createTBody();
  rows.forEach(row => {
    const tr = b.insertRow();
    row.forEach(v => { tr.insertCell().textContent = String(v); });
  });
  parent.append(t);
}

function view(id) {
  for (const s of document.querySelectorAll('main > section')) s.hidden = s.id !== id;
  for (const b of document.querySelectorAll('nav button')) {
    b.setAttribute('aria-selected', String(b.dataset.view === id));
  }
  if ($('message-wrap').className !== 'error') {
    msg('');
  }
}

function fresh(s) {
  return Boolean(
    s &&
    !s.imported &&
    Array.isArray(s.rows) &&
    s.rows.every(r => typeof r.id === 'string') &&
    Date.now() - Date.parse(s.time) < 30 * 60000
  );
}

function shopStatus(s) {
  if (!s) return { label: 'Čeká', cls: 'badge' };
  if (s.imported) return { label: 'Import (náhled)', cls: 'badge warn' };
  if (!fresh(s)) return { label: 'Vypršelo (>30 min)', cls: 'badge warn' };
  return { label: 'Aktuální', cls: 'badge ok' };
}

function kindBadgeClass(kind) {
  if (kind === 'Chybí') return 'badge warn';
  if (kind === 'Rozdíl') return 'badge info';
  if (kind.startsWith('Navíc') || kind === 'Duplicita') return 'badge error';
  return 'badge warn';
}

function matchesKindFilter(item) {
  if (!kindFilter) return true;
  if (kindFilter === 'Chybí') return item.kind === 'Chybí';
  if (kindFilter === 'Rozdíl') return item.kind === 'Rozdíl';
  if (kindFilter === 'Navíc') return item.kind === 'Navíc' || item.kind === 'Navíc · Duplicita';
  if (kindFilter === 'Problém') return item.kind === 'Nejasné' || item.kind === 'Duplicita' || item.kind === 'Navíc · Duplicita';
  return true;
}

function renderDiffList() {
  const diffEl = $('diff');
  diffEl.replaceChildren();
  if (!report) return;

  const [a, b] = route();
  const canAct = ready && !busy && fresh(state[a]) && fresh(state[b]);
  const q = $('search').value.trim().toLowerCase();
  let shown = 0;

  for (const item of allItems) {
    if (!matchesKindFilter(item)) continue;
    const r = item.source ?? item.target;
    if (q && !(r.code + ' ' + r.name).toLowerCase().includes(q)) continue;
    shown++;
    const el = text('div', '', 'diffrow');
    const d = text('div', '', 'diff-body');
    const top = text('div', '', 'diff-top');
    top.append(text('span', item.kind, kindBadgeClass(item.kind)), text('span', r.code, 'diff-code'));
    d.append(top, text('small', r.name));
    if (item.kind === 'Chybí') {
      d.append(text('small', `Přidat v cíli: ${fmt(item.source)}`));
    } else if (item.kind === 'Rozdíl') {
      d.append(text('small', `V cíli ${fmt(item.target)} → má být ${fmt(item.source)}`));
    } else if (item.target) {
      d.append(text('small', `V cíli: ${fmt(item.target)}`));
    } else if (item.source) {
      d.append(text('small', `Ve zdroji: ${fmt(item.source)}`));
    }
    if (r.reason) {
      d.append(
        text(
          'small',
          `${r.reason}${r.rawPrice ? ' Původní hodnota: ' + r.rawPrice : r.originalAmount != null ? ' Původní hodnota: ' + r.originalAmount : ''}`,
          'warn'
        )
      );
    }

    el.append(d);

    if (item.source && ['Chybí', 'Rozdíl'].includes(item.kind)) {
      const btn = text('button', item.kind === 'Chybí' ? '+ Přidat' : 'Opravit', 'primary');
      btn.type = 'button';
      btn.disabled = !canAct;
      btn.title = canAct ? 'Předvyplnit dárek v administraci Shoptetu' : 'Pro akci načti oba e-shopy znovu (data nesmí být z importu ani starší než 30 min).';
      btn.onclick = () => run(() => action('add', item), 'Otevírám formulář pro přidání dárku…');
      el.append(btn);
    } else if (item.target && ['Navíc', 'Navíc · Duplicita', 'Duplicita'].includes(item.kind)) {
      const btn = text('button', 'Smazat', 'danger');
      btn.type = 'button';
      btn.disabled = !canAct;
      btn.title = canAct ? 'Otevřít potvrzení smazání v Shoptetu' : 'Pro akci načti oba e-shopy znovu (data nesmí být z importu ani starší než 30 min).';
      btn.onclick = () => run(() => action('remove', item), 'Otevírám potvrzení odstranění…');
      el.append(btn);
    } else if (item.kind === 'Nejasné' && r.unknownAmount != null && r.unknownFrom) {
      const sug = C.suggestLevel(r.unknownAmount, r.unknownFrom, levels);
      const btn = text('button', `Doplnit hladinu (~${r.unknownFrom === 'CZK' ? `${sug.eur} €` : `${sug.czk} Kč`})`);
      btn.type = 'button';
      btn.title = 'Navrhne přiměřenou hladinu podle ostatních pravidel a po potvrzení ji uloží do Nastavení.';
      btn.onclick = () => run(() => promptAndSaveLevel(sug), '');
      el.append(btn);
    }

    diffEl.append(el);
  }

  if (!allItems.length && report.same) {
    diffEl.append(text('div', 'Žádné rozdíly ani duplicity. Obsah je plně shodný.', 'empty-state ok'));
  } else if (allItems.length && !shown) {
    diffEl.append(text('div', 'Žádná položka neodpovídá zadanému filtru.', 'empty-state'));
  }
}

function renderActiveTabBar() {
  const bar = $('active-tab-bar');
  const scanBtn = $('scan');
  const scanCzBtn = $('scan-cz');
  const scanSkBtn = $('scan-sk');

  if (!activeTabInfo) {
    bar.hidden = true;
    scanBtn.hidden = false;
    scanCzBtn.hidden = true;
    scanSkBtn.hidden = true;
    return;
  }

  bar.hidden = false;
  bar.replaceChildren();
  if (activeTabInfo.isGiftPage && activeTabInfo.matchedSide) {
    const label = activeTabInfo.matchedSide === 'cz' ? 'CZ e-shop' : 'SK e-shop';
    bar.className = 'active-tab-bar valid';
    bar.append(
      text('span', `Aktivní záložka: ${activeTabInfo.bareHost}`),
      text('span', label, 'badge ok')
    );
    scanBtn.hidden = false;
    scanBtn.textContent = `Načíst ${activeTabInfo.bareHost} (pouze čtení)`;
    scanCzBtn.hidden = true;
    scanSkBtn.hidden = true;
  } else if (activeTabInfo.isGiftPage) {
    bar.className = 'active-tab-bar warn';
    bar.append(
      text('span', `Nový Shoptet e-shop: ${activeTabInfo.bareHost}`),
      text('span', 'Nepřiřazeno', 'badge warn')
    );
    scanBtn.hidden = true;
    scanCzBtn.hidden = false;
    scanSkBtn.hidden = false;
  } else {
    bar.className = 'active-tab-bar';
    bar.append(
      text('span', 'Otevři v Shoptetu stránku Dárky k objednávce (/admin/darky-k-objednavce/).'),
      text('span', 'Mimo administraci', 'badge')
    );
    scanBtn.hidden = false;
    scanBtn.textContent = 'Načíst otevřený e-shop (pouze čtení)';
    scanCzBtn.hidden = true;
    scanSkBtn.hidden = true;
  }
}

function renderLevelsEditor(sourceLevels = levels) {
  const container = $('levels-table');
  container.replaceChildren();
  const entries = Object.entries(sourceLevels).sort((a, b) => Number(a[0]) - Number(b[0]));
  for (const [czk, eur] of entries) {
    container.append(createLevelRow(czk, eur));
  }
  $('levels').value = JSON.stringify(sourceLevels, null, 2);
}

function createLevelRow(czk = '', eur = '') {
  const row = text('div', '', 'level-row');
  const inCzk = document.createElement('input');
  inCzk.type = 'number';
  inCzk.step = 'any';
  inCzk.min = '0';
  inCzk.placeholder = 'CZK (např. 2000)';
  inCzk.value = czk;
  inCzk.setAttribute('aria-label', 'Částka v CZK');

  const inEur = document.createElement('input');
  inEur.type = 'number';
  inEur.step = 'any';
  inEur.min = '0';
  inEur.placeholder = 'EUR (např. 80)';
  inEur.value = eur;
  inEur.setAttribute('aria-label', 'Částka v EUR');

  const rm = text('button', '×', 'danger remove-level');
  rm.type = 'button';
  rm.title = 'Odebrat hladinu';
  rm.setAttribute('aria-label', 'Odebrat hladinu');
  rm.onclick = () => row.remove();

  row.append(inCzk, text('span', '↔', 'level-arrow'), inEur, rm);
  return row;
}

function renderShopsEditor() {
  $('shop-cz-host').value = shops.cz[0] || '';
  $('shop-sk-host').value = shops.sk[0] || '';
}

function render() {
  const [a, b, from, to] = route();
  renderActiveTabBar();

  // Shops overview
  $('shops').replaceChildren();
  for (const [side, fallback] of [['cz', 'CZ e-shop'], ['sk', 'SK e-shop']]) {
    const s = state[side];
    const st = shopStatus(s);
    const el = text('div', '', 'shop');
    const left = text('div', '');
    const title = `${fallback} · ${shopName(side)}`;
    left.append(
      text('strong', title),
      text('small', s ? `${s.rows.length} záznamů · ${new Date(s.time).toLocaleString('cs-CZ')}` : 'Dosud nenačteno')
    );
    el.append(left, text('span', st.label, st.cls));
    $('shops').append(el);
  }

  // Summary cards on Overview (clickable to jump to Sync)
  $('summary').replaceChildren();
  const routes = [
    ['eur', `CZK ↔ EUR (${shopName('cz')})`, 'cz', 'cz', 'CZK', 'EUR'],
    ['sk', `CZ EUR → SK EUR (${shopName('sk')})`, 'cz', 'sk', 'EUR', 'EUR']
  ];
  for (const [dir, label, x, y, f, t] of routes) {
    if (state[x] && state[y]) {
      const r = C.plan(state[x].rows, state[y].rows, f, t, levels);
      const btn = text('button', '', 'summary-card');
      btn.type = 'button';
      const left = text('div', '');
      const dupCount = r.duplicates.reduce((acc, g) => acc + g.length - 1, 0);
      let desc;
      let tone;
      if (r.same && r.orderSame) {
        desc = `${r.pairs.length} shodných záznamů · obsah i pořadí shodné`;
        tone = 'ok';
      } else if (r.same && !r.orderSame) {
        desc = `${r.pairs.length} shodných záznamů · pořadí se liší`;
        tone = 'info';
      } else {
        const parts = [
          `${r.missing.length} chybí`,
          `${r.changed.length} rozdílů`,
          `${r.extra.length} navíc`
        ];
        if (r.ambiguous.length) parts.push(`${r.ambiguous.length} nejasných`);
        if (dupCount) parts.push(`${dupCount} duplicit`);
        desc = parts.join(' · ');
        tone = 'warn';
      }
      left.append(text('h3', label), text('p', desc, tone));
      btn.append(left, text('span', '→', 'summary-arrow'));
      btn.onclick = () => {
        $('direction').value = dir;
        kindFilter = null;
        view('sync');
        render();
      };
      $('summary').append(btn);
    }
  }

  // Target shop hint in Sync
  const targetHint = $('sync-target-hint');
  if (activeTabInfo?.isGiftPage && activeTabInfo.matchedSide && activeTabInfo.matchedSide !== b) {
    targetHint.textContent = `Cíl: ${shopName(b)} (${to}) · Pozor: v prohlížeči máš otevřený jiný e-shop (${activeTabInfo.bareHost}).`;
    targetHint.className = 'warn';
  } else {
    targetHint.textContent = `Zdroj: ${shopName(a)} (${from}) → Cíl: ${shopName(b)} (${to})`;
    targetHint.className = 'muted';
  }

  // Sync report
  report = state[a] && state[b] ? C.plan(state[a].rows, state[b].rows, from, to, levels) : null;
  for (const id of ['stats', 'diff', 'orderlist']) $(id).replaceChildren();

  $('status').textContent = report
    ? (report.ambiguous.length || report.duplicates.length
      ? 'Nejasné kombinace, neznámé cenové hladiny či duplicity vyžadují kontrolu.'
      : 'Porovnání podle kódu, částky a DPH. Kliknutím na statistiku lze filtrovat.')
    : 'Načti potřebné e-shopy v záložce Přehled.';

  const badge = $('sync-badge');
  allItems = [];

  if (report) {
    // Use object reference Sets so imported snapshots (without r.id) classify accurately.
    const dupRefs = new Set(report.duplicates.flatMap(g => g.slice(1)));
    const extraRefs = new Set(report.extra);

    allItems = [
      ...report.missing.map(source => ({ kind: 'Chybí', source })),
      ...report.changed.map(x => ({ kind: 'Rozdíl', ...x })),
      ...report.extra.map(target => ({ kind: dupRefs.has(target) ? 'Navíc · Duplicita' : 'Navíc', target })),
      ...report.ambiguous.map(r => (r.targetSide ? { kind: 'Nejasné', target: r } : { kind: 'Nejasné', source: r })),
      ...report.duplicates.flatMap(g =>
        g.slice(1).filter(r => !extraRefs.has(r)).map(target => ({ kind: 'Duplicita', target }))
      )
    ];

    badge.hidden = false;
    if (allItems.length) {
      badge.textContent = String(allItems.length);
      badge.className = 'nav-badge';
    } else {
      badge.textContent = report.orderSame ? '✓' : '↕';
      badge.className = report.orderSame ? 'nav-badge clean' : 'nav-badge';
    }

    const problemCount =
      report.ambiguous.length +
      report.duplicates.reduce((acc, g) => acc + g.length - 1, 0);

    const statDefs = [
      [report.pairs.length, 'Shodné', false, null],
      [report.missing.length, 'Chybí', report.missing.length > 0, 'Chybí'],
      [report.changed.length, 'Rozdíly', report.changed.length > 0, 'Rozdíl'],
      [report.extra.length, 'Navíc', report.extra.length > 0, 'Navíc'],
      [problemCount, 'Nejas./Dupl.', problemCount > 0, 'Problém']
    ];

    for (const [n, l, issue, filterKey] of statDefs) {
      const isClickable = Boolean(filterKey);
      const el = text(isClickable ? 'button' : 'div', '', [
        'stat',
        issue ? 'has-issue' : '',
        filterKey && kindFilter === filterKey ? 'active-filter' : ''
      ].filter(Boolean).join(' '));
      if (isClickable) {
        el.type = 'button';
        el.title = `Filtrovat: ${l}`;
        el.onclick = () => {
          kindFilter = kindFilter === filterKey ? null : filterKey;
          render();
        };
      }
      el.append(text('b', String(n)), text('small', l));
      $('stats').append(el);
    }

    renderDiffList();

    $('order-preview-details').hidden = !report.same;
    if (report.same) {
      table($('orderlist'), ['Pozice', 'Kód', 'Hodnota'], report.desired.map((r, i) => [i + 1, r.code, fmt(r)]));
    }
  } else {
    $('order-preview-details').hidden = true;
    badge.hidden = true;
  }

  // Order box
  const obadge = $('orderbadge');
  if (!report) {
    $('orderstatus').textContent = 'Nejsou načtena data pro porovnání.';
    obadge.textContent = 'Čeká';
    obadge.className = 'badge';
  } else if (!report.same) {
    $('orderstatus').textContent = 'Nejprve vyřeš rozdíly, duplicity a nejasnosti v obsahu.';
    obadge.textContent = 'Blokováno';
    obadge.className = 'badge warn';
  } else if (report.orderSame) {
    $('orderstatus').textContent = 'Relativní pořadí je shodné.';
    obadge.textContent = 'Shodné';
    obadge.className = 'badge ok';
  } else {
    $('orderstatus').textContent = 'Pořadí se liší a lze ho sjednotit.';
    obadge.textContent = 'Liší se';
    obadge.className = 'badge info';
  }
  $('order').disabled = !(ready && !busy && report?.same && !report.orderSame && fresh(state[a]) && fresh(state[b]));

  // History
  $('historylist').replaceChildren();
  if (!history.length) {
    $('historylist').append(text('div', 'Zatím nebyly provedeny žádné operace.', 'empty-state'));
  } else {
    for (const h of history.slice().reverse()) {
      const el = text('div', '', 'card history-card');
      const left = text('div', '');
      left.append(
        text('strong', h.label),
        text('p', `${new Date(h.time).toLocaleString('cs-CZ')} · ${h.host || shopName(h.side)}`, 'muted')
      );
      const verified = typeof h.status === 'string' && h.status.startsWith('Ověřeno');
      el.append(left, text('span', verified ? 'Ověřeno' : 'Neověřeno', verified ? 'badge ok' : 'badge warn'));
      $('historylist').append(el);
    }
  }

  $('backup').disabled = !Object.keys(state).length;
  $('restore').disabled = !history.some(h => h.kind === 'order' && h.before);
}

async function run(fn, loadingText = 'Zpracovávám…') {
  if (busy || !ready) return;
  busy = true;
  if (loadingText) msg(loadingText, 'loading');
  render();
  const controls = document.querySelectorAll(
    'nav button,#direction,#search,#scan,#scan-cz,#scan-sk,#sync-rescan,#import,#addlevel,#savelevels,#savelevels-json,#resetlevels,#saveshops,#clear,#restore,#backup'
  );
  for (const e of controls) e.disabled = true;
  try {
    await fn();
  } catch (e) {
    msg(e.message || String(e), 'error');
  } finally {
    busy = false;
    for (const e of controls) e.disabled = false;
    await detectActiveTab();
    render();
  }
}

function record(label, kind, side, before, expected, host) {
  const h = {
    label,
    kind,
    side,
    host: host || shopName(side),
    before: kind === 'order' ? before : null,
    expected,
    time: new Date().toISOString(),
    status: 'Připraveno - neověřeno'
  };
  history.push(h);
  history = history.slice(-15);
  return h;
}

function verify(live) {
  for (const h of history) {
    if (h.side === live.side && h.status === 'Připraveno - neověřeno' && h.expected) {
      const actual = h.kind === 'order'
        ? JSON.stringify(C.sorted(live.rows).map(r => C.key(r)))
        : JSON.stringify(live.rows.map(C.key).sort());
      if (actual === h.expected) h.status = 'Ověřeno následným načtením';
    }
  }
}

async function liveTarget(side) {
  const id = await active();
  const live = await exec(giftPage, ['read', { shops }], id);
  if (live.side !== side) {
    throw Error(`Otevři správný cílový e-shop (${shopName(side)}).`);
  }
  if (!fresh(state[side]) || C.signature(live.rows) !== C.signature(state[side].rows)) {
    throw Error('Cílový seznam se změnil nebo data nejsou aktuální. Načti znovu.');
  }
  return { id, live };
}

function promptAndSaveLevel(sug) {
  const d = $('level-dialog');
  if (d.open) d.close('cancel');
  $('level-dialog-note').textContent =
    `Návrh vychází z poměru ostatních hladin (~${sug.ratio.toFixed(2)} Kč / €). Před uložením můžeš hodnotu upravit.`;
  $('level-sug-czk').value = String(sug.czk);
  $('level-sug-eur').value = String(sug.eur);
  d.returnValue = 'cancel';
  return new Promise((resolve, reject) => {
    d.addEventListener('close', async () => {
      if (d.returnValue !== 'accept') {
        resolve();
        return;
      }
      try {
        const czkVal = Number($('level-sug-czk').value);
        const eurVal = Number($('level-sug-eur').value);
        if (Object.hasOwn(levels, czkVal)) {
          throw Error(`Hladina pro ${czkVal} Kč už existuje.`);
        }
        levels = C.validateLevels({ ...levels, [czkVal]: eurVal });
        renderLevelsEditor();
        await save();
        msg(`Cenová hladina ${czkVal} Kč ↔ ${eurVal} € uložena.`, 'ok');
        resolve();
      } catch (err) {
        reject(err);
      }
    }, { once: true });
    d.showModal();
    $('level-sug-save').focus();
  });
}

function confirmOperation({ title, detail, facts = [], note = '', accept = 'Pokračovat', danger = false }) {
  const d = $('confirmation');
  if (d.open) d.close('cancel');
  $('confirm-title').textContent = title;
  $('confirm-detail').textContent = detail;
  $('confirm-note').textContent = note;
  $('confirm-note').hidden = !note;
  const list = $('confirm-facts');
  list.replaceChildren();
  for (const [label, value] of facts) {
    list.append(text('dt', label), text('dd', value));
  }
  list.hidden = !facts.length;
  const button = $('confirm-accept');
  button.textContent = accept;
  button.className = danger ? 'confirm-danger' : 'primary';
  $('confirm-icon').className = danger ? 'critical' : '';
  d.returnValue = 'cancel';
  return new Promise(resolve => {
    d.addEventListener('close', () => resolve(d.returnValue === 'accept'), { once: true });
    d.showModal();
    d.querySelector('[value="cancel"]').focus();
  });
}

async function scanShop(assignSide = null) {
  const r = await exec(giftPage, ['read', { shops, assignSide }]);
  if (!r.side) {
    throw Error('Tento e-shop ještě není přiřazen. Použij tlačítko Načíst jako CZ nebo SK e-shop.');
  }
  if (assignSide) {
    const bare = normalizeHost(r.host);
    shops[assignSide] = [bare];
    const otherSide = assignSide === 'cz' ? 'sk' : 'cz';
    shops[otherSide] = shops[otherSide].filter(h => normalizeHost(h) !== bare);
    renderShopsEditor();
  }
  state[r.side] = r;
  verify(r);
  await save();
  msg(`Načteno: ${shopName(r.side)} (${r.rows.length} záznamů).`, 'ok');
}

$('scan').onclick = () => run(() => scanShop(null), 'Načítám seznam dárků…');
$('sync-rescan').onclick = () => run(() => scanShop(null), 'Znovu načítám otevřený e-shop…');
$('scan-cz').onclick = () => run(() => scanShop('cz'), 'Načítám e-shop jako CZ…');
$('scan-sk').onclick = () => run(() => scanShop('sk'), 'Načítám e-shop jako SK…');

$('order').onclick = () => run(async () => {
  const [a, b, , to] = route();
  if (!report?.same || !fresh(state[a])) throw Error('Načti aktuální zdroj.');
  const { id, live } = await liveTarget(b);
  const queue = report.desired.map(r => r.id);
  const ids = C.sorted(live.rows).map(r => r.currency === to ? queue.shift() : r.id);
  if (queue.length || ids.some(x => !x)) throw Error('Neplatný plán pořadí.');

  if (!await confirmOperation({
    title: 'Sjednotit pořadí dárků?',
    detail: 'Rozšíření připraví nové pořadí v otevřené administraci.',
    facts: [
      ['Cílový e-shop', shopName(b)],
      ['Měna', to],
      ['Dotčené pozice', String(ids.filter((itemIdVal, i) => itemIdVal !== C.sorted(live.rows)[i].id).length)]
    ],
    note: 'Dárky se nepřidají ani nesmažou. Pořadí uložíš až v Shoptetu.',
    accept: 'Připravit pořadí'
  })) {
    msg('');
    return;
  }

  const resultMsg = await exec(
    giftPage,
    ['order', { side: b, host: live.host, shops, expected: live.rows, ids }],
    id
  );
  record(
    'Sjednocení pořadí',
    'order',
    b,
    live,
    JSON.stringify(ids.map(itemIdVal => C.key(live.rows.find(r => r.id === itemIdVal)))),
    live.host
  );
  await save();
  msg(resultMsg, 'ok');
}, 'Připravuji pořadí v administraci…');

async function action(mode, item) {
  const [a, b] = route();
  if (!fresh(state[a]) || !item) throw Error('Načti aktuální data.');
  const r = mode === 'add' ? item.source : item.target;
  if (!r || !(mode === 'add' ? ['Chybí', 'Rozdíl'] : ['Navíc', 'Navíc · Duplicita', 'Duplicita']).includes(item.kind)) {
    throw Error('Neplatná operace.');
  }
  const { id, live } = await liveTarget(b);

  if (mode === 'add' && live.rows.some(x => C.key(x) === C.key(r))) {
    throw Error('Tento dárek se stejnou částkou, měnou a DPH už v cílovém e-shopu existuje.');
  }

  if (!await confirmOperation({
    title: mode === 'add' ? 'Připravit nový dárek?' : 'Odstranit dárek?',
    detail: mode === 'add'
      ? 'Rozšíření předvyplní formulář pro přidání dárku.'
      : 'Rozšíření otevře potvrzení odstranění konkrétního dárku.',
    facts: [
      ['Cílový e-shop', shopName(b)],
      ['Produkt', r.name || r.code],
      ['Kód', r.code],
      ['Hodnota objednávky', fmt(r)]
    ],
    note: mode === 'add'
      ? 'V Shoptetu pak klikni na produkt v rozbaleném našeptávači a potvrď Přidat.'
      : 'Dárek nebude odstraněn, dokud smazání nepotvrdíš v Shoptetu.',
    accept: mode === 'add' ? 'Předvyplnit formulář' : 'Otevřít potvrzení',
    danger: mode === 'remove'
  })) {
    msg('');
    return;
  }

  const desired = live.rows.slice();
  if (mode === 'add') {
    desired.push(r);
  } else {
    const i = desired.findIndex(x => x.id === r.id);
    if (i < 0) throw Error('Položka již neexistuje.');
    desired.splice(i, 1);
  }

  const resultMsg = await exec(
    giftAction,
    [mode, { side: b, host: live.host, shops, row: r }],
    id
  );
  record(
    `${mode === 'add' ? 'Přidání' : 'Odstranění'} ${r.code}`,
    mode,
    b,
    null,
    JSON.stringify(desired.map(C.key).sort()),
    live.host
  );
  await save();
  msg(resultMsg, 'ok');
}

$('restore').onclick = () => run(async () => {
  const h = history.slice().reverse().find(x => x.kind === 'order' && x.before);
  if (!h) throw Error('Není záloha pořadí.');
  const { id, live } = await liveTarget(h.side);
  const ids = C.sorted(h.before.rows).map(r => r.id);
  if (
    ids.length !== live.rows.length ||
    ids.some(itemIdVal => !live.rows.some(r => r.id === itemIdVal && C.key(r) === C.key(h.before.rows.find(x => x.id === itemIdVal))))
  ) {
    throw Error('Obsah dárků se změnil. Obnova zablokována.');
  }
  if (!await confirmOperation({
    title: 'Obnovit původní pořadí?',
    detail: 'Rozšíření připraví pořadí z poslední dostupné zálohy.',
    facts: [
      ['Cílový e-shop', h.host || shopName(h.side)],
      ['Záloha', new Date(h.time).toLocaleString('cs-CZ')],
      ['Počet dárků', String(ids.length)]
    ],
    note: 'Obnova nezmění obsah dárků. Výsledek musíš uložit v Shoptetu.',
    accept: 'Připravit obnovu'
  })) {
    msg('');
    return;
  }

  const resultMsg = await exec(
    giftPage,
    ['order', { side: h.side, host: live.host, shops, expected: live.rows, ids }],
    id
  );
  record(
    'Obnova pořadí',
    'order',
    h.side,
    live,
    JSON.stringify(ids.map(itemIdVal => C.key(live.rows.find(r => r.id === itemIdVal)))),
    live.host
  );
  await save();
  msg(resultMsg, 'ok');
}, 'Připravuji obnovu pořadí…');

$('backup').onclick = () => {
  const payload = { ...state, levels, shops };
  const u = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = u;
  a.download = `gift-sync-zaloha-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
  msg('Záloha exportována.', 'ok');
};

$('import').onchange = () => run(async () => {
  const f = $('import').files[0];
  if (!f) return;
  try {
    if (f.size > 5e6) throw Error('Záloha je příliš velká (limit 5 MB).');
    let x;
    try {
      x = JSON.parse(await f.text());
    } catch {
      throw Error('Soubor není platný JSON.');
    }
    const next = {};
    for (const side of ['cz', 'sk']) {
      if (x[side]) next[side] = C.validateSnapshot(x[side]);
    }
    const sides = Object.keys(next);
    if (!sides.length) throw Error('Záloha neobsahuje seznamy (cz / sk).');

    const willOverwriteLive = sides.some(side => fresh(state[side]));
    if (willOverwriteLive) {
      const ok = await confirmOperation({
        title: 'Nahradit aktuální data importem?',
        detail: 'Vybraná záloha nahradí načtená živá data pro náhled a porovnání.',
        facts: [
          ['Importované e-shopy', sides.map(s => s.toUpperCase()).join(', ')],
          ['Režim', 'Pouze čtení (zápis bude zablokován)']
        ],
        note: 'Pro provádění změn bude nutné e-shop znovu načíst z administrace.',
        accept: 'Importovat pro porovnání'
      });
      if (!ok) {
        msg('');
        return;
      }
    }

    state = { ...state, ...next };
    await save();
    msg(`Importováno (${sides.map(s => s.toUpperCase()).join(', ')}) pouze pro porovnání. Pro změny načti živá data.`, 'info');
  } finally {
    $('import').value = '';
  }
}, 'Načítám zálohu…');

$('addlevel').onclick = () => {
  const row = createLevelRow();
  $('levels-table').append(row);
  row.querySelector('input').focus();
};

$('savelevels').onclick = () => run(async () => {
  const rows = [...$('levels-table').querySelectorAll('.level-row')];
  const parsed = {};
  for (const row of rows) {
    const [inCzk, inEur] = row.querySelectorAll('input');
    const czkStr = inCzk.value.trim();
    const eurStr = inEur.value.trim();
    if (!czkStr && !eurStr) continue;
    if (!czkStr || !eurStr) throw Error('Vyplň obě částky (CZK i EUR) u každé hladiny.');
    const czkNum = Number(czkStr);
    const eurNum = Number(eurStr);
    if (Object.hasOwn(parsed, czkNum)) throw Error(`Duplicitní částka CZK: ${czkNum}.`);
    parsed[czkNum] = eurNum;
  }
  levels = C.validateLevels(parsed);
  renderLevelsEditor();
  await save();
  msg('Cenové hladiny uloženy.', 'ok');
}, '');

$('savelevels-json').onclick = () => run(async () => {
  let parsed;
  try {
    parsed = JSON.parse($('levels').value);
  } catch {
    throw Error('Neplatný formát JSON v cenových hladinách.');
  }
  levels = C.validateLevels(parsed);
  renderLevelsEditor();
  await save();
  msg('Cenové hladiny uloženy z JSONu.', 'ok');
}, '');

$('resetlevels').onclick = () => {
  renderLevelsEditor(C.levels);
  msg('Výchozí hodnoty vloženy do editoru. Pro uložení klikni na Uložit hladiny.', 'info');
};

$('saveshops').onclick = () => run(async () => {
  const czHost = normalizeHost($('shop-cz-host').value);
  const skHost = normalizeHost($('shop-sk-host').value);
  const hostRe = /^[a-z0-9.-]+\.[a-z]{2,}$/;
  if (czHost && !hostRe.test(czHost)) throw Error('Neplatná doména CZ e-shopu.');
  if (skHost && !hostRe.test(skHost)) throw Error('Neplatná doména SK e-shopu.');
  if (czHost && skHost && czHost === skHost) throw Error('CZ a SK e-shop musí mít rozdílnou doménu.');
  shops = {
    cz: czHost ? [czHost] : [],
    sk: skHost ? [skHost] : []
  };
  renderShopsEditor();
  await save();
  msg('Přiřazení domén e-shopů uloženo.', 'ok');
}, '');

$('clear').onclick = () => run(async () => {
  if (!await confirmOperation({
    title: 'Vymazat lokální data?',
    detail: 'Odstraní se načtené seznamy, historie a lokální zálohy. Cenové hladiny a domény se vrátí na výchozí hodnoty.',
    note: 'Dárky v e-shopech ani dříve exportované soubory se nezmění. Tuto operaci nelze vrátit bez vlastní zálohy.',
    accept: 'Vymazat data',
    danger: true
  })) {
    msg('');
    return;
  }

  await chrome.storage.local.remove('giftSyncV1');
  state = {};
  history = [];
  levels = { ...C.levels };
  shops = { cz: [...DEFAULT_SHOPS.cz], sk: [...DEFAULT_SHOPS.sk] };
  kindFilter = null;
  renderLevelsEditor();
  renderShopsEditor();
  await save();
  msg('Lokální data odstraněna.', 'ok');
}, '');

$('message-close').onclick = () => msg('');
$('direction').onchange = () => { kindFilter = null; render(); };
$('search').oninput = () => { renderDiffList(); };
for (const b of document.querySelectorAll('nav button')) {
  b.onclick = () => view(b.dataset.view);
}

const manifestVer = chrome.runtime?.getManifest?.().version;
if (manifestVer) $('app-version').textContent = manifestVer;

function loadSafeShops(raw) {
  const cz = Array.isArray(raw?.cz) ? raw.cz.map(normalizeHost).filter(Boolean) : [...DEFAULT_SHOPS.cz];
  const sk = Array.isArray(raw?.sk) ? raw.sk.map(normalizeHost).filter(Boolean) : [...DEFAULT_SHOPS.sk];
  return { cz, sk };
}

function loadSafeState(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const side of ['cz', 'sk']) {
    const s = raw[side];
    if (s && Array.isArray(s.rows) && Number.isFinite(Date.parse(s.time))) {
      out[side] = s;
    }
  }
  return out;
}

function loadSafeHistory(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(h => h && typeof h === 'object' && typeof h.label === 'string' && typeof h.time === 'string')
    .slice(-15);
}

Promise.all([
  chrome.storage.local.get(['giftSyncV2', 'giftSyncV1']),
  detectActiveTab()
]).then(([x]) => {
  const v = x.giftSyncV2;
  if (v && typeof v === 'object') {
    state = loadSafeState(v.state);
    shops = loadSafeShops(v.shops);
    history = loadSafeHistory(v.history);
    try {
      levels = C.validateLevels(v.levels || C.levels);
    } catch {
      levels = { ...C.levels };
      msg('Uložené cenové hladiny byly neplatné a byly obnoveny na výchozí hodnoty.', 'error');
    }
  } else if (x.giftSyncV1) {
    for (const side of ['cz', 'sk']) {
      if (x.giftSyncV1[side]) {
        try {
          state[side] = C.validateSnapshot(x.giftSyncV1[side]);
        } catch {
          // Ignore invalid legacy snapshot
        }
      }
    }
  }
  renderLevelsEditor();
  renderShopsEditor();
  ready = true;
  render();
}).catch(e => {
  renderLevelsEditor();
  renderShopsEditor();
  ready = true;
  msg(e.message || String(e), 'error');
  render();
});
