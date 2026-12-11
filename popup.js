'use strict';
const $ = id => document.getElementById(id);
const C = GiftCore;

let state = {};
let levels = { ...C.levels };
let history = [];
let report = null;
let selected = null;
let busy = false;
let ready = false;

const text = (tag, value, cls) => {
  const e = document.createElement(tag);
  e.textContent = value;
  if (cls) e.className = cls;
  return e;
};

const fmt = r => r ? `${r.amount ?? '?'} ${r.currency ?? ''} · ${r.vat ? 's DPH' : 'bez DPH'}`.trim() : '-';

const msg = (s, tone = 'info') => {
  const el = $('message');
  el.textContent = s;
  if (!s) {
    el.className = '';
  } else if (tone === true || tone === 'error') {
    el.className = 'error';
  } else if (tone === 'ok') {
    el.className = 'ok';
  } else {
    el.className = '';
  }
};

const route = () => ({
  sk: ['cz', 'sk', 'EUR', 'EUR'],
  eur: ['cz', 'cz', 'CZK', 'EUR'],
  czk: ['cz', 'cz', 'EUR', 'CZK']
}[$('direction').value]);

const shopName = side => side === 'cz' ? 'Depilujeme.cz' : 'Kozmetickyobchod.sk';

const itemId = item => {
  if (!item) return '';
  const r = item.source ?? item.target;
  return `${item.kind}:${r?.id ?? ''}:${r?.code ?? ''}:${r?.amount ?? ''}:${r?.currency ?? ''}`;
};

async function save() {
  await chrome.storage.local.set({ giftSyncV2: { state, levels, history } });
}

async function active() {
  const [t] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!t?.url) throw Error('Otevři administraci a klikni na ikonu rozšíření.');
  const u = new URL(t.url);
  if (
    u.protocol !== 'https:' ||
    u.pathname !== '/admin/darky-k-objednavce/' ||
    !['depilujeme.cz', 'www.depilujeme.cz', 'kozmetickyobchod.sk', 'www.kozmetickyobchod.sk'].includes(u.hostname)
  ) {
    throw Error('Otevři stránku Dárky k objednávce v administraci Shoptetu.');
  }
  return t.id;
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
    row.forEach(v => tr.insertCell().textContent = v);
  });
  parent.append(t);
}

function view(id) {
  for (const s of document.querySelectorAll('main > section')) s.hidden = s.id !== id;
  for (const b of document.querySelectorAll('nav button')) {
    b.setAttribute('aria-selected', String(b.dataset.view === id));
  }
}

function fresh(s) {
  return s && !s.imported && s.rows.every(r => typeof r.id === 'string') && Date.now() - Date.parse(s.time) < 30 * 60000;
}

function shopStatus(s) {
  if (!s) return { label: 'Čeká', cls: 'badge' };
  if (s.imported) return { label: 'Import (náhled)', cls: 'badge warn' };
  if (!fresh(s)) return { label: 'Vypršelo (>30 min)', cls: 'badge warn' };
  return { label: 'Aktuální', cls: 'badge ok' };
}

function select(item) {
  selected = item;
  render();
}

function renderSelection() {
  const selEl = $('selection');
  const hintEl = $('selection-hint');
  if (!selected) {
    selEl.textContent = 'Vyber položku v seznamu rozdílů.';
    hintEl.hidden = true;
  } else {
    const code = selected.source?.code ?? selected.target?.code ?? '';
    if (selected.kind === 'Chybí') {
      selEl.textContent = `Chybí v cíli · ${code}: přidat ${fmt(selected.source)}`;
      hintEl.hidden = true;
    } else if (selected.kind === 'Rozdíl') {
      selEl.textContent = `Rozdíl · ${code}: v cíli ${fmt(selected.target)} → má být ${fmt(selected.source)}`;
      hintEl.textContent = 'Nejprve předvyplň a ulož správný dárek, poté e-shop znovu načti a odstraň původní záznam.';
      hintEl.hidden = false;
    } else if (selected.kind === 'Navíc' || selected.kind === 'Navíc · Duplicita') {
      selEl.textContent = `${selected.kind} · ${code}: v cíli ${fmt(selected.target)}`;
      hintEl.hidden = true;
    } else if (selected.kind === 'Duplicita') {
      selEl.textContent = `Duplicita v cíli · ${code}: ${fmt(selected.target)}`;
      hintEl.hidden = true;
    } else {
      const reason = selected.source?.reason || selected.target?.reason || 'Vyžaduje ruční kontrolu.';
      selEl.textContent = `Nejasné · ${code}: ${reason}`;
      hintEl.hidden = true;
    }
  }

  const [a, b] = route();
  const valid = ready && !busy && fresh(state[a]) && fresh(state[b]);
  $('add').disabled = !(valid && selected?.source && ['Chybí', 'Rozdíl'].includes(selected.kind));
  $('remove').disabled = !(valid && selected?.target && ['Navíc', 'Navíc · Duplicita', 'Duplicita'].includes(selected.kind));
}

function kindBadgeClass(kind) {
  if (kind === 'Chybí') return 'badge warn';
  if (kind === 'Rozdíl') return 'badge info';
  if (kind.startsWith('Navíc') || kind === 'Duplicita') return 'badge error';
  return 'badge warn';
}

function render() {
  const [a, b, from, to] = route();

  // Shops overview
  $('shops').replaceChildren();
  for (const [side, name] of [['cz', 'Depilujeme.cz'], ['sk', 'Kozmetickyobchod.sk']]) {
    const s = state[side];
    const st = shopStatus(s);
    const el = text('div', '', 'shop');
    const left = text('div', '');
    left.append(
      text('strong', name),
      text('small', s ? `${s.rows.length} záznamů · ${new Date(s.time).toLocaleString('cs-CZ')}` : 'Dosud nenačteno')
    );
    el.append(left, text('span', st.label, st.cls));
    $('shops').append(el);
  }

  // Summary cards on Overview (clickable to jump to Sync)
  $('summary').replaceChildren();
  for (const [dir, label, x, y, f, t] of [['eur', 'CZK / EUR (Depilujeme.cz)', 'cz', 'cz', 'CZK', 'EUR'], ['sk', 'CZ / SK (EUR)', 'cz', 'sk', 'EUR', 'EUR']]) {
    if (state[x] && state[y]) {
      const r = C.plan(state[x].rows, state[y].rows, f, t, levels);
      const btn = text('button', '', 'summary-card');
      btn.type = 'button';
      const left = text('div', '');
      left.append(
        text('h3', label),
        text(
          'p',
          r.same
            ? `${r.pairs.length} shodných záznamů · obsah shodný`
            : `${r.missing.length} chybí · ${r.changed.length} rozdílů · ${r.extra.length} navíc · ${r.ambiguous.length} nejasných`,
          r.same ? 'ok' : 'warn'
        )
      );
      btn.append(left, text('span', '→', 'summary-arrow'));
      btn.onclick = () => {
        $('direction').value = dir;
        selected = null;
        view('sync');
        render();
      };
      $('summary').append(btn);
    }
  }

  // Sync report
  report = state[a] && state[b] ? C.plan(state[a].rows, state[b].rows, from, to, levels) : null;
  for (const id of ['stats', 'diff', 'orderlist']) $(id).replaceChildren();

  $('status').textContent = report
    ? (report.ambiguous.length
      ? 'Nejasné kombinace či neznámé cenové hladiny vyžadují ruční kontrolu.'
      : 'Porovnání podle kódu, částky a DPH.')
    : 'Načti potřebné e-shopy v záložce Přehled.';

  const badge = $('sync-badge');
  if (report) {
    const dupIds = new Set(report.duplicates.flatMap(g => g.slice(1).map(r => r.id)));
    const extraIds = new Set(report.extra.map(r => r.id));

    const all = [
      ...report.missing.map(source => ({ kind: 'Chybí', source })),
      ...report.changed.map(x => ({ kind: 'Rozdíl', ...x })),
      ...report.extra.map(target => ({ kind: dupIds.has(target.id) ? 'Navíc · Duplicita' : 'Navíc', target })),
      ...report.ambiguous.map(r => r.targetSide ? ({ kind: 'Nejasné', target: r }) : ({ kind: 'Nejasné', source: r })),
      ...report.duplicates.flatMap(g => g.slice(1).filter(r => !extraIds.has(r.id)).map(target => ({ kind: 'Duplicita', target })))
    ];

    badge.hidden = false;
    if (all.length) {
      badge.textContent = String(all.length);
      badge.className = 'nav-badge';
    } else {
      badge.textContent = report.orderSame ? '✓' : '↕';
      badge.className = report.orderSame ? 'nav-badge clean' : 'nav-badge';
    }

    for (const [n, l, issue] of [
      [report.pairs.length, 'Shodné', false],
      [report.missing.length, 'Chybí', report.missing.length > 0],
      [report.changed.length, 'Rozdíly', report.changed.length > 0],
      [report.extra.length, 'Navíc', report.extra.length > 0]
    ]) {
      const el = text('div', '', issue ? 'stat has-issue' : 'stat');
      el.append(text('b', String(n)), text('small', l));
      $('stats').append(el);
    }

    const q = $('search').value.trim().toLowerCase();
    const selKey = itemId(selected);
    let shown = 0;

    for (const item of all) {
      const r = item.source ?? item.target;
      if (q && !(r.code + ' ' + r.name).toLowerCase().includes(q)) continue;
      shown++;
      const isSelected = selKey && itemId(item) === selKey;
      const el = text('div', '', isSelected ? 'diffrow selected' : 'diffrow');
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
        d.append(text('small', `${r.reason}${r.rawPrice ? ' Původní hodnota: ' + r.rawPrice : r.originalAmount != null ? ' Původní hodnota: ' + r.originalAmount : ''}`, 'warn'));
      }
      const btn = text('button', isSelected ? 'Vybráno' : 'Vybrat');
      btn.type = 'button';
      btn.onclick = () => { if (!busy) select(item); };
      el.append(d, btn);
      $('diff').append(el);
    }

    if (!all.length && report.same) {
      $('diff').append(text('div', 'Žádné rozdíly ani duplicity. Obsah je plně shodný.', 'empty-state ok'));
    } else if (all.length && !shown) {
      $('diff').append(text('div', 'Žádná položka neodpovídá zadanému filtru.', 'empty-state'));
    }

    if (report.same) {
      table($('orderlist'), ['Pozice', 'Kód', 'Hodnota'], report.desired.map((r, i) => [i + 1, r.code, fmt(r)]));
    }
  } else {
    badge.hidden = true;
  }

  // Order box
  const obadge = $('orderbadge');
  if (!report) {
    $('orderstatus').textContent = 'Nejsou načtena data pro porovnání.';
    obadge.textContent = 'Čeká';
    obadge.className = 'badge';
  } else if (!report.same) {
    $('orderstatus').textContent = 'Nejprve vyřeš rozdíly v obsahu.';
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
        text('p', `${new Date(h.time).toLocaleString('cs-CZ')} · ${shopName(h.side)}`, 'muted')
      );
      const verified = h.status.startsWith('Ověřeno');
      el.append(left, text('span', verified ? 'Ověřeno' : 'Neověřeno', verified ? 'badge ok' : 'badge warn'));
      $('historylist').append(el);
    }
  }

  $('backup').disabled = !Object.keys(state).length;
  $('restore').disabled = !history.some(h => h.kind === 'order' && h.before);
  renderSelection();
}

async function run(fn) {
  if (busy || !ready) return;
  busy = true;
  render();
  const controls = document.querySelectorAll('nav button,#direction,#search,#scan,#import,#savelevels,#resetlevels,#clear,#restore');
  for (const e of controls) e.disabled = true;
  try {
    await fn();
  } catch (e) {
    msg(e.message || String(e), 'error');
  } finally {
    busy = false;
    for (const e of controls) e.disabled = false;
    render();
  }
}

function record(label, kind, side, before, expected) {
  const h = { label, kind, side, before, expected, time: new Date().toISOString(), status: 'Připraveno - neověřeno' };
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
  const live = await exec(giftPage, ['read'], id);
  if (live.side !== side) throw Error(`Otevři správný cílový e-shop (${shopName(side)}).`);
  if (!fresh(state[side]) || C.signature(live.rows) !== C.signature(state[side].rows)) {
    throw Error('Cílový seznam se změnil nebo data nejsou aktuální. Načti znovu.');
  }
  return { id, live };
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

$('scan').onclick = () => run(async () => {
  const r = await exec(giftPage, ['read']);
  state[r.side] = r;
  verify(r);
  selected = null;
  await save();
  msg(`Načteno: ${shopName(r.side)} (${r.rows.length} záznamů).`, 'ok');
});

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
      ['Dotčené pozice', String(ids.filter((id, i) => id !== C.sorted(live.rows)[i].id).length)]
    ],
    note: 'Dárky se nepřidají ani nesmažou. Pořadí uložíš až v Shoptetu.',
    accept: 'Připravit pořadí'
  })) return;

  record('Sjednocení pořadí', 'order', b, live, JSON.stringify(ids.map(id => C.key(live.rows.find(r => r.id === id)))));
  await save();
  msg(await exec(giftPage, ['order', { side: b, expected: live.rows, ids }], id), 'ok');
});

async function action(mode) {
  const [a, b] = route();
  if (!fresh(state[a]) || !selected) throw Error('Načti aktuální data a vyber změnu.');
  const item = selected;
  const r = mode === 'add' ? item.source : item.target;
  if (!r || !(mode === 'add' ? ['Chybí', 'Rozdíl'] : ['Navíc', 'Navíc · Duplicita', 'Duplicita']).includes(item.kind)) {
    throw Error('Neplatná operace.');
  }
  const { id, live } = await liveTarget(b);
  if (!await confirmOperation({
    title: mode === 'add' ? 'Připravit nový dárek?' : 'Odstranit dárek?',
    detail: mode === 'add' ? 'Rozšíření předvyplní formulář pro přidání dárku.' : 'Rozšíření otevře potvrzení odstranění konkrétního dárku.',
    facts: [
      ['Cílový e-shop', shopName(b)],
      ['Produkt', r.name || r.code],
      ['Kód', r.code],
      ['Hodnota objednávky', fmt(r)]
    ],
    note: mode === 'add'
      ? 'Vyber přesný produkt z našeptávače a potvrď přidání v Shoptetu.'
      : 'Dárek nebude odstraněn, dokud smazání nepotvrdíš v Shoptetu.',
    accept: mode === 'add' ? 'Předvyplnit formulář' : 'Otevřít potvrzení',
    danger: mode === 'remove'
  })) return;

  const desired = live.rows.slice();
  if (mode === 'add') {
    desired.push(r);
  } else {
    const i = desired.findIndex(x => x.id === r.id);
    if (i < 0) throw Error('Položka již neexistuje.');
    desired.splice(i, 1);
  }
  record(`${mode === 'add' ? 'Přidání' : 'Odstranění'} ${r.code}`, mode, b, live, JSON.stringify(desired.map(C.key).sort()));
  await save();
  msg(await exec(giftAction, [mode, { side: b, row: r }], id), 'ok');
  selected = null;
}

$('add').onclick = () => run(() => action('add'));
$('remove').onclick = () => run(() => action('remove'));

$('restore').onclick = () => run(async () => {
  const h = history.slice().reverse().find(x => x.kind === 'order' && x.before);
  if (!h) throw Error('Není záloha pořadí.');
  const { id, live } = await liveTarget(h.side);
  const ids = C.sorted(h.before.rows).map(r => r.id);
  if (ids.length !== live.rows.length || ids.some(id => !live.rows.some(r => r.id === id && C.key(r) === C.key(h.before.rows.find(x => x.id === id))))) {
    throw Error('Obsah dárků se změnil. Obnova zablokována.');
  }
  if (!await confirmOperation({
    title: 'Obnovit původní pořadí?',
    detail: 'Rozšíření připraví pořadí z poslední dostupné zálohy.',
    facts: [
      ['Cílový e-shop', shopName(h.side)],
      ['Záloha', new Date(h.time).toLocaleString('cs-CZ')],
      ['Počet dárků', String(ids.length)]
    ],
    note: 'Obnova nezmění obsah dárků. Výsledek musíš uložit v Shoptetu.',
    accept: 'Připravit obnovu'
  })) return;

  record('Obnova pořadí', 'order', h.side, live, JSON.stringify(ids.map(id => C.key(live.rows.find(r => r.id === id)))));
  await save();
  msg(await exec(giftPage, ['order', { side: h.side, expected: live.rows, ids }], id), 'ok');
});

$('backup').onclick = () => {
  const u = URL.createObjectURL(new Blob([JSON.stringify({ ...state, levels, history }, null, 2)], { type: 'application/json' }));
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
  if (f.size > 5e6) throw Error('Záloha je příliš velká.');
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
  if (!Object.keys(next).length) throw Error('Záloha neobsahuje seznamy.');
  state = next;
  selected = null;
  await save();
  msg('Importováno pouze pro porovnání. Pro změny načti živá data.', 'info');
  $('import').value = '';
});

$('savelevels').onclick = () => run(async () => {
  let parsed;
  try {
    parsed = JSON.parse($('levels').value);
  } catch {
    throw Error('Neplatný formát JSON v cenových hladinách.');
  }
  levels = C.validateLevels(parsed);
  selected = null;
  await save();
  msg('Cenové hladiny uloženy.', 'ok');
});

$('resetlevels').onclick = () => {
  $('levels').value = JSON.stringify(C.levels, null, 2);
  msg('Výchozí hodnoty vloženy do editoru. Pro uložení klikni na Uložit hladiny.', 'info');
};

$('clear').onclick = () => run(async () => {
  if (!await confirmOperation({
    title: 'Vymazat lokální data?',
    detail: 'Odstraní se načtené seznamy, historie a lokální zálohy. Cenové hladiny se vrátí na výchozí hodnoty.',
    note: 'Dárky v e-shopech ani dříve exportované soubory se nezmění. Tuto operaci nelze vrátit bez vlastní zálohy.',
    accept: 'Vymazat data',
    danger: true
  })) return;

  await chrome.storage.local.remove('giftSyncV1');
  state = {};
  history = [];
  levels = { ...C.levels };
  selected = null;
  $('levels').value = JSON.stringify(levels, null, 2);
  await save();
  msg('Lokální data odstraněna.', 'ok');
});

$('direction').onchange = () => { selected = null; render(); };
$('search').oninput = render;
for (const b of document.querySelectorAll('nav button')) b.onclick = () => view(b.dataset.view);

const manifestVer = chrome.runtime?.getManifest?.().version;
if (manifestVer) $('app-version').textContent = manifestVer;

chrome.storage.local.get(['giftSyncV2', 'giftSyncV1']).then(x => {
  const v = x.giftSyncV2;
  if (v) {
    state = v.state || {};
    levels = C.validateLevels(v.levels || C.levels);
    history = v.history || [];
  } else if (x.giftSyncV1) {
    for (const side of ['cz', 'sk']) {
      if (x.giftSyncV1[side]) state[side] = C.validateSnapshot(x.giftSyncV1[side]);
    }
  }
  $('levels').value = JSON.stringify(levels, null, 2);
  ready = true;
  render();
}).catch(e => {
  ready = true;
  msg(e.message, 'error');
  render();
});
