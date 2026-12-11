/* Beerworx — motor de roteirização (VRPTW) da prova de conceito.
   Interface única:  BW.solveAll({data, params})  ->  {baseline, opt, conv}
   Entrada: clientes + parâmetros. Saída: rotas + métricas.
   Na fase Python/OR-Tools só este motor é trocado; dados, parâmetros e saída ficam iguais. */
var BW = (function () {
  'use strict';

  /* ---------- utilidades ---------- */
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function gauss(r) { let u = 0; while (!u) u = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()); }
  function hav(a, b) {
    const R = 6371, k = Math.PI / 180;
    const dLa = (b.lat - a.lat) * k, dLo = (b.lng - a.lng) * k;
    const s = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * k) * Math.cos(b.lat * k) * Math.sin(dLo / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(s));
  }

  /* ---------- dados sintéticos ---------- */
  const BASE = { name: 'Beer Worx Inc.', addr: 'Unit 6, 1259 Highfield Crescent SE, Calgary', lat: 51.0141, lng: -114.0372 };
  const DT = { lat: 51.0447, lng: -114.0719 };
  // [lat, lng, sigma, quantidade, cidade]
  const CLUSTERS = [
    [51.044, -114.071, .006, 15, 'Calgary'], [51.038, -114.092, .005, 6, 'Calgary'], [51.054, -114.100, .007, 6, 'Calgary'],
    [51.088, -114.140, .012, 8, 'Calgary'], [51.128, -114.200, .010, 5, 'Calgary'], [51.130, -114.065, .012, 5, 'Calgary'],
    [51.080, -113.980, .012, 8, 'Calgary'], [51.002, -114.112, .011, 9, 'Calgary'], [50.950, -114.095, .011, 6, 'Calgary'],
    [50.982, -114.035, .009, 6, 'Calgary'], [50.922, -114.035, .011, 7, 'Calgary'], [50.885, -113.955, .008, 4, 'Calgary'],
    [51.2927, -114.0134, .012, 4, 'Airdrie'], [51.1894, -114.4677, .008, 3, 'Cochrane'], [51.0507, -113.8225, .008, 3, 'Chestermere'],
    [50.7267, -113.9749, .008, 3, 'Okotoks'], [51.0378, -113.4004, .006, 2, 'Strathmore']
  ];
  const ADJ = ['Copper', 'Prairie', 'Chinook', 'Iron', 'Red Deer', 'Northern', 'Foothills', 'Golden', 'Wild Rose', 'Stone', 'Silver', 'Blackfoot', 'Maple', 'Elbow', 'Twin', 'Lucky', 'Old', 'Crooked', 'Hidden', 'Big Sky', 'Bow', 'Coyote', 'Ember', 'Granite', 'Badlands'];
  const NOUN = ['Tap', 'Barrel', 'Kettle', 'Antler', 'Bison', 'Lantern', 'Anchor', 'Saddle', 'Fox', 'Mule', 'Pint', 'Grain', 'Bridge', 'Spur', 'Ridge', 'Owl', 'Hound', 'Elk', 'Crow', 'Pike'];
  const TYPES = [
    { t: 'Pub', w: .28, suf: ['Pub', 'Taphouse', 'Alehouse'], taps: r => 6 + Math.floor(r ** 2.2 * 34) },
    { t: 'Bar', w: .15, suf: ['Bar', 'Lounge', 'Saloon'], taps: r => 4 + Math.floor(r ** 2 * 20) },
    { t: 'Restaurante', w: .32, suf: ['Kitchen', 'Grill', 'Bistro', 'Eatery'], taps: r => 2 + Math.floor(r ** 1.8 * 12) },
    { t: 'Escritório', w: .15, suf: ['Offices', 'Tower', 'Studio'], taps: r => 1 + Math.floor(r * 5) },
    { t: 'Residência', w: .10, suf: [], taps: r => 1 + Math.floor(r * 2.5) }
  ];
  const SURN = ['Hartley', 'Okafor', 'Lindqvist', 'Moreau', 'Kowalczyk', 'Brennan', 'Tanaka', 'Delacroix', 'Abernathy', 'Varga'];
  const STREETS = {
    NW: ['Kensington Rd NW', 'Crowchild Tr NW', 'Northland Dr NW', '16 Ave NW', 'Crowfoot Way NW', 'Country Hills Blvd NW'],
    NE: ['36 St NE', 'Edmonton Tr NE', 'Centre St N', 'Sunridge Way NE', 'McKnight Blvd NE'],
    SW: ['17 Ave SW', '4 St SW', 'Macleod Tr SW', 'Richmond Rd SW', '33 Ave SW', 'Southland Dr SW'],
    SE: ['Ogden Rd SE', 'Quarry Park Rd SE', 'Macleod Tr SE', 'Seton Blvd SE', '9 Ave SE', 'Bow Bottom Tr SE'],
    Centro: ['Stephen Ave SW', '1 St SW', '11 Ave SW', '10 Ave SW', '4 Ave SW', 'Centre St S'],
    Fora: ['Main St', 'Railway Ave', '1 Ave', 'Centre Ave', 'Market Blvd']
  };
  function quadrant(p) {
    if (hav(p, DT) < 2.4) return 'Centro';
    return (p.lat >= 51.05 ? 'N' : 'S') + (p.lng >= -114.063 ? 'E' : 'W');
  }
  function generate(seed) {
    const r = rng(seed || 7), used = new Set(), clients = [];
    const pick = a => a[Math.floor(r() * a.length)];
    let id = 1;
    for (const [la, lo, sg, cnt, city] of CLUSTERS) {
      for (let i = 0; i < cnt; i++) {
        const p = { lat: la + gauss(r) * sg, lng: lo + gauss(r) * sg * 1.5 };
        let x = r(), ty = TYPES[0];
        for (const T of TYPES) { if (x < T.w) { ty = T; break; } x -= T.w; }
        const taps = ty.taps(r());
        let name;
        do {
          name = ty.t === 'Residência' ? 'Residência ' + pick(SURN) + ' ' + (1 + Math.floor(r() * 90))
            : (r() < .5 ? 'The ' : '') + pick(ADJ) + ' ' + pick(NOUN) + ' ' + pick(ty.suf);
        } while (used.has(name));
        used.add(name);
        const q = city === 'Calgary' ? quadrant(p) : 'Fora';
        const region = city === 'Calgary' ? q : (city === 'Strathmore' ? 'Chestermere' : city);
        let win;
        if (ty.t === 'Pub' || ty.t === 'Bar') win = r() < .6 ? [600, 840] : [540, 720];
        else if (ty.t === 'Restaurante') win = r() < .55 ? [540, 690] : [810, 930];
        else if (ty.t === 'Escritório') win = [480, 900];
        else win = r() < .5 ? [540, 720] : [780, 900];
        const pk = ty.t === 'Residência' ? 0 : taps >= 16 ? .72 : taps >= 8 ? .3 : .06;
        const key = r() < pk;
        clients.push({
          id: id++, name, type: ty.t, city, region, lat: +p.lat.toFixed(5), lng: +p.lng.toFixed(5), taps, key, win,
          freq: taps >= 24 ? 2 : 1,
          addr: (100 + Math.floor(r() * 9800)) + ' ' + pick(STREETS[q] || STREETS.Fora) + (city === 'Calgary' ? '' : ', ' + city)
        });
      }
    }
    return { base: BASE, clients, seed };
  }

  /* ---------- montagem do problema ---------- */
  function build(data, P) {
    const nodes = [data.base].concat(data.clients), n = nodes.length;
    const D = new Float64Array(n * n), T = new Float64Array(n * n), DB = new Float64Array(n);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const d = hav(nodes[i], nodes[j]) * P.roadFactor;
      D[i * n + j] = d;
      T[i * n + j] = d <= 8 ? d / P.vUrban * 60 : 8 / P.vUrban * 60 + (d - 8) / P.vHwy * 60;
    }
    const A = new Float64Array(n), B = new Float64Array(n), S = new Float64Array(n), maxDay = new Int32Array(n);
    for (let i = 1; i < n; i++) {
      const c = nodes[i];
      DB[i] = D[i];
      S[i] = P.svcBase + P.svcPerTap * c.taps;
      maxDay[i] = 99;
      let a = c.win[0], b = c.win[1];
      if (c.key && P.keyMode !== 'normal') { a = 0; b = 1440; if (P.keyMode === 'early') maxDay[i] = P.keyDays; }
      A[i] = a; B[i] = b;
    }
    const slots = [];
    for (let d = 1; d <= P.days; d++) P.techs.forEach((t, ti) => {
      if (t.on && t.days[d - 1] !== false) slots.push({ tech: ti, day: d, start: t.start, end: t.end });
    });
    // vizinhos por proximidade (para remoção radial)
    const nb = [];
    for (let i = 1; i < n; i++) {
      const arr = []; for (let j = 1; j < n; j++) if (j !== i) arr.push(j);
      arr.sort((x, y) => D[i * n + x] - D[i * n + y]); nb[i] = arr;
    }
    return { nodes, n, D, T, DB, A, B, S, maxDay, slots, nb, P };
  }

  /* ---------- avaliação de rota ---------- */
  // custo de uma rota com inserção virtual do cliente ins na posição pos (ins<0: sem inserção)
  function cost(pb, seq, s, ins, pos, conv) {
    const len = seq.length + (ins > 0 ? 1 : 0);
    if (!len) return 0;
    const { n, D, T, A, B, S, DB, P } = pb;
    const at = i => ins > 0 ? (i < pos ? seq[i] : i === pos ? ins : seq[i - 1]) : seq[i];
    const f = at(0);
    let t = Math.max(s.start, A[f] - T[f]), prev = 0, km = 0, tr = 0, w = 0, late = 0, up = 0;
    for (let i = 0; i < len; i++) {
      const c = at(i), k = prev * n + c;
      km += D[k]; tr += T[k]; t += T[k];
      if (t < A[c]) { w += A[c] - t; t = A[c]; }
      if (t > B[c] + 1e-9) { if (P.hardWin) return Infinity; late += t - B[c]; }
      if (conv && prev) { const u = DB[c] - DB[prev] - 1.5; if (u > 0) up += u; }
      t += S[c]; prev = c;
    }
    if (P.returnBase) { km += D[prev * n]; tr += T[prev * n]; t += T[prev * n]; }
    if (t + P.pause > s.end + 1e-9) return Infinity;
    return km * P.costKm + (tr + w * .5) / 60 * P.hourCost + late * P.latePen + up * P.costKm * 4 + 12;
  }
  function detail(pb, seq, s) {
    const { n, D, T, A, B, S } = pb, P = pb.P;
    const out = { stops: [], km: 0, travel: 0, wait: 0, late: 0, depart: 0, end: 0 };
    if (!seq.length) return out;
    let t = Math.max(s.start, A[seq[0]] - T[seq[0]]), prev = 0;
    out.depart = t;
    for (const c of seq) {
      const k = prev * n + c; out.km += D[k]; out.travel += T[k]; t += T[k];
      const arr = t; let w = 0, l = 0;
      if (t < A[c]) { w = A[c] - t; t = A[c]; }
      if (t > B[c]) l = t - B[c];
      out.wait += w; out.late += l;
      out.stops.push({ c, arr, start: t, end: t + S[c], wait: w, late: l, leg: D[k] });
      t += S[c]; prev = c;
    }
    if (P.returnBase) { out.km += D[prev * n]; out.travel += T[prev * n]; t += T[prev * n]; out.back = D[prev * n]; }
    out.end = t;
    return out;
  }
  const penalty = (pb, c) => 600 + pb.nodes[c].taps * 90 * pb.P.prioW;
  const allowed = (pb, c, s) => s.day <= pb.maxDay[c];

  /* ---------- método otimizado: inserção + busca local (ruin & recreate) ---------- */
  function insertAll(pb, routes, costs, list, conv, r, noise) {
    const un = [];
    for (const c of list) {
      let best = Infinity, br = -1, bp = -1, emptyKey = '';
      const seen = new Set();
      for (let ri = 0; ri < pb.slots.length; ri++) {
        const s = pb.slots[ri]; if (!allowed(pb, c, s)) continue;
        const seq = routes[ri];
        if (!seq.length) { emptyKey = s.start + '|' + s.end + '|' + s.day; if (seen.has(emptyKey)) continue; seen.add(emptyKey); }
        for (let p = 0; p <= seq.length; p++) {
          let v = cost(pb, seq, s, c, p, conv);
          if (v === Infinity) continue;
          v -= costs[ri];
          if (noise) v *= 1 + (r() - .5) * noise;
          if (v < best) { best = v; br = ri; bp = p; }
        }
      }
      if (br < 0) { un.push(c); continue; }
      routes[br].splice(bp, 0, c);
      costs[br] = cost(pb, routes[br], pb.slots[br], -1, 0, conv);
    }
    return un;
  }
  function total(pb, costs, un) { let v = 0; for (const x of costs) v += x; for (const c of un) v += penalty(pb, c); return v; }

  function optimize(pb, conv, iters, seed) {
    const r = rng(seed), m = pb.slots.length, N = pb.n - 1;
    let routes = Array.from({ length: m }, () => []), costs = new Float64Array(m);
    const all = []; for (let i = 1; i <= N; i++) all.push(i);
    const { A, B, DB, nodes } = pb;
    const sorters = [
      (x, y) => (B[x] - A[x]) - (B[y] - A[y]) || nodes[y].taps - nodes[x].taps,
      (x, y) => nodes[y].taps - nodes[x].taps,
      (x, y) => DB[y] - DB[x],
      null
    ];
    let un = insertAll(pb, routes, costs, all.slice().sort(sorters[0]), conv, r, 0);
    let cur = total(pb, costs, un);
    let best = { routes: routes.map(a => a.slice()), un: un.slice(), v: cur };
    const T0 = cur * .004;
    for (let it = 0; it < iters; it++) {
      const nr = routes.map(a => a.slice()), nc = Float64Array.from(costs);
      const removed = new Set(un), touched = new Set();
      const where = new Int32Array(pb.n).fill(-1);
      nr.forEach((s, ri) => s.forEach(c => where[c] = ri));
      const mode = r();
      if (mode < .62) {
        const c0 = 1 + Math.floor(r() * N), k = 3 + Math.floor(r() * 14);
        const cand = [c0].concat(pb.nb[c0]);
        for (let i = 0; i < cand.length && removed.size - un.length < k; i++) if (where[cand[i]] >= 0) removed.add(cand[i]);
      } else if (mode < .82) {
        const used = []; nr.forEach((s, ri) => s.length && used.push(ri));
        const nR = 1 + (r() < .3 ? 1 : 0);
        for (let q = 0; q < nR && used.length; q++) { const ri = used.splice(Math.floor(r() * used.length), 1)[0]; nr[ri].forEach(c => removed.add(c)); }
      } else {
        const k = 3 + Math.floor(r() * 10);
        for (let q = 0; q < k; q++) { const c = 1 + Math.floor(r() * N); if (where[c] >= 0) removed.add(c); }
      }
      for (const c of removed) { const ri = where[c]; if (ri >= 0) { touched.add(ri); } }
      for (const ri of touched) { nr[ri] = nr[ri].filter(c => !removed.has(c)); nc[ri] = cost(pb, nr[ri], pb.slots[ri], -1, 0, conv); }
      const list = Array.from(removed);
      const so = sorters[Math.floor(r() * sorters.length)];
      if (so) list.sort(so); else for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
      const nu = insertAll(pb, nr, nc, list, conv, r, r() < .5 ? .15 : 0);
      const v = total(pb, nc, nu);
      const temp = T0 * (1 - it / iters);
      if (v < cur - 1e-9 || (temp > 0 && r() < Math.exp((cur - v) / temp))) {
        routes = nr; costs = nc; un = nu; cur = v;
        if (v < best.v - 1e-9) best = { routes: routes.map(a => a.slice()), un: un.slice(), v };
      }
    }
    // polimento final: 2-opt dentro de cada rota
    best.routes.forEach((seq, ri) => {
      const s = pb.slots[ri]; let c0 = cost(pb, seq, s, -1, 0, conv), imp = true;
      while (imp) {
        imp = false;
        for (let i = 0; i < seq.length - 1; i++) for (let j = i + 1; j < seq.length; j++) {
          const t = seq.slice(0, i).concat(seq.slice(i, j + 1).reverse(), seq.slice(j + 1));
          const v = cost(pb, t, s, -1, 0, conv);
          if (v < c0 - 1e-9) { seq.splice(0, seq.length, ...t); c0 = v; imp = true; }
        }
      }
    });
    return best;
  }

  /* ---------- simulação do método atual ---------- */
  function baseline(pb, order) {
    const P = pb.P, nodes = pb.nodes, m = pb.slots.length;
    const routes = Array.from({ length: m }, () => []);
    const rem = new Set(); for (let i = 1; i < pb.n; i++) rem.add(i);
    const regs = {}; for (let i = 1; i < pb.n; i++) (regs[nodes[i].region] = regs[nodes[i].region] || []).push(i);
    const cen = {}; for (const k in regs) { let la = 0, lo = 0; regs[k].forEach(c => { la += nodes[c].lat; lo += nodes[c].lng; }); cen[k] = { lat: la / regs[k].length, lng: lo / regs[k].length }; }
    const dayRegs = {};
    const fits = (seq, s) => cost(pb, seq, s, -1, 0, false) < Infinity;
    const fill = (ri, pool) => {
      const s = pb.slots[ri], seq = routes[ri];
      let cand = pool.filter(c => rem.has(c) && allowed(pb, c, s)).sort((x, y) => nodes[y].taps - nodes[x].taps);
      if (order === 'size') {
        for (const c of cand) { seq.push(c); if (fits(seq, s)) rem.delete(c); else seq.pop(); }
      } else {
        // maior primeiro, depois a mais próxima viável da última parada
        while (cand.length) {
          const last = seq.length ? seq[seq.length - 1] : -1;
          if (last > 0) cand.sort((x, y) => pb.D[last * pb.n + x] - pb.D[last * pb.n + y]);
          let ok = false;
          for (let i = 0; i < cand.length; i++) {
            seq.push(cand[i]);
            if (fits(seq, s)) { rem.delete(cand[i]); cand.splice(i, 1); ok = true; break; }
            seq.pop();
          }
          if (!ok) break;
        }
      }
    };
    pb.slots.forEach((s, ri) => {
      // antecipar: nos primeiros dias só contas com chave; acabadas as chaves, volta ao normal
      const early = P.keyMode === 'early' && s.day <= P.keyDays && Array.from(rem).some(c => nodes[c].key);
      const ok = c => rem.has(c) && allowed(pb, c, s) && (!early || nodes[c].key);
      const used = dayRegs[s.day] = dayRegs[s.day] || new Set();
      let bestR = null, bv = 0, anyR = null, av = 0;
      for (const k in regs) {
        const v = regs[k].filter(ok).reduce((a, c) => a + nodes[c].taps, 0);
        if (v > av) { av = v; anyR = k; }
        if (!used.has(k) && v > bv) { bv = v; bestR = k; }
      }
      const reg = bestR || anyR; if (!reg) return;
      used.add(reg);
      fill(ri, regs[reg].filter(ok));
      // transbordo: com sobra de jornada, segue para a região vizinha mais próxima
      if (routes[ri].length) {
        const last = nodes[routes[ri][routes[ri].length - 1]];
        const near = Object.keys(regs).filter(k => k !== reg && regs[k].some(ok)).sort((a, b) => hav(last, cen[a]) - hav(last, cen[b]))[0];
        if (near) fill(ri, regs[near].filter(ok));
      }
    });
    return { routes, un: Array.from(rem) };
  }

  /* ---------- relatório ---------- */
  function report(pb, sol) {
    const P = pb.P, nodes = pb.nodes;
    const R = [];
    let km = 0, travel = 0, svc = 0, wait = 0, late = 0, used = 0, served = 0, taps = 0;
    sol.routes.forEach((seq, ri) => {
      if (!seq.length) return;
      const s = pb.slots[ri], d = detail(pb, seq, s);
      used++; km += d.km; travel += d.travel; wait += d.wait; late += d.late;
      seq.forEach(c => { svc += pb.S[c]; served++; taps += nodes[c].taps; });
      R.push({ tech: s.tech, day: s.day, start: s.start, end: s.end, depart: d.depart, finish: d.end, km: d.km, travel: d.travel, wait: d.wait, late: d.late, back: d.back || 0,
        stops: d.stops.map(x => ({ id: nodes[x.c].id, arr: x.arr, start: x.start, end: x.end, wait: x.wait, late: x.late, leg: x.leg })) });
    });
    const un = sol.un.map(c => ({ id: nodes[c].id, reason: reason(pb, c) }));
    const fuelL = km * P.lPer100 / 100;
    return { routes: R, unserved: un, m: { km, fuel: fuelL * P.fuelPrice, fuelL, travelH: travel / 60, svcH: svc / 60, waitH: wait / 60, lateMin: late, used, served, taps, perDay: used ? served / used : 0, kmPerAcc: served ? km / served : 0 } };
  }
  function reason(pb, c) {
    const slots = pb.slots.filter(s => allowed(pb, c, s));
    if (!slots.length) return 'nenhum técnico disponível nos dias permitidos';
    if (!slots.some(s => cost(pb, [c], s, -1, 0, false) < Infinity)) return 'janela de horário incompatível com a jornada';
    return 'jornadas cheias — ficou de fora por ter menor valor (torneiras)';
  }

  function solveAll(input) {
    const P = input.params, t0 = Date.now();
    P.costKm = P.lPer100 / 100 * P.fuelPrice;
    const pb = build(input.data, P);
    const base = baseline(pb, P.baseOrder);
    const opt = optimize(pb, false, P.iters, 101);
    const conv = optimize(pb, true, Math.round(P.iters * .6), 202);
    return { baseline: report(pb, base), opt: report(pb, opt), conv: report(pb, conv), slots: pb.slots.length, ms: Date.now() - t0 };
  }

  return { generate, solveAll, BASE };
})();
if (typeof module !== 'undefined') module.exports = BW;
if (typeof self !== 'undefined' && typeof importScripts === 'function') {
  self.onmessage = e => { const res = BW.solveAll(e.data); res.req = e.data.req; self.postMessage(res); };
}
