(function (root) {
  'use strict';

  const levels = {
    2000: 80,
    3000: 125,
    4000: 165,
    5000: 210,
    7000: 290,
    10000: 420,
    15000: 625,
    20000: 835
  };

  const MAX_SNAPSHOT_ROWS = 2000;

  const key = r => JSON.stringify([r.code, r.currency, r.amount, r.vat]);
  const sorted = rows => rows.slice().sort((a, b) => a.priority - b.priority);
  const signature = rows => JSON.stringify(sorted(rows).map(r => [r.id ?? null, r.priority, key(r)]));

  function validateLevels(l) {
    if (!l || typeof l !== 'object' || Array.isArray(l) || !Object.keys(l).length) {
      throw Error('Zadej alespoň jednu cenovou hladinu.');
    }
    const out = {};
    const seen = new Set();
    for (const [a, b] of Object.entries(l)) {
      if (
        !a.trim() ||
        !Number.isFinite(+a) ||
        +a < 0 ||
        typeof b !== 'number' ||
        !Number.isFinite(b) ||
        b < 0 ||
        seen.has(b) ||
        Object.hasOwn(out, +a)
      ) {
        throw Error('Cenové hladiny musí být nezáporné, číselné a jednoznačné.');
      }
      out[+a] = b;
      seen.add(b);
    }
    return out;
  }

  function plan(source, target, from, to, l = levels) {
    const invalid = r =>
      !!r.reason ||
      !['CZK', 'EUR'].includes(r.currency) ||
      !Number.isFinite(r.amount) ||
      r.amount < 0 ||
      typeof r.vat !== 'boolean';

    // Unknown currencies (currency === null) can affect either comparison;
    // known currencies (including 3rd currencies like PLN/USD) only affect their own route.
    const badSource = source.filter(r => invalid(r) && (!r.currency || r.currency === from));
    const badTarget = target.filter(r => invalid(r) && (!r.currency || r.currency === to));

    const a = sorted(source.filter(r => !invalid(r) && r.currency === from));
    const b = sorted(target.filter(r => !invalid(r) && r.currency === to));

    const map =
      from === to
        ? null
        : from === 'CZK'
          ? validateLevels(l)
          : Object.fromEntries(Object.entries(validateLevels(l)).map(([k, v]) => [v, +k]));

    // Detect duplicates in source so we never propose creating duplicates in target.
    const sourceCounts = new Map();
    for (const r of a) {
      const k = key(r);
      if (!sourceCounts.has(k)) sourceCounts.set(k, []);
      sourceCounts.get(k).push(r);
    }
    const sourceDuplicates = [...sourceCounts.values()].filter(g => g.length > 1);
    const sourceDupSet = new Set(sourceDuplicates.flatMap(g => g.slice(1)));

    const converted = a.map(r => ({
      ...r,
      originalAmount: r.amount,
      amount: map ? (Object.hasOwn(map, r.amount) ? map[r.amount] : null) : r.amount,
      currency: to,
      _sourceDup: sourceDupSet.has(r)
    }));

    const unknown = converted
      .filter(r => r.amount === null)
      .map(({ _sourceDup, ...r }) => ({
        ...r,
        unknownAmount: r.originalAmount,
        unknownFrom: from,
        reason: `Pro ${r.originalAmount} ${from} není nastavena převodní cenová hladina.`
      }));

    const dupSourceAmbiguous = converted
      .filter(r => r.amount !== null && r._sourceDup)
      .map(({ _sourceDup, ...r }) => ({
        ...r,
        reason: 'Duplicitní záznam ve zdroji. Nejprve odstraň duplicitu ve zdrojovém e-shopu.'
      }));

    const remain = b.slice();
    const pairs = [];
    const unmatched = [];

    for (const item of converted) {
      if (item.amount === null || item._sourceDup) continue;
      const { _sourceDup, ...r } = item;
      const i = remain.findIndex(t => key(t) === key(r));
      if (i < 0) {
        unmatched.push(r);
      } else {
        pairs.push({ source: r, target: remain.splice(i, 1)[0] });
      }
    }

    const ambiguous = [
      ...unknown,
      ...dupSourceAmbiguous,
      ...badSource.map(r => ({ ...r, reason: r.reason || 'Neplatný zdrojový záznam.' })),
      ...badTarget.map(r => ({ ...r, reason: r.reason || 'Neplatný cílový záznam.', targetSide: true }))
    ];
    const missing = [];
    const changed = [];

    for (const r of unmatched) {
      const candidates = remain.filter(t => t.code === r.code);
      const uncertain = [...unknown, ...dupSourceAmbiguous, ...badSource, ...badTarget].some(
        t => t.code === r.code
      );
      if (
        candidates.length === 1 &&
        unmatched.filter(t => t.code === r.code).length === 1 &&
        !uncertain
      ) {
        const t = candidates[0];
        changed.push({ source: r, target: t });
        remain.splice(remain.indexOf(t), 1);
      } else if (candidates.length || uncertain) {
        ambiguous.push({ ...r, reason: 'Nelze jednoznačně spárovat více záznamů stejného kódu.' });
      } else {
        missing.push(r);
      }
    }

    const extra = remain.filter(r => !ambiguous.some(t => t.code === r.code));

    const targetCounts = new Map();
    for (const r of b) {
      const k = key(r);
      if (!targetCounts.has(k)) targetCounts.set(k, []);
      targetCounts.get(k).push(r);
    }
    const duplicates = [...targetCounts.values()].filter(x => x.length > 1);

    const same =
      !ambiguous.length &&
      !duplicates.length &&
      !sourceDuplicates.length &&
      pairs.length === a.length &&
      pairs.length === b.length;

    return {
      a,
      b,
      pairs,
      missing,
      changed,
      extra,
      ambiguous,
      unknown,
      same,
      orderSame: same && converted.every((r, i) => key(r) === key(b[i])),
      desired: same ? pairs.map(p => p.target) : [],
      duplicates,
      sourceDuplicates
    };
  }

  function validateSnapshot(s) {
    if (!s || !Array.isArray(s.rows) || !Number.isFinite(Date.parse(s.time))) {
      throw Error('Neplatná záloha.');
    }
    if (s.rows.length > MAX_SNAPSHOT_ROWS) {
      throw Error(`Záloha obsahuje příliš mnoho záznamů (limit ${MAX_SNAPSHOT_ROWS}).`);
    }
    const invalidRow = s.rows.some(r => {
      if (!r || typeof r !== 'object') return true;
      const hasReason = typeof r.reason === 'string' && r.reason.length > 0;
      const validCur =
        (typeof r.currency === 'string' && /^[A-Z]{3}$/.test(r.currency)) ||
        (hasReason && r.currency === null);
      const validAmt =
        (typeof r.amount === 'number' && Number.isFinite(r.amount) && r.amount >= 0) ||
        (hasReason && r.amount === null);
      return (
        typeof r.code !== 'string' ||
        !r.code.trim() ||
        typeof r.name !== 'string' ||
        !validCur ||
        !validAmt ||
        typeof r.vat !== 'boolean' ||
        !Number.isInteger(r.priority) ||
        r.priority < 1
      );
    });
    if (invalidRow) {
      throw Error('Neplatný záznam zálohy.');
    }
    return {
      time: s.time,
      ...(typeof s.host === 'string' ? { host: s.host } : {}),
      rows: s.rows.map(({ code, name, currency, amount, vat, priority, reason, rawPrice }) => ({
        code,
        name,
        currency,
        amount,
        vat,
        priority,
        ...(typeof reason === 'string' ? { reason } : {}),
        ...(typeof rawPrice === 'string' ? { rawPrice } : {})
      })),
      imported: true
    };
  }

  function suggestLevel(amount, fromCurrency, l = levels) {
    const valid = validateLevels(l);
    const ratios = Object.entries(valid)
      .map(([c, e]) => [+c, e])
      .filter(([c, e]) => c > 0 && e > 0)
      .map(([c, e]) => c / e)
      .sort((a, b) => a - b);
    const mid = ratios.length ? ratios[Math.floor(ratios.length / 2)] : 24;
    if (fromCurrency === 'CZK') {
      let eur = Math.round(amount / mid / 5) * 5;
      if (amount > 0 && eur <= 0) eur = Math.max(1, Math.round(amount / mid));
      return { czk: amount, eur, ratio: mid };
    }
    let czk = Math.round((amount * mid) / 100) * 100;
    if (amount > 0 && czk <= 0) czk = Math.max(1, Math.round(amount * mid));
    return { czk, eur: amount, ratio: mid };
  }

  root.GiftCore = {
    levels,
    key,
    sorted,
    signature,
    plan,
    validateLevels,
    validateSnapshot,
    suggestLevel
  };

  if (typeof module !== 'undefined') {
    module.exports = root.GiftCore;
  }
})(globalThis);
