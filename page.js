// Executed only in the user-selected administration tab; no network calls.
function giftPage(mode, payload) {
  try {
    const DEFAULT_HOSTS = {
      cz: ['www.depilujeme.cz', 'depilujeme.cz'],
      sk: ['www.kozmetickyobchod.sk', 'kozmetickyobchod.sk']
    };

    const normalizeHost = h => String(h || '').trim().toLowerCase().replace(/^www\./, '');

    function resolveSide(hostname, cfg) {
      const bare = normalizeHost(hostname);
      const czHosts = (cfg?.cz?.length ? cfg.cz : DEFAULT_HOSTS.cz).map(normalizeHost);
      const skHosts = (cfg?.sk?.length ? cfg.sk : DEFAULT_HOSTS.sk).map(normalizeHost);
      if (czHosts.includes(bare)) return 'cz';
      if (skHosts.includes(bare)) return 'sk';
      return null;
    }

    function parsePriceCell(p) {
      // Match numeric amount adjacent to a currency symbol/code, never digits from VAT %.
      const currencyPattern =
        '(?:([0-9]+(?:[\\s\\u00a0\\u202f][0-9]{3})*(?:[.,][0-9]+)?|[0-9]+(?:\\.[0-9]{3})+,[0-9]+)\\s*(Kč|CZK|€|EUR|PLN|zł|HUF|Ft|USD|\\$|GBP|£|CHF|RON)(?![A-Za-zÀ-ž])|(€|EUR|CZK|PLN|HUF|USD|\\$|GBP|£|CHF|RON)\\s*([0-9]+(?:[\\s\\u00a0\\u202f][0-9]{3})*(?:[.,][0-9]+)?|[0-9]+(?:\\.[0-9]{3})+,[0-9]+))';
      const matches = [...p.matchAll(new RegExp(currencyPattern, 'gi'))];
      const m = matches.length === 1 ? matches[0] : null;
      const unit = m && (m[2] || m[3]);
      const raw = m && (m[1] || m[4]);

      let currency = null;
      if (unit) {
        const u = unit.toUpperCase();
        if (u === '€' || u === 'EUR') currency = 'EUR';
        else if (u === 'KČ' || u === 'CZK') currency = 'CZK';
        else if (u === 'ZŁ' || u === 'PLN') currency = 'PLN';
        else if (u === 'FT' || u === 'HUF') currency = 'HUF';
        else if (u === '$' || u === 'USD') currency = 'USD';
        else if (u === '£' || u === 'GBP') currency = 'GBP';
        else currency = u;
      }

      let amount = null;
      if (raw) {
        let cleaned = raw.replace(/[\s\u00a0\u202f]/g, '');
        // Handle dot-thousands + comma-decimal like "1.000,00"
        if (/^\d{1,3}(?:\.\d{3})+,\d+$/.test(cleaned)) {
          cleaned = cleaned.replace(/\./g, '').replace(',', '.');
        } else {
          cleaned = cleaned.replace(',', '.');
        }
        amount = Number(cleaned);
      }

      const vatYes = /včetně DPH|vrátane DPH|\bs DPH\b/i.test(p);
      const vatNo = /bez DPH/i.test(p);
      const reason = !m
        ? matches.length
          ? 'Více částek nebo měn v ceně objednávky.'
          : 'Částku a měnu nelze jednoznačně přečíst.'
        : !Number.isFinite(amount)
          ? 'Neplatná částka.'
          : vatYes === vatNo
            ? 'Nelze jednoznačně určit DPH.'
            : null;

      return { amount, currency, vat: vatYes, reason };
    }

    function findOrderTextNode(node) {
      if (!node || !node.childNodes) return null;
      for (const child of node.childNodes) {
        if (child.nodeType === 3) {
          if (/^\s*\d+\.?\s*$/.test(child.nodeValue || '')) return child;
        } else if (child.nodeType === 1 && child.tagName !== 'INPUT' && child.tagName !== 'SCRIPT') {
          const found = findOrderTextNode(child);
          if (found) return found;
        }
      }
      return null;
    }

    function captureCellState(cell) {
      const textNode = findOrderTextNode(cell);
      if (textNode) {
        return { kind: 'textNode', node: textNode, value: textNode.nodeValue };
      }
      if (!cell.children || cell.children.length === 0) {
        return { kind: 'textContent', cell, value: cell.textContent };
      }
      return { kind: 'noop' };
    }

    function applyCellOrder(cellState, index) {
      if (cellState.kind === 'textNode') {
        const hadDot = /\.\s*$/.test(cellState.value);
        cellState.node.nodeValue = hadDot ? `${index}.` : String(index);
      } else if (cellState.kind === 'textContent') {
        cellState.cell.textContent = `${index}.`;
      }
    }

    function restoreCellOrder(cellState) {
      if (cellState.kind === 'textNode') {
        cellState.node.nodeValue = cellState.value;
      } else if (cellState.kind === 'textContent') {
        cellState.cell.textContent = cellState.value;
      }
    }

    const host = location.hostname;
    if (location.protocol !== 'https:' || location.pathname !== '/admin/darky-k-objednavce/') {
      throw Error('Otevři správnou administraci dárků.');
    }

    const matchedSide = resolveSide(host, payload?.shops);
    const side = matchedSide || (mode === 'read' && ['cz', 'sk'].includes(payload?.assignSide) ? payload.assignSide : null);
    if (!side && !payload?.allowUnassigned) {
      throw Error('Otevři správnou administraci dárků.');
    }

    const table = document.querySelector('table[data-table="dnd"][data-draghandle=".move-tr"]');
    if (!table) throw Error('Tabulka dárků nenalezena.');

    const norm = s => s.trim().replace(/\s+/g, ' ');
    const limit = document.querySelector('[name="itemsPerPage"]');
    if (document.getElementById('gift-sync-preview')) {
      throw Error('Nejdřív ulož nebo zruš připravené pořadí a obnov stránku.');
    }

    const head = [...table.querySelectorAll('thead th')].map(t => norm(t.textContent));
    if (!['Pořadí', 'Poradie'].includes(head[0]) || head[2] !== 'Kód' || head[5] !== 'Cena objednávky') {
      throw Error('Neočekávaná struktura tabulky.');
    }
    if (!table.tBodies[0]) throw Error('Tělo tabulky nenalezeno.');

    const nodes = [...table.tBodies[0].rows].filter(
      r => !(r.cells.length === 1 && r.cells[0].colSpan > 1)
    );

    // Require 500 items & ascending order when rows exist (empty tables in Shoptet may omit pagination/sort controls).
    if (nodes.length > 0) {
      if (!limit || limit.value !== '500') {
        throw Error('Nastav 500 položek na stránce a načti znovu.');
      }
      if (!table.querySelector('thead th:first-child a.asc.active')) {
        throw Error('Seřaď tabulku vzestupně podle Pořadí.');
      }
    }

    if (
      nodes.length >= 500 ||
      (document.querySelector('.pagination__jumpForm') &&
        Number(document.querySelector('.pagination__jumpForm [name=from]')?.value || 1) > 1)
    ) {
      throw Error('Možné stránkování. Zápis zablokován.');
    }

    const rows = nodes.map(r => {
      const t = [...r.cells].map(c => norm(c.textContent));
      if (t.length !== 7) throw Error('Neznámý řádek tabulky.');
      const p = t[5];
      const parsed = parsePriceCell(p);
      const priority = Number(r.querySelector('[name="priority[]"]')?.value);
      const id = r.querySelector('[name="item[]"]')?.value;
      if (!t[2] || !Number.isInteger(priority) || priority < 1 || !id) {
        throw Error('Nerozpoznaný kód, ID nebo pořadí řádku ' + (t[2] || '(bez kódu)') + '.');
      }
      return {
        code: t[2],
        name: t[3],
        amount: parsed.amount,
        currency: parsed.currency,
        vat: parsed.vat,
        priority,
        id,
        ...(parsed.reason ? { reason: parsed.reason, rawPrice: p } : {})
      };
    });

    if (
      new Set(rows.map(r => r.id)).size !== rows.length ||
      new Set(rows.map(r => r.priority)).size !== rows.length
    ) {
      throw Error('Nejednoznačné ID nebo pořadí.');
    }
    if (rows.some((r, i) => i && r.priority < rows[i - 1].priority)) {
      throw Error('Pořadí tabulky není vzestupné.');
    }

    if (mode === 'read') {
      return { side, rows, time: new Date().toISOString(), host };
    }

    if (payload.side !== side) {
      throw Error('Nesprávný cílový e-shop.');
    }
    if (payload.host && normalizeHost(payload.host) !== normalizeHost(host)) {
      throw Error('Nesprávná doména cílového e-shopu.');
    }

    const fingerprint = r => JSON.stringify([r.id, r.code, r.amount, r.currency, r.vat, r.priority]);
    if (JSON.stringify(rows.map(fingerprint)) !== JSON.stringify(payload.expected.map(fingerprint))) {
      throw Error('Cílový seznam se změnil. Načti znovu oba e-shopy.');
    }

    if (mode === 'order') {
      const ids = payload.ids;
      if (
        !Array.isArray(ids) ||
        ids.length !== rows.length ||
        new Set(ids).size !== rows.length ||
        ids.some(id => !rows.some(r => r.id === id))
      ) {
        throw Error('Neplatný plán pořadí.');
      }

      const form = table.closest('form');
      const action = form?.getAttribute('action');
      const formUrl = form ? (action ? new URL(action, location.href) : new URL(location.href)) : null;
      if (
        !formUrl ||
        formUrl.origin !== location.origin ||
        formUrl.pathname !== '/admin/darky-k-objednavce/' ||
        !form.querySelector('[data-testid="buttonSaveAndStay"]')
      ) {
        throw Error('Formulář uložení nenalezen.');
      }
      if (document.querySelector('#main-modal-form')?.getBoundingClientRect().width) {
        throw Error('Nejdřív zavři dialog.');
      }
      if (document.getElementById('gift-sync-preview')) {
        throw Error('Náhled už je připraven. Obnov stránku pro nový plán.');
      }

      const other = data =>
        JSON.stringify([...data.entries()].filter(([k]) => !['item[]', 'priority[]'].includes(k)));
      const originalOther = other(new FormData(form));
      const map = new Map(rows.map((r, i) => [r.id, nodes[i]]));

      // Capture DOM state safely without destroying child elements in cells[0].
      const original = nodes.map(n => ({
        n,
        priorityInput: n.querySelector('[name="priority[]"]'),
        priority: n.querySelector('[name="priority[]"]').value,
        cellState: captureCellState(n.cells[0])
      }));

      const rollback = () => {
        original.forEach(({ n, priorityInput, priority, cellState }) => {
          table.tBodies[0].appendChild(n);
          if (priorityInput) priorityInput.value = priority;
          restoreCellOrder(cellState);
        });
      };

      const originalByNode = new Map(original.map(o => [o.n, o]));

      ids.forEach((id, i) => {
        const n = map.get(id);
        const orig = originalByNode.get(n);
        table.tBodies[0].appendChild(n);
        if (orig?.priorityInput) orig.priorityInput.value = String(i + 1);
        if (orig) applyCellOrder(orig.cellState, i + 1);
      });

      const fd = new FormData(form);
      const actualIds = fd.getAll('item[]');
      const actualPriorities = fd.getAll('priority[]');
      if (
        other(fd) !== originalOther ||
        JSON.stringify(actualIds) !== JSON.stringify(ids) ||
        actualPriorities.some((v, i) => v !== String(i + 1)) ||
        actualPriorities.length !== ids.length
      ) {
        rollback();
        throw Error('Kontrola ukládacího formuláře selhala. Pořadí vráceno.');
      }

      const banner = document.createElement('div');
      banner.id = 'gift-sync-preview';
      banner.setAttribute('role', 'region');
      banner.setAttribute('aria-label', 'Gift Sync - náhled pořadí');

      const shadow = banner.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = `
        :host{display:block;margin:16px 0 20px;font-family:inherit;color:#25364a}
        .panel{box-sizing:border-box;display:flex;align-items:center;justify-content:space-between;gap:20px;flex-wrap:wrap;background:#fff;border:1px solid #dce5eb;border-left:4px solid #00a9df;border-radius:8px;padding:18px 20px;box-shadow:0 2px 8px #18384b0a;font:14px/1.5 system-ui,sans-serif}
        .info{display:flex;align-items:flex-start;gap:13px;flex:1 1 350px;min-width:0}
        .symbol{flex:none;width:38px;height:38px;border-radius:9px;background:#e8f7fd;color:#007da8;display:grid;place-items:center;font-size:23px;font-weight:600}
        .eyebrow{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#637587;font-weight:700}
        .heading{font-size:17px;font-weight:650;margin:2px 0 4px;color:#213549}
        .detail{font-size:13px;color:#526476}
        .pending{display:inline-block;margin-top:8px;font-size:12px;color:#855a13;background:#fff5df;border-radius:4px;padding:3px 8px}
        .actions{display:flex;gap:9px;align-items:center;flex-wrap:wrap}
        button{appearance:none;box-sizing:border-box;border:1px solid #ccd8e1;border-radius:5px;padding:10px 15px;font:600 13px/1.4 system-ui,sans-serif;cursor:pointer;background:#fff;color:#405367;white-space:nowrap;transition:background .15s}
        button:hover{background:#f1f5f8}
        button:focus-visible{outline:2px solid #007da8;outline-offset:3px}
        .primary{background:#75ad2e;border-color:#75ad2e;color:#fff}
        .primary:hover{background:#639622}
        .note{font-size:12px;color:#687b8c;margin-top:7px}
      `;
      shadow.append(style);

      const panel = document.createElement('div');
      panel.className = 'panel';
      const info = document.createElement('div');
      info.className = 'info';
      const symbol = document.createElement('span');
      symbol.className = 'symbol';
      symbol.textContent = '↕';
      symbol.setAttribute('aria-hidden', 'true');

      const copy = document.createElement('div');
      const addText = (cls, txt) => {
        const el = document.createElement('div');
        el.className = cls;
        el.textContent = txt;
        copy.append(el);
        return el;
      };
      addText('eyebrow', 'Gift Sync · Kontrola pořadí');
      addText('heading', 'Pořadí připraveno k uložení');
      addText(
        'detail',
        `${ids.length} dárků · ${ids.filter((id, i) => id !== rows[i].id).length} změněných pozic`
      );
      addText('pending', 'Zatím neuloženo');
      addText('note', 'Zkontroluj seznam. Po uložení znovu načti tento e-shop v rozšíření.');
      info.append(symbol, copy);

      const actions = document.createElement('div');
      actions.className = 'actions';

      const undo = document.createElement('button');
      undo.type = 'button';
      undo.textContent = 'Zrušit změny';
      undo.addEventListener('click', () => {
        rollback();
        banner.remove();
      });

      const save = document.createElement('button');
      save.type = 'button';
      save.className = 'primary';
      save.textContent = 'Uložit pořadí';
      save.addEventListener('click', () => {
        const data = new FormData(form);
        if (
          other(data) !== originalOther ||
          JSON.stringify(data.getAll('item[]')) !== JSON.stringify(ids) ||
          JSON.stringify(data.getAll('priority[]')) !== JSON.stringify(ids.map((_, i) => String(i + 1)))
        ) {
          alert('Pořadí se mezitím změnilo. Obnov stránku.');
          return;
        }
        banner.remove();
        form.querySelector('[data-testid="buttonSaveAndStay"]').click();
      });

      actions.append(undo, save);
      panel.append(info, actions);
      shadow.append(panel);
      table.before(banner);
      if (typeof banner.scrollIntoView === 'function') {
        banner.scrollIntoView({ block: 'center' });
      }
      return 'Pořadí připraveno. Ulož ručně v Shoptetu a poté načti cílový e-shop.';
    }

    throw Error('Neznámá operace.');
  } catch (e) {
    return { giftError: e.message || String(e) };
  }
}

// Uses the native Shoptet form; never submits or selects an ambiguous product.
async function giftAction(mode, p) {
  try {
    const DEFAULT_HOSTS = {
      cz: ['www.depilujeme.cz', 'depilujeme.cz'],
      sk: ['www.kozmetickyobchod.sk', 'kozmetickyobchod.sk']
    };
    const normalizeHost = h => String(h || '').trim().toLowerCase().replace(/^www\./, '');
    const host = location.hostname;
    const bare = normalizeHost(host);
    const czHosts = (p.shops?.cz?.length ? p.shops.cz : DEFAULT_HOSTS.cz).map(normalizeHost);
    const skHosts = (p.shops?.sk?.length ? p.shops.sk : DEFAULT_HOSTS.sk).map(normalizeHost);
    const side = czHosts.includes(bare) ? 'cz' : skHosts.includes(bare) ? 'sk' : null;

    if (
      !side ||
      side !== p.side ||
      (p.host && normalizeHost(p.host) !== bare) ||
      location.protocol !== 'https:' ||
      location.pathname !== '/admin/darky-k-objednavce/'
    ) {
      throw Error('Nesprávný cílový e-shop.');
    }

    const table = document.querySelector('table[data-table="dnd"][data-draghandle=".move-tr"]');
    if (!table || document.querySelector('#gift-sync-preview')) {
      throw Error('Nejdřív dokonči předchozí operaci.');
    }

    const modal = () => document.querySelector('#main-modal-form');
    if (modal()?.getBoundingClientRect().width) {
      throw Error('Zavři otevřený formulář.');
    }

    const norm = s => s.trim().replace(/\s+/g, ' ');

    if (mode === 'remove') {
      const row = [...table.tBodies[0].rows].find(
        n => n.querySelector('[name="item[]"]')?.value === p.row.id
      );
      if (!row) throw Error('Položka ke smazání nebyla v tabulce nalezena.');
      const rowCode = row.cells?.[2] ? norm(row.cells[2].textContent) : '';
      if (p.row.code && rowCode && rowCode !== p.row.code) {
        throw Error('Kód položky se neshoduje s očekávaným záznamem. Načti e-shop znovu.');
      }
      const link = row.querySelector('a.delete-item[data-testid="buttonUniversalConfirm"]');
      if (!link || !link.dataset.confirm || link.dataset.values !== p.row.id) {
        throw Error('Nelze bezpečně určit položku ke smazání.');
      }
      const url = new URL(link.dataset.url, location.href);
      if (
        url.origin !== location.origin ||
        url.pathname !== location.pathname ||
        url.searchParams.get('action') !== 'delete' ||
        url.searchParams.get('id') !== p.row.id
      ) {
        throw Error('Neplatná adresa odstranění.');
      }
      link.click();
      return 'Otevřeno nativní potvrzení. Zkontroluj položku před smazáním.';
    }

    if (mode !== 'add') {
      throw Error('Neznámá operace.');
    }

    const r = p.row;
    if (!['EUR', 'CZK'].includes(r.currency) || !Number.isFinite(r.amount) || r.amount < 0) {
      throw Error('Neplatná částka nebo měna.');
    }

    const addButton = document.querySelector('[data-testid="buttonAddItem"]');
    if (!addButton) throw Error('Tlačítko pro přidání dárku nenalezeno.');
    addButton.click();

    let f;
    for (let i = 0; i < 60; i++) {
      f = modal();
      if (f?.getBoundingClientRect().width) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    if (!f?.getBoundingClientRect().width) {
      throw Error('Formulář Přidat se neotevřel.');
    }

    const form = f.tagName === 'FORM' ? f : f.querySelector('form') || f;
    const url = new URL(form.getAttribute('action') || '', location.href);
    if (url.origin !== location.origin || url.pathname !== '/admin/pridat-darek-objednavce/') {
      throw Error('Neočekávaný formulář.');
    }

    const cur = form.querySelector('[name=currencyId]');
    const price = form.querySelector('[name=orderPrice]');
    const vat = form.querySelector('[name=includingVat]');
    const input = form.querySelector('.token-input-input-token input');

    if (!price || !vat || !input || form.querySelector('[name=code]')?.value) {
      throw Error('Neočekávaná pole formuláře.');
    }

    // Handle both multi-currency (<select name="currencyId">) and single-currency shops (hidden/omitted).
    if (cur && cur.tagName === 'SELECT' && cur.options) {
      const opt = [...cur.options].find(o => {
        const t = o.textContent.trim().toUpperCase();
        return (
          t === r.currency ||
          (r.currency === 'CZK' && (t === 'KČ' || t.includes('CZK'))) ||
          (r.currency === 'EUR' && (t === '€' || t.includes('EUR')))
        );
      });
      if (!opt) throw Error(`Měna ${r.currency} není v tomto e-shopu dostupná.`);
      cur.value = opt.value;
      cur.dispatchEvent(new Event('change', { bubbles: true }));
    }

    price.value = String(r.amount);
    for (const type of ['input', 'change']) {
      price.dispatchEvent(new Event(type, { bubbles: true }));
    }
    if (vat.checked !== r.vat) vat.click();

    const lastChar = r.code.slice(-1);
    const charCode = lastChar ? lastChar.toUpperCase().charCodeAt(0) : 0;
    input.focus();
    input.value = r.code;
    input.dispatchEvent(
      new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        key: lastChar,
        keyCode: charCode,
        which: charCode
      })
    );
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent('keyup', {
        bubbles: true,
        cancelable: true,
        key: lastChar,
        keyCode: charCode,
        which: charCode
      })
    );

    return `Předvyplněno: ${r.code} / ${r.amount} ${r.currency}. Klikni na produkt v našeptávači a potvrď Přidat.`;
  } catch (e) {
    return { giftError: e.message || String(e) };
  }
}
