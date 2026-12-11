const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const C = require('../core.js');

const row = (code, amount, currency = 'CZK', priority = 1) => ({
  code,
  name: code,
  amount,
  currency,
  vat: true,
  priority,
  id: String(priority)
});

// 1-7: Core comparison scenarios
const base = [row('A', 2000), row('A', 80, 'EUR', 2)];
const sk = [row('A', 80, 'EUR')];

let r = C.plan([...base, row('NEW', 3000, 'CZK', 3)], base, 'CZK', 'EUR');
assert.equal(r.same, false);
assert.equal(r.missing[0].code, 'NEW');
assert.equal(r.missing[0].amount, 125);

assert.equal(C.plan(base, sk, 'EUR', 'EUR').same, true);

r = C.plan([...base, row('NEW', 3000, 'CZK', 3)], sk, 'CZK', 'EUR');
assert.equal(r.missing[0].code, 'NEW');

r = C.plan([...base, row('NEW', 3333, 'CZK', 3)], base, 'CZK', 'EUR');
assert.equal(r.same, false);
assert.equal(r.unknown.length, 1);
assert.equal(r.unknown[0].unknownAmount, 3333);
assert.equal(r.unknown[0].unknownFrom, 'CZK');
assert.match(r.ambiguous[0].reason, /3333/);

// Suggest reasonable level from median ratio of existing levels without auto-converting plan()
const sugEur = C.suggestLevel(25000, 'CZK');
assert.equal(sugEur.czk, 25000);
assert.equal(sugEur.eur, 1040);
const sugCzk = C.suggestLevel(1000, 'EUR');
assert.equal(sugCzk.eur, 1000);
assert.equal(sugCzk.czk, 24000);

r = C.plan([...base, { ...row('NEW', null, 'CZK', 3), reason: 'Neznámá cena', rawPrice: '???' }], base, 'CZK', 'EUR');
assert.equal(r.same, false);
assert.equal(r.ambiguous[0].reason, 'Neznámá cena');

r = C.plan(base, [...sk, { ...row('X', null, null, 2), reason: 'Neznámá měna' }], 'EUR', 'EUR');
assert.equal(r.same, false);
assert.equal(r.ambiguous[0].targetSide, true);

r = C.plan(
  [row('A', 2000), row('B', 3000, 'CZK', 2)],
  [row('A', 80, 'EUR'), row('B', 165, 'EUR', 2)],
  'CZK',
  'EUR'
);
assert.equal(r.changed.length, 1);
assert.equal(r.same, false);

// 8-9: P0 duplicate protection (source duplicate never proposed as missing; identical duplicates set same=false)
r = C.plan([row('A', 80, 'EUR', 1), row('A', 80, 'EUR', 2)], [row('A', 80, 'EUR', 1)], 'EUR', 'EUR');
assert.equal(r.same, false);
assert.equal(r.missing.length, 0);
assert.equal(r.sourceDuplicates.length, 1);
assert.ok(r.ambiguous.some(x => /Duplicitní záznam ve zdroji/.test(x.reason)));

r = C.plan(
  [row('A', 80, 'EUR', 1), row('A', 80, 'EUR', 2)],
  [row('A', 80, 'EUR', 1), row('A', 80, 'EUR', 2)],
  'EUR',
  'EUR'
);
assert.equal(r.same, false);
assert.equal(r.duplicates.length, 1);
assert.equal(r.sourceDuplicates.length, 1);

// 10: P1 3rd currency does not block CZK/EUR comparison
r = C.plan(
  [row('A', 80, 'EUR', 1)],
  [row('A', 80, 'EUR', 1), row('Z', 100, 'PLN', 2)],
  'EUR',
  'EUR'
);
assert.equal(r.same, true);
assert.equal(r.orderSame, true);

// Parser & page.js tests
const page = fs.readFileSync(path.join(__dirname, '../page.js'), 'utf8');

function parse(price) {
  const cells = ['1', '', 'KOD', 'Produkt', '', price, ''].map(textContent => ({ textContent }));
  const n = { cells, querySelector(q) { return { value: q.includes('priority') ? '1' : 'id1' }; } };
  const table = {
    tBodies: [{ rows: [n] }],
    querySelectorAll() {
      return ['Pořadí', '', 'Kód', '', '', 'Cena objednávky', ''].map(textContent => ({ textContent }));
    },
    querySelector() { return {}; }
  };
  const document = {
    querySelector(q) {
      if (q.startsWith('table')) return table;
      if (q === '[name="itemsPerPage"]') return { value: '500' };
      return null;
    },
    getElementById() { return null; }
  };
  const ctx = {
    document,
    location: { hostname: 'depilujeme.cz', protocol: 'https:', pathname: '/admin/darky-k-objednavce/' }
  };
  vm.createContext(ctx);
  vm.runInContext(page, ctx);
  const result = ctx.giftPage('read');
  assert.ok(!result.giftError, result.giftError);
  return result.rows[0];
}

let p = parse('2 000,00 Kč včetně DPH 21 %');
assert.equal(p.amount, 2000);
assert.equal(p.currency, 'CZK');
assert.equal(p.reason, undefined);

p = parse('125,00 € včetně DPH');
assert.equal(p.amount, 125);
assert.equal(p.currency, 'EUR');

p = parse('2 000 Kč s DPH');
assert.equal(p.amount, 2000);
assert.equal(p.currency, 'CZK');
assert.equal(p.vat, true);
assert.equal(p.reason, undefined);

p = parse('1.000,50 € vrátane DPH');
assert.equal(p.amount, 1000.5);
assert.equal(p.currency, 'EUR');
assert.equal(p.vat, true);
assert.equal(p.reason, undefined);

p = parse('100,00 PLN včetně DPH');
assert.equal(p.amount, 100);
assert.equal(p.currency, 'PLN');
assert.equal(p.vat, true);
assert.equal(p.reason, undefined);

p = parse('neznámá cena včetně DPH');
assert.ok(p.reason);
assert.equal(p.currency, null);

p = parse('2 000 Kč / 80 EUR včetně DPH');
assert.ok(p.reason);

p = parse('2 000 Kč');
assert.match(p.reason, /DPH/);

// Validation tests
assert.throws(() => C.validateLevels({ '': 80 }));
const snap = C.validateSnapshot({
  time: '2026-01-01T00:00:00.000Z',
  rows: [{ code: 'X', name: 'Prod', currency: null, amount: null, vat: false, priority: 1, reason: 'Neznámá cena' }]
});
assert.equal(snap.imported, true);
assert.equal(snap.rows[0].reason, 'Neznámá cena');
assert.throws(() =>
  C.validateSnapshot({
    time: '2026-01-01T00:00:00.000Z',
    rows: [{ code: 'X', name: 'Prod', currency: null, amount: null, vat: false, priority: 1 }]
  })
);
assert.throws(() =>
  C.validateSnapshot({
    time: '2026-01-01T00:00:00.000Z',
    rows: Array.from({ length: 2001 }, (_, i) => ({
      code: 'C' + i,
      name: 'N',
      currency: 'CZK',
      amount: 100,
      vat: true,
      priority: i + 1
    }))
  })
);

function parseHost(hostname, firstCol, price, emptyTable = false, payload = undefined, omitEmptyControls = false) {
  const cells = ['1', '', 'KOD', 'Produkt', '', price, ''].map(textContent => ({ textContent, colSpan: 1 }));
  const n = emptyTable
    ? { cells: [{ textContent: 'Žádné záznamy', colSpan: 7 }], querySelector() { return null; } }
    : { cells, querySelector(q) { return { value: q.includes('priority') ? '1' : 'id1' }; } };
  const table = {
    tBodies: [{ rows: [n] }],
    querySelectorAll() {
      return [firstCol, '', 'Kód', '', '', 'Cena objednávky', ''].map(textContent => ({ textContent }));
    },
    querySelector() { return omitEmptyControls ? null : {}; }
  };
  const document = {
    querySelector(q) {
      if (q.startsWith('table')) return table;
      if (q === '[name="itemsPerPage"]') return omitEmptyControls ? null : { value: '500' };
      return null;
    },
    getElementById() { return null; }
  };
  const ctx = {
    document,
    location: { hostname, protocol: 'https:', pathname: '/admin/darky-k-objednavce/' }
  };
  vm.createContext(ctx);
  vm.runInContext(page, ctx);
  return ctx.giftPage('read', payload);
}

let skRes = parseHost('kozmetickyobchod.sk', 'Poradie', 'EUR 125,00 vrátane DPH');
assert.ok(!skRes.giftError, skRes.giftError);
assert.equal(skRes.side, 'sk');
assert.equal(skRes.rows[0].amount, 125);
assert.equal(skRes.rows[0].currency, 'EUR');
assert.equal(skRes.rows[0].vat, true);

// Empty table both with and without pagination/sort controls
let emptyRes = parseHost('depilujeme.cz', 'Pořadí', '', true);
assert.ok(!emptyRes.giftError, emptyRes.giftError);
assert.equal(emptyRes.rows.length, 0);

let emptyNoControls = parseHost('depilujeme.cz', 'Pořadí', '', true, undefined, true);
assert.ok(!emptyNoControls.giftError, emptyNoControls.giftError);
assert.equal(emptyNoControls.rows.length, 0);

// Configurable Shoptet domains
let customRes = parseHost('mujeshop.cz', 'Pořadí', '2 000 Kč včetně DPH', false, {
  shops: { cz: ['mujeshop.cz'], sk: ['mujeshop.sk'] }
});
assert.ok(!customRes.giftError, customRes.giftError);
assert.equal(customRes.side, 'cz');

let assignedRes = parseHost('novyshop.sk', 'Poradie', '80 € vrátane DPH', false, {
  assignSide: 'sk'
});
assert.ok(!assignedRes.giftError, assignedRes.giftError);
assert.equal(assignedRes.side, 'sk');

let unknownHostRes = parseHost('cizishop.cz', 'Pořadí', '2 000 Kč včetně DPH');
assert.ok(unknownHostRes.giftError);

// P0 test: giftPage('order') preserves drag handle & hidden inputs inside cells[0] and rolls back cleanly
function testOrderNonDestructive() {
  const makeRow = (id, priority, code, price) => {
    const priorityInput = { nodeType: 1, tagName: 'INPUT', name: 'priority[]', value: String(priority) };
    const itemInput = { nodeType: 1, tagName: 'INPUT', name: 'item[]', value: id };
    const handle = { nodeType: 1, tagName: 'SPAN', className: 'move-tr', childNodes: [] };
    const textNode = { nodeType: 3, nodeValue: `${priority}.` };
    const cell0 = {
      childNodes: [handle, priorityInput, itemInput, textNode],
      children: [handle, priorityInput, itemInput],
      get textContent() { return textNode.nodeValue; },
      set textContent(_v) { throw new Error('P0 regression: cells[0].textContent must not be overwritten when child elements exist!'); }
    };
    const cells = [
      cell0,
      { textContent: '' },
      { textContent: code },
      { textContent: 'Produkt ' + code },
      { textContent: '' },
      { textContent: price },
      { textContent: '' }
    ];
    return {
      id,
      cells,
      priorityInput,
      itemInput,
      handle,
      textNode,
      querySelector(q) {
        if (q === '[name="priority[]"]') return priorityInput;
        if (q === '[name="item[]"]') return itemInput;
        return null;
      }
    };
  };

  const r1 = makeRow('101', 1, 'A', '80 € včetně DPH');
  const r2 = makeRow('102', 2, 'B', '125 € včetně DPH');
  const tbody = {
    rows: [r1, r2],
    appendChild(node) {
      const idx = this.rows.indexOf(node);
      if (idx >= 0) this.rows.splice(idx, 1);
      this.rows.push(node);
    }
  };

  let insertedBanner = null;
  const saveBtn = { clicked: false, click() { this.clicked = true; } };
  const form = {
    getAttribute() { return '/admin/darky-k-objednavce/'; },
    querySelector(q) { return q === '[data-testid="buttonSaveAndStay"]' ? saveBtn : null; }
  };
  const table = {
    tBodies: [tbody],
    closest(q) { return q === 'form' ? form : null; },
    before(el) { insertedBanner = el; },
    querySelectorAll() {
      return ['Pořadí', '', 'Kód', '', '', 'Cena objednávky', ''].map(textContent => ({ textContent }));
    },
    querySelector() { return {}; }
  };

  class MockFormData {
    constructor() {
      this._entries = [['csrf', 'tok']];
      for (const tr of tbody.rows) {
        this._entries.push(['item[]', tr.itemInput.value]);
        this._entries.push(['priority[]', tr.priorityInput.value]);
      }
    }
    entries() { return this._entries; }
    getAll(name) { return this._entries.filter(([k]) => k === name).map(([, v]) => v); }
  }

  const makeEl = tag => {
    const el = {
      tagName: tag.toUpperCase(),
      children: [],
      listeners: {},
      setAttribute() {},
      append(...nodes) { this.children.push(...nodes); },
      addEventListener(type, fn) { this.listeners[type] = fn; },
      attachShadow() {
        this.shadowRoot = makeEl('shadow');
        return this.shadowRoot;
      },
      remove() { insertedBanner = null; },
      scrollIntoView() {}
    };
    return el;
  };

  const document = {
    querySelector(q) {
      if (q.startsWith('table')) return table;
      if (q === '[name="itemsPerPage"]') return { value: '500' };
      return null;
    },
    getElementById() { return null; },
    createElement: makeEl
  };

  const ctx = {
    document,
    FormData: MockFormData,
    URL,
    location: {
      origin: 'https://depilujeme.cz',
      href: 'https://depilujeme.cz/admin/darky-k-objednavce/',
      hostname: 'depilujeme.cz',
      protocol: 'https:',
      pathname: '/admin/darky-k-objednavce/'
    }
  };
  vm.createContext(ctx);
  vm.runInContext(page, ctx);

  const readRes = ctx.giftPage('read');
  assert.ok(!readRes.giftError, readRes.giftError);

  const orderRes = ctx.giftPage('order', {
    side: 'cz',
    host: 'depilujeme.cz',
    expected: readRes.rows,
    ids: ['102', '101']
  });
  assert.equal(typeof orderRes, 'string', orderRes.giftError);
  assert.equal(tbody.rows[0].id, '102');
  assert.equal(tbody.rows[1].id, '101');
  assert.equal(r2.priorityInput.value, '1');
  assert.equal(r1.priorityInput.value, '2');
  assert.equal(r2.textNode.nodeValue, '1.');
  assert.equal(r1.textNode.nodeValue, '2.');
  assert.equal(r1.cells[0].children.length, 3, 'Child elements in cells[0] must stay intact');
  assert.ok(insertedBanner, 'Preview banner should be inserted');

  // Trigger undo button inside shadow DOM and verify clean rollback
  const panel = insertedBanner.shadowRoot.children[1];
  const actions = panel.children[1];
  const undoBtn = actions.children[0];
  undoBtn.listeners.click();
  assert.equal(tbody.rows[0].id, '101');
  assert.equal(tbody.rows[1].id, '102');
  assert.equal(r1.priorityInput.value, '1');
  assert.equal(r2.priorityInput.value, '2');
  assert.equal(r1.textNode.nodeValue, '1.');
  assert.equal(r2.textNode.nodeValue, '2.');
  assert.equal(insertedBanner, null);
}
testOrderNonDestructive();

// P1 test: giftAction('add') works on single-currency e-shop (hidden currencyId)
async function testSingleCurrencyAddAndRemoveGuard() {
  const events = [];
  const priceInput = { value: '', dispatchEvent(e) { events.push('price:' + e.type); } };
  const vatInput = { checked: false, click() { this.checked = !this.checked; } };
  const tokenInput = { value: '', focused: false, focus() { this.focused = true; }, dispatchEvent(e) { events.push('token:' + e.type); } };
  const hiddenCur = { tagName: 'INPUT', value: '2' }; // not a <select>!
  let modalOpen = false;
  const modalForm = {
    tagName: 'FORM',
    getBoundingClientRect() { return { width: modalOpen ? 500 : 0 }; },
    getAttribute() { return '/admin/pridat-darek-objednavce/'; },
    querySelector(q) {
      if (q === '[name=currencyId]') return hiddenCur;
      if (q === '[name=orderPrice]') return priceInput;
      if (q === '[name=includingVat]') return vatInput;
      if (q === '.token-input-input-token input') return tokenInput;
      return null;
    }
  };
  const tableRow = {
    cells: [{ textContent: '1' }, { textContent: '' }, { textContent: 'OTHER_CODE' }],
    querySelector(q) {
      if (q === '[name="item[]"]') return { value: '55' };
      return null;
    }
  };
  const document = {
    querySelector(q) {
      if (q.startsWith('table')) return { tBodies: [{ rows: [tableRow] }] };
      if (q === '#main-modal-form') return modalForm;
      if (q === '[data-testid="buttonAddItem"]') return { click() { modalOpen = true; } };
      return null;
    }
  };
  class MockEvent {
    constructor(type, opts = {}) {
      this.type = type;
      this.keyCode = opts.keyCode ?? 0;
      this.which = opts.which ?? 0;
    }
  }
  const tokenEvents = [];
  tokenInput.dispatchEvent = e => {
    events.push('token:' + e.type);
    tokenEvents.push(e);
  };
  const ctx = {
    document,
    URL,
    Event: MockEvent,
    KeyboardEvent: MockEvent,
    setTimeout,
    location: {
      origin: 'https://kozmetickyobchod.sk',
      href: 'https://kozmetickyobchod.sk/admin/darky-k-objednavce/',
      hostname: 'kozmetickyobchod.sk',
      protocol: 'https:',
      pathname: '/admin/darky-k-objednavce/'
    }
  };
  vm.createContext(ctx);
  vm.runInContext(page, ctx);

  const addRes = await ctx.giftAction('add', {
    side: 'sk',
    host: 'kozmetickyobchod.sk',
    row: { code: 'LE15039', amount: 125, currency: 'EUR', vat: true }
  });
  assert.equal(typeof addRes, 'string', addRes.giftError);
  assert.equal(priceInput.value, '125');
  assert.equal(vatInput.checked, true);
  assert.equal(tokenInput.value, 'LE15039');
  assert.equal(tokenInput.focused, true);
  assert.deepEqual(
    tokenEvents.map(e => [e.type, e.keyCode]),
    [['keydown', 57], ['input', 0], ['keyup', 57]]
  );

  modalOpen = false;
  const rmRes = await ctx.giftAction('remove', {
    side: 'sk',
    host: 'kozmetickyobchod.sk',
    row: { id: '55', code: 'EXPECTED_CODE' }
  });
  assert.ok(rmRes.giftError && /Kód položky se neshoduje/.test(rmRes.giftError));
}

testSingleCurrencyAddAndRemoveGuard().then(() => {
  console.log('OK: 26 regresních scénářů porovnání, validace, parseru, pořadí a akcí');
}).catch(err => {
  console.error(err);
  process.exit(1);
});
