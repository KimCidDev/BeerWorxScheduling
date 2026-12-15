/* Beerworx route planner — VRPTW engine (proof of concept).
   Single interface:  BWS.solve({accounts, techs, rules, params}) -> plan {routes, unserved, notDue, metrics}
   When the project moves to Python + OR-Tools, only this file is replaced: inputs and outputs stay the same. */
var BWS = (function () {
  'use strict';
  const BASE = { name: 'Beer Worx Inc.', addr: 'Unit 6, 1259 Highfield Crescent SE, Calgary', lat: 51.0141, lng: -114.0372 };
  const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hav(a, b) {
    const R = 6371, k = Math.PI / 180, dLa = (b.lat - a.lat) * k, dLo = (b.lng - a.lng) * k;
    const s = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * k) * Math.cos(b.lat * k) * Math.sin(dLo / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(s));
  }
  // dates as whole days since epoch (UTC), no time zones involved
  const dnum = s => { const [y, m, d] = String(s).split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 864e5); };
  const dstr = n => new Date(n * 864e5).toISOString().slice(0, 10);
  const wday = n => (new Date(n * 864e5).getUTCDay() + 6) % 7; // Mon = 0
  const tmin = s => { if (s === '' || s == null) return null; if (typeof s === 'number') return s; const [h, m] = String(s).split(':').map(Number); return h * 60 + (m || 0); };

  /* ---------- horizon and technician blocks ---------- */
  function horizon(P) {
    const a = dnum(P.from), b = dnum(P.to), days = [];
    const hol = new Set((P.holidays || []).map(dnum));
    for (let n = a; n <= b; n++) { const w = wday(n); if ((w < 5 || (w === 5 && P.sat)) && !hol.has(n)) days.push(n); }
    return days;
  }
  function blocks(techs, rules, days, P) {
    const out = [];
    days.forEach((dn, di) => {
      const w = wday(dn);
      techs.forEach((t, ti) => {
        if (!t.on) return;
        let st = tmin(t.start), en = tmin(t.end), off = false, endRule = Infinity, nightOk = (P.nightTechs || []).includes(t.name) && (P.nightDays || []).includes(w);
        const extra = [];
        for (const r of rules) {
          if (!r.on || r.tech !== t.name) continue;
          if (dn < dnum(r.from) || dn > dnum(r.to || r.from)) continue;
          if (r.days && r.days.length && !r.days.includes(w)) continue;
          if (r.type === 'off') off = true;
          else if (r.type === 'start_after') st = Math.max(st, tmin(r.start));
          else if (r.type === 'end_before') { en = Math.min(en, tmin(r.end || r.start)); endRule = Math.min(endRule, tmin(r.end || r.start)); }
          else if (r.type === 'night') nightOk = true;
          else if (r.type === 'extra') { let a = tmin(r.start), b = tmin(r.end); if (b <= a) b += 1440; extra.push([a, b]); }
        }
        // Night shift: starts at the night start (keyed accounts only until opening hours) and may continue into the day, up to the daily cap
        if (!off && P.nightMode === 'on' && nightOk) {
          const ns = tmin(P.nightStart), e = Math.min(ns + (P.maxDayH || 15) * 60, endRule);
          out.push({ tech: ti, day: di, date: dn, start: ns, end: e - (P.reserve || 0), night: false, hasNight: true, pause: P.pause });
        } else if (!off && en - st >= 60) out.push({ tech: ti, day: di, date: dn, start: st, end: en - (P.reserve || 0), night: false, pause: en - st > 300 ? P.pause : 0 });
        for (const [a, b] of extra) out.push({ tech: ti, day: di, date: dn, start: a, end: b, night: a >= 1080, pause: 0 });
      });
    });
    out.sort((a, b) => a.day - b.day || a.tech - b.tech || a.start - b.start);
    return out;
  }

  /* ---------- problem ---------- */
  function build(inp) {
    const P = inp.params, days = horizon(P), slots = blocks(inp.techs, inp.rules || [], days, P);
    const h0 = days[0], h1 = days[days.length - 1];
    const acc = inp.accounts, nodes = [BASE], notDue = [];
    const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'][new Date(h0 * 864e5).getUTCMonth()];
    for (const a of acc) {
      if (a.lat == null || a.lng == null) { notDue.push({ id: a.id, from: '', noLoc: true }); continue; }
      if (a.months && a.months.length && !a.months.includes(MON)) { notDue.push({ id: a.id, from: '', offMonth: true }); continue; }
      const last = dnum(a.last);
      const dueFrom = P.ignoreDue ? -1e9 : last + a.minGap, dueTo = P.ignoreDue ? 1e9 : last + a.maxGap;
      if (dueFrom > h1) { notDue.push({ id: a.id, from: dstr(dueFrom) }); continue; }
      nodes.push(Object.assign({}, a, { dueFrom, dueTo }));
    }
    const n = nodes.length;
    const D = new Float64Array(n * n), T = new Float64Array(n * n);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const d = hav(nodes[i], nodes[j]) * P.roadFactor;
      D[i * n + j] = d;
      T[i * n + j] = d <= 8 ? d / P.vUrban * 60 : 8 / P.vUrban * 60 + (d - 8) / P.vHwy * 60;
    }
    const A = new Float64Array(n), B = new Float64Array(n), S = new Float64Array(n), DB = new Float64Array(n), TG = new Float64Array(n);
    const dayOk = [];
    for (let i = 1; i < n; i++) {
      const c = nodes[i];
      DB[i] = D[i];
      TG[i] = P.ignoreDue ? -1 : dnum(c.last) + Math.round((c.minGap + c.maxGap) / 2); // ideal date: middle of the visit window
      S[i] = P.useRecorded && c.svc ? c.svc : P.svcBase + P.svcPerTap * (c.taps || 1);
      let lo = c.lo, hi = c.hi;
      if (c.keyed && P.keyMode === 'normal') {
        lo = tmin(c.recEarliest) ?? 360; hi = Math.max((tmin(c.recAvg) ?? lo) + 90, lo + 120);
      }
      A[i] = lo; B[i] = hi;
      const ok = new Uint8Array(days.length);
      days.forEach((dn, di) => {
        const wd = wday(dn), dom = new Date(dn * 864e5).getUTCDate();
        let v = dn >= c.dueFrom && (dn <= c.dueTo || c.dueTo < h0) && !(c.closed || []).includes(wd);
        if (v && c.only && c.only.length && !c.only.includes(wd)) v = false;              // e.g. "Mondays only"
        if (v && c.nth && !(wd === c.nth[1] && Math.floor((dom - 1) / 7) + 1 === c.nth[0])) v = false; // e.g. "1st Tuesday"
        if (v && c.keyed && P.keyMode === 'early' && di >= P.earlyDays) v = false;
        ok[di] = v ? 1 : 0;
      });
      dayOk[i] = ok;
    }
    const nb = [];
    for (let i = 1; i < n; i++) { const arr = []; for (let j = 1; j < n; j++) if (j !== i) arr.push(j); arr.sort((x, y) => D[i * n + x] - D[i * n + y]); nb[i] = arr; }
    return { P, days, slots, nodes, n, D, T, A, B, S, DB, TG, dayOk, nb, notDue };
  }
  const allowed = (pb, c, s) => pb.dayOk[c][s.day] === 1 && (!s.night || (pb.nodes[c].keyed && pb.P.keyMode !== 'normal'));

  /* ---------- route evaluation (with optional virtual insertion of `ins` at `pos`) ---------- */
  function cost(pb, seq, s, ins, pos) {
    const len = seq.length + (ins > 0 ? 1 : 0);
    if (!len) return 0;
    const { n, D, T, A, B, S, DB, TG, P } = pb;
    const at = i => ins > 0 ? (i < pos ? seq[i] : i === pos ? ins : seq[i - 1]) : seq[i];
    const f = at(0), NE = s.night ? 1e9 : s.hasNight ? tmin(P.nightEnd) : -1, nsp = 1 / (P.nightSpeed || 1);
    let t = Math.max(s.start, A[f] - T[f] * (s.start < NE ? nsp : 1)), prev = 0, km = 0, tr = 0, w = 0, late = 0, up = 0, off = 0;
    const t0 = t;
    for (let i = 0; i < len; i++) {
      const c = at(i), k = prev * n + c;
      const tf = t < NE ? nsp : 1; km += D[k]; tr += T[k] * tf; t += T[k] * tf;
      if (t < A[c]) { w += A[c] - t; t = A[c]; }
      if (t > B[c] + 1e-9) { if (P.hardWin) return Infinity; late += t - B[c]; }
      if (P.converge && prev) { const u = DB[c] - DB[prev] - 1.5; if (u > 0) up += u; }
      if (P.goal === 'early') off += s.day; else if (TG[c] > 0) off += Math.abs(s.date - TG[c]);
      t += S[c]; prev = c;
    }
    if (P.returnBase) { const tf = t < NE ? nsp : 1; km += D[prev * n]; tr += T[prev * n] * tf; t += T[prev * n] * tf; }
    const nightMin = NE > 0 ? Math.max(0, Math.min(t, NE) - t0) : 0;
    if (t + s.pause > s.end + 1e-9) return Infinity;
    return km * P.costKm + (tr + w * .5) / 60 * P.hourCost + nightMin / 60 * P.hourCost * (P.nightPremium || 0) / 100 + late * P.latePen + up * P.costKm * 4 + off * (P.dayPen ?? 6) + 12;
  }
  const penalty = (pb, c) => 600 + (pb.nodes[c].taps || 1) * 90 * pb.P.prioW;

  function insertAll(pb, routes, costs, list, r, noise) {
    const un = [];
    const load = {}; if (pb.P.balW) routes.forEach((s, ri) => { if (s.length) { const t = pb.slots[ri].tech; load[t] = (load[t] || 0) + 1; } });
    for (const c of list) {
      let best = Infinity, br = -1, bp = -1;
      const seen = new Set();
      for (let ri = 0; ri < pb.slots.length; ri++) {
        const s = pb.slots[ri]; if (!allowed(pb, c, s)) continue;
        const seq = routes[ri];
        if (!seq.length) { const k = s.tech + '|' + s.date + '|' + s.start + '|' + s.end + '|' + s.night; if (seen.has(k)) continue; seen.add(k); }
        for (let p = 0; p <= seq.length; p++) {
          let v = cost(pb, seq, s, c, p);
          if (v === Infinity) continue;
          v -= costs[ri];
          if (!seq.length && pb.P.balW) v += (2 * (load[s.tech] || 0) + 1) * pb.P.balW;
          if (noise) v *= 1 + (r() - .5) * noise;
          if (v < best) { best = v; br = ri; bp = p; }
        }
      }
      if (br < 0) { un.push(c); continue; }
      if (!routes[br].length && pb.P.balW) { const t = pb.slots[br].tech; load[t] = (load[t] || 0) + 1; }
      routes[br].splice(bp, 0, c);
      costs[br] = cost(pb, routes[br], pb.slots[br], -1, 0);
    }
    return un;
  }
  // balance: a small cost that grows with the square of each technician's working days
const total = (pb, costs, un, routes) => {
    let v = 0; for (const x of costs) v += x; for (const c of un) v += penalty(pb, c);
    if (routes && pb.P.balW) { const d = {}; routes.forEach((s, ri) => { if (s.length) { const t = pb.slots[ri].tech; d[t] = (d[t] || 0) + 1; } }); for (const k in d) v += d[k] * d[k] * pb.P.balW; }
    return v;
  };

  /* ---------- optimiser: cheapest insertion + ruin & recreate local search + 2-opt ---------- */
  function optimize(pb, iters, seed) {
    const r = rng(seed), m = pb.slots.length, N = pb.n - 1;
    let routes = Array.from({ length: m }, () => []), costs = new Float64Array(m);
    const all = []; for (let i = 1; i <= N; i++) all.push(i);
    const { A, B, DB, nodes, dayOk } = pb;
    const width = c => dayOk[c].reduce((a, b) => a + b, 0) * 1440 + (B[c] - A[c]);
    const sorters = [(x, y) => width(x) - width(y), (x, y) => (nodes[y].taps || 0) - (nodes[x].taps || 0), (x, y) => DB[y] - DB[x], null];
    let un = insertAll(pb, routes, costs, all.slice().sort(sorters[0]), r, 0);
    let cur = total(pb, costs, un, routes), best = { routes: routes.map(a => a.slice()), un: un.slice(), v: cur };
    const T0 = cur * .004;
    for (let it = 0; it < iters && N; it++) {
      const nr = routes.map(a => a.slice()), nc = Float64Array.from(costs);
      const removed = new Set(un), where = new Int32Array(pb.n).fill(-1);
      nr.forEach((s, ri) => s.forEach(c => where[c] = ri));
      const mode = r();
      if (mode < .6) {
        const c0 = 1 + Math.floor(r() * N), k = 3 + Math.floor(r() * 14), cand = [c0].concat(pb.nb[c0]);
        for (let i = 0, got = 0; i < cand.length && got < k; i++) if (where[cand[i]] >= 0) { removed.add(cand[i]); got++; }
      } else if (mode < .82) {
        const q = 1 + (r() < .35 ? 1 : 0);
        const pick = []; nr.forEach((s, ri) => s.length && pick.push(ri));
        for (let i = 0; i < q && pick.length; i++) { const ri = pick.splice(Math.floor(r() * pick.length), 1)[0]; nr[ri].forEach(c => removed.add(c)); }
      } else {
        const k = 3 + Math.floor(r() * 10);
        for (let i = 0; i < k; i++) { const c = 1 + Math.floor(r() * N); if (where[c] >= 0) removed.add(c); }
      }
      const touched = new Set(); for (const c of removed) if (where[c] >= 0) touched.add(where[c]);
      for (const ri of touched) { nr[ri] = nr[ri].filter(c => !removed.has(c)); nc[ri] = cost(pb, nr[ri], pb.slots[ri], -1, 0); }
      const list = Array.from(removed), so = sorters[Math.floor(r() * sorters.length)];
      if (so) list.sort(so); else for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
      const nu = insertAll(pb, nr, nc, list, r, r() < .5 ? .15 : 0);
      const v = total(pb, nc, nu, nr), temp = T0 * (1 - it / iters);
      if (v < cur - 1e-9 || (temp > 0 && r() < Math.exp((cur - v) / temp))) {
        routes = nr; costs = nc; un = nu; cur = v;
        if (v < best.v - 1e-9) best = { routes: routes.map(a => a.slice()), un: un.slice(), v };
      }
    }
    best.routes.forEach((seq, ri) => {
      const s = pb.slots[ri]; let c0 = cost(pb, seq, s, -1, 0), imp = true;
      while (imp) {
        imp = false;
        for (let i = 0; i < seq.length - 1; i++) for (let j = i + 1; j < seq.length; j++) {
          const t = seq.slice(0, i).concat(seq.slice(i, j + 1).reverse(), seq.slice(j + 1));
          const v = cost(pb, t, s, -1, 0);
          if (v < c0 - 1e-9) { seq.splice(0, seq.length, ...t); c0 = v; imp = true; }
        }
      }
    });
    return best;
  }

  /* ---------- report ---------- */
  function detail(pb, seq, s) {
    const { n, D, T, A, B, S, P } = pb, out = { stops: [], km: 0, travel: 0, wait: 0, late: 0 }, NE = s.night ? 1e9 : s.hasNight ? tmin(P.nightEnd) : -1, nsp = 1 / (P.nightSpeed || 1);
    let t = Math.max(s.start, A[seq[0]] - T[seq[0]] * (s.start < NE ? nsp : 1)), prev = 0;
    out.depart = t;
    for (const c of seq) {
      const k = prev * n + c, tf = t < NE ? nsp : 1; out.km += D[k]; out.travel += T[k] * tf; t += T[k] * tf;
      let w = 0, l = 0;
      if (t < A[c]) { w = A[c] - t; t = A[c]; }
      if (t > B[c]) l = t - B[c];
      out.wait += w; out.late += l;
      out.stops.push({ id: pb.nodes[c].id, start: t, end: t + S[c], wait: w, late: l, leg: D[k], night: t < NE });
      t += S[c]; prev = c;
    }
    out.back = 0;
    if (P.returnBase) { const tf = t < NE ? nsp : 1; out.back = D[prev * n]; out.km += D[prev * n]; out.travel += T[prev * n] * tf; t += T[prev * n] * tf; }
    out.nightMin = NE > 0 ? Math.max(0, Math.min(t, NE) - out.depart) : 0;
    out.end = t;
    return out;
  }
  function reason(pb, c) {
    const sl = pb.slots.filter(s => allowed(pb, c, s));
    if (!sl.length) return 'No technician available on the days it is due';
    if (!sl.some(s => cost(pb, [c], s, -1, 0) < Infinity)) return 'Its time window does not fit any available shift';
    return 'Shifts are full — lower value (taps) than what was scheduled';
  }
  function report(pb, sol) {
    const P = pb.P, R = [], perTech = {};
    let km = 0, travel = 0, svc = 0, wait = 0, late = 0, served = 0, taps = 0, night = 0, offD = 0, offN = 0, labour = 0, nightH = 0, nightShifts = 0, dayUsed = 0, keyedNightH = 0, nightVisits = 0, maxDayH = 0;
    const workDays = {};
    sol.routes.forEach((seq, ri) => {
      if (!seq.length) return;
      const s = pb.slots[ri], d = detail(pb, seq, s);
      km += d.km; travel += d.travel; wait += d.wait; late += d.late;
      let sv = 0; seq.forEach(c => { if (pb.TG[c] > 0) { offD += Math.abs(s.date - pb.TG[c]); offN++; } sv += pb.S[c]; served++; taps += pb.nodes[c].taps || 0; if (s.night) night++; });
      svc += sv;
      const pt = perTech[s.tech] = perTech[s.tech] || { days: 0, hours: 0, km: 0 };
      pt.days++; pt.hours += (d.end - d.depart) / 60; pt.km += d.km;
      const hrs = (d.end - d.depart) / 60;
      labour += hrs * P.hourCost + d.nightMin / 60 * P.hourCost * (P.nightPremium || 0) / 100;
      if (d.nightMin > 0) { nightH += d.nightMin / 60; nightShifts++; }
      d.stops.forEach(x => { if (x.night) { nightVisits++; keyedNightH += pb.S[pb.nodes.findIndex(nd => nd.id === x.id)] / 60; } });
      maxDayH = Math.max(maxDayH, hrs);
      const wk = Math.floor((s.date + 3) / 7); workDays[s.tech + '|' + wk] = (workDays[s.tech + '|' + wk] || 0) + 1;
      dayUsed++;
      R.push({ tech: s.tech, day: s.day, date: dstr(s.date), night: s.night, nightShift: d.nightMin > 0, start: s.start, end: s.end, depart: d.depart, finish: d.end, km: d.km, travel: d.travel, svc: sv, wait: d.wait, late: d.late, back: d.back, stops: d.stops });
    });
    // room left for service calls: shift time not used by cleanings, and working days after the last cleaning
    let availMin = 0, usedMin = 0, lastDay = -1;
    pb.slots.forEach(s => { if (!s.night) availMin += Math.max(0, s.end - s.start - s.pause); });
    R.forEach(r => { if (!r.night) usedMin += r.finish - r.depart; lastDay = Math.max(lastDay, r.day); });
    const fuelL = km * P.lPer100 / 100;
    return {
      routes: R, perTech, nightSlots: pb.slots.filter(s => s.hasNight).map(s => ({ tech: s.tech, date: dstr(s.date) })),
      unserved: sol.un.map(c => ({ id: pb.nodes[c].id, reason: reason(pb, c) })),
      notDue: pb.notDue,
      days: pb.days.map(dstr), slots: pb.slots.length,
      m: { km, fuel: fuelL * P.fuelPrice, fuelL, travelH: travel / 60, svcH: svc / 60, waitH: wait / 60, lateMin: late, used: R.length, served, taps, night,
        perDay: R.length ? served / R.length : 0, labour, nightH, nightShifts, dayUsed, keyedNightH, nightVisits, maxDayH, freeH: Math.max(0, availMin - usedMin) / 60, lastDate: lastDay >= 0 ? dstr(pb.days[lastDay]) : '', daysAfter: lastDay >= 0 ? pb.days.length - 1 - lastDay : pb.days.length, shortWeeks: Object.values(workDays).filter(v => v <= 4).length, techWeeks: Object.keys(workDays).length, kmPerAcc: served ? km / served : 0, due: pb.n - 1, unserved: sol.un.length, daysOff: offN ? offD / offN : 0 }
    };
  }

  /* ---------- measure a schedule that was actually driven, with the same distance model ---------- */
  // visits: [{date:'YYYY-MM-DD', tech: index, id, start: min, end: min}]
  function measure(inp, visits) {
    const P = inp.params; P.costKm = P.lPer100 / 100 * P.fuelPrice;
    const byId = new Map(inp.accounts.map(a => [a.id, a])), groups = new Map();
    visits.forEach(v => { const k = v.tech + '|' + v.date; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(v); });
    const R = [], perTech = {};
    let km = 0, travel = 0, svc = 0, served = 0, taps = 0;
    const tt = d => d <= 8 ? d / P.vUrban * 60 : 8 / P.vUrban * 60 + (d - 8) / P.vHwy * 60;
    const svcOf = a => P.useRecorded && a.svc ? a.svc : P.svcBase + P.svcPerTap * (a.taps || 1);
    for (const [k, vs] of groups) {
      vs.sort((x, y) => (x.order ?? x.start) - (y.order ?? y.start));
      if (vs[0].start == null) { // only the order is known: run the day with the same travel model, opening times and service times
        const tech = (inp.techs || [])[vs[0].tech]; let t = tech ? tmin(tech.start) : 360, prev = BASE;
        vs.forEach((v, i) => { const a = byId.get(v.id), lo = a.keyed ? 0 : a.lo; const tr = tt(hav(prev, a) * P.roadFactor);
          if (i === 0) t = Math.max(t, lo - tr); t += tr; if (t < lo) t = lo; v.start = t; v.end = t + svcOf(a); t = v.end; prev = a; });
      }
      let prev = BASE, rk = 0, rt = 0, rs = 0;
      const stops = vs.map(v => {
        const a = byId.get(v.id), d = hav(prev, a) * P.roadFactor;
        rk += d; rt += tt(d); rs += v.end - v.start; prev = a; served++; taps += a.taps || 0;
        return { id: v.id, start: v.start, end: v.end, wait: 0, late: 0, leg: d };
      });
      let back = 0; if (P.returnBase) { back = hav(prev, BASE) * P.roadFactor; rk += back; rt += tt(back); }
      const t = vs[0].tech, first = stops[0], last = stops[stops.length - 1];
      const depart = first.start - tt(first.leg), finish = last.end + (back ? tt(back) : 0);
      km += rk; travel += rt; svc += rs;
      const pt = perTech[t] = perTech[t] || { days: 0, hours: 0, km: 0 }; pt.days++; pt.hours += (finish - depart) / 60; pt.km += rk;
      R.push({ tech: t, date: vs[0].date, night: first.start >= 1080, depart, finish, km: rk, travel: rt, svc: rs, wait: 0, late: 0, back, stops });
    }
    R.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.tech - b.tech);
    const fuelL = km * P.lPer100 / 100;
    return { routes: R, perTech, unserved: [], notDue: [], days: horizon(P).map(dstr), slots: 0,
      m: { km, fuel: fuelL * P.fuelPrice, fuelL, travelH: travel / 60, svcH: svc / 60, waitH: 0, lateMin: 0, used: R.length, served, taps, night: 0,
        perDay: R.length ? served / R.length : 0, kmPerAcc: served ? km / served : 0, due: served, unserved: 0 } };
  }

  function solve(inp, iters, seed) {
    const P = inp.params;
    P.costKm = P.lPer100 / 100 * P.fuelPrice;
    const pb = build(inp);
    return report(pb, optimize(pb, iters || P.iters || 3000, seed || 101));
  }

  return { solve, measure, BASE, WD, dnum, dstr, wday, tmin, horizon, blocks };
})();
if (typeof module !== 'undefined') module.exports = BWS;
if (typeof self !== 'undefined' && typeof importScripts === 'function') {
  self.onmessage = e => {
    const { inp, req, scenarios } = e.data, t0 = Date.now();
    const main = BWS.solve(inp);
    main.ms = Date.now() - t0;
    self.postMessage({ req, type: 'main', plan: main });
    (scenarios || []).forEach(sc => {
      const v = JSON.parse(JSON.stringify(inp));
      Object.assign(v.params, sc.params);
      if (sc.noNight) v.rules = v.rules.filter(r => r.type !== 'extra');
      if (sc.techOff != null && v.techs[sc.techOff]) v.techs[sc.techOff].on = false;
      if (sc.nextMonth) {
        // the following month, with each account's last visit taken from this plan
        const last = {}; main.routes.forEach(r => r.stops.forEach(x => { last[x.id] = r.date; }));
        v.accounts = v.accounts.map(a => last[a.id] ? Object.assign({}, a, { last: last[a.id] }) : a);
        const e = new Date(BWS.dnum(inp.params.to) * 864e5 + 864e5), y = e.getUTCFullYear(), m = e.getUTCMonth();
        v.params.from = BWS.dstr(Math.round(Date.UTC(y, m, 1) / 864e5)); v.params.to = BWS.dstr(Math.round(Date.UTC(y, m + 1, 0) / 864e5));
      }
      const p = BWS.solve(v, Math.round((inp.params.iters || 3000) * (sc.night ? .35 : .45)), 202);
      self.postMessage({ req, type: 'scen', key: sc.key, m: p.m, unserved: p.unserved.length });
    });
    self.postMessage({ req, type: 'done' });
  };
}
