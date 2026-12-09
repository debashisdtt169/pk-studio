/* PK-Studio engine — all pharmacokinetic math lives here. Pure functions, no DOM.
 * Units inside the engine: dose mg, time h, concentration mg/L (= µg/mL).
 * Loads as a classic <script> (sets window.PK) and as a Node module (module.exports). */
(function (root) {
  'use strict';

  // ---------- 1. Model = unit-impulse response of the central compartment ----------
  // Returns [{a, l}] so that C(t) after a 1 mg IV bolus = Σ a·e^(−l·t).
  function terms(model, p) {
    if (model === '1cpt') return [{ a: 1 / p.V, l: p.k }];
    const { V1, k10, k12, k21 } = p;
    const s = k10 + k12 + k21, d = Math.sqrt(s * s - 4 * k10 * k21);
    const al = (s + d) / 2, be = (s - d) / 2;
    return [
      { a: (al - k21) / (V1 * (al - be)), l: al },
      { a: (k21 - be) / (V1 * (al - be)), l: be },
    ];
  }

  // ---------- 2. Input (route) convolved with one exponential term ----------
  // route = {type:'bolus'} | {type:'zero', T, F} | {type:'first', ka, F, tlag}
  function single(route, dose, a, l, t) {
    if (t < 0) return 0;
    const F = route.F == null ? 1 : route.F;
    if (route.type === 'bolus') return dose * a * Math.exp(-l * t);
    if (route.type === 'zero') {
      const R = (F * dose) / route.T;
      if (t <= route.T) return (R * a / l) * (1 - Math.exp(-l * t));
      return (R * a / l) * (1 - Math.exp(-l * route.T)) * Math.exp(-l * (t - route.T));
    }
    // first-order absorption (oral, IM, SC) with optional lag
    const s = t - (route.tlag || 0), ka = route.ka;
    if (s < 0) return 0;
    if (Math.abs(ka - l) < 1e-9 * ka) return F * dose * a * ka * s * Math.exp(-l * s);
    return F * dose * a * ka / (l - ka) * (Math.exp(-ka * s) - Math.exp(-l * s));
  }

  // regimen = {n: number of doses, tau: interval h}; superposition of shifted doses.
  function conc(model, p, route, dose, t, regimen) {
    const n = regimen ? regimen.n : 1, tau = regimen ? regimen.tau : 0;
    const tm = terms(model, p);
    let c = 0;
    for (let i = 0; i < n; i++) {
      const td = t - i * tau;
      if (td < 0) break;
      for (const { a, l } of tm) c += single(route, dose, a, l, td);
    }
    return c;
  }

  function simulate(model, p, route, dose, times, regimen) {
    return times.map((t) => conc(model, p, route, dose, t, regimen));
  }

  function grid(t0, t1, n) {
    const out = [];
    for (let i = 0; i <= n; i++) out.push(t0 + ((t1 - t0) * i) / n);
    return out;
  }

  // Exact AUC0-∞ of one dose: F·D·Σ a/l
  function aucInf(model, p, route, dose) {
    const F = route.type === 'bolus' ? 1 : route.F == null ? 1 : route.F;
    return F * dose * terms(model, p).reduce((s, { a, l }) => s + a / l, 0);
  }

  // Single-dose summary for the Routes Lab: Cmax, Tmax, AUC, time inside a window.
  function routeSummary(model, p, route, dose, tEnd, mec, mtc) {
    const ts = grid(0, tEnd, 4000), cs = simulate(model, p, route, dose, ts);
    let i = 0;
    for (let j = 1; j < cs.length; j++) if (cs[j] > cs[i]) i = j;
    const dt = ts[1] - ts[0];
    let above = 0, toxic = 0, onset = null;
    for (let j = 0; j < cs.length; j++) {
      if (mec && cs[j] >= mec && (!mtc || cs[j] <= mtc)) { above += dt; if (onset == null) onset = ts[j]; }
      if (mtc && cs[j] > mtc) toxic += dt;
    }
    return { Cmax: cs[i], Tmax: ts[i], AUC: aucInf(model, p, route, dose),
      tWindow: mec ? above : null, tToxic: mtc ? toxic : null, onset };
  }

  // Multiple dosing: steady-state metrics from the first and the last interval.
  function regimenSummary(model, p, route, dose, tau, n) {
    const reg = { n, tau };
    function interval(k) {
      const ts = grid(k * tau, (k + 1) * tau - 1e-9, 2000);
      const cs = simulate(model, p, route, dose, ts, reg);
      let auc = 0;
      for (let j = 1; j < ts.length; j++) auc += ((cs[j] + cs[j - 1]) / 2) * (ts[j] - ts[j - 1]);
      return { max: Math.max(...cs), min: Math.min(...cs), auc };
    }
    const first = interval(0), last = interval(n - 1);
    const Cavg = last.auc / tau;
    return {
      CmaxSS: last.max, CminSS: last.min, CavgSS: Cavg, AUCtauSS: last.auc,
      Rac: last.auc / first.auc,
      fluctuation: (100 * (last.max - last.min)) / Cavg,
    };
  }

  // ---------- 3. Non-compartmental analysis ----------
  // BLQ values come in as null: before Cmax → 0, after Cmax → dropped.
  function applyBLQ(t, c) {
    let imax = -1;
    c.forEach((v, i) => { if (v != null && (imax < 0 || v > c[imax])) imax = i; });
    const T = [], C = [];
    c.forEach((v, i) => {
      if (v == null) { if (i < imax) { T.push(t[i]); C.push(0); } }
      else { T.push(t[i]); C.push(v); }
    });
    return { t: T, c: C };
  }

  function linreg(x, y) {
    const n = x.length, mx = x.reduce((s, v) => s + v, 0) / n, my = y.reduce((s, v) => s + v, 0) / n;
    let sxy = 0, sxx = 0, syy = 0;
    for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
    const slope = sxy / sxx, r2 = syy === 0 ? 1 : (sxy * sxy) / (sxx * syy);
    return { slope, intercept: my - slope * mx, r2, adjR2: 1 - ((1 - r2) * (n - 1)) / (n - 2) };
  }

  // opt: {dose, route: 'iv_bolus' | 'iv_infusion' | 'ev', tinf}
  function nca(tIn, cIn, opt) {
    const idx = tIn.map((_, i) => i).sort((i, j) => tIn[i] - tIn[j]);
    let t = idx.map((i) => tIn[i]), c = idx.map((i) => cIn[i]);
    let C0 = null;
    if (t[0] > 0) {
      if (opt.route === 'iv_bolus') {
        C0 = c.length > 1 && c[0] > c[1] && c[1] > 0
          ? Math.exp(Math.log(c[0]) + ((Math.log(c[0]) - Math.log(c[1])) / (t[1] - t[0])) * t[0])
          : c[0];
        t = [0, ...t]; c = [C0, ...c];
      } else { t = [0, ...t]; c = [0, ...c]; }
    } else if (opt.route === 'iv_bolus') C0 = c[0];

    let imax = 0;
    for (let i = 1; i < c.length; i++) if (c[i] > c[imax]) imax = i;
    // Observed Cmax ignores the back-extrapolated C0 point.
    let iobs = C0 != null && tIn.every((v) => v > 0) ? 1 : 0;
    for (let i = iobs + 1; i < c.length; i++) if (c[i] > c[iobs]) iobs = i;

    // AUC and AUMC, linear-up / log-down
    let auc = 0, aumc = 0;
    for (let i = 1; i < t.length; i++) {
      const dt = t[i] - t[i - 1], c1 = c[i - 1], c2 = c[i];
      if (c2 < c1 && c2 > 0) {
        const k = Math.log(c1 / c2) / dt;
        auc += (c1 - c2) / k;
        aumc += (t[i - 1] * c1 - t[i] * c2) / k + (c1 - c2) / (k * k);
      } else {
        auc += ((c1 + c2) / 2) * dt;
        aumc += ((t[i - 1] * c1 + t[i] * c2) / 2) * dt;
      }
    }
    let ilast = c.length - 1;
    while (ilast > 0 && c[ilast] <= 0) ilast--;
    const tlast = t[ilast], clast = c[ilast];

    // λz: last ≥3 positive points after Cmax (after end of infusion), best adjusted R²
    const tStart = opt.route === 'iv_infusion' ? Math.max(t[imax], opt.tinf || 0) : t[imax];
    const cand = [];
    for (let i = 0; i <= ilast; i++) {
      const after = opt.route === 'iv_bolus' ? t[i] >= tStart && !(C0 != null && i === 0 && tIn.every((v) => v > 0)) : t[i] > tStart;
      if (after && c[i] > 0) cand.push(i);
    }
    let best = null;
    for (let m = 3; m <= cand.length; m++) {
      const sel = cand.slice(cand.length - m);
      const r = linreg(sel.map((i) => t[i]), sel.map((i) => Math.log(c[i])));
      if (r.slope >= 0) continue;
      if (!best || r.adjR2 > best.adjR2 - 1e-4) best = { ...r, sel, n: m };
    }

    const res = {
      Cmax: c[iobs], Tmax: t[iobs], C0, Clast: clast, Tlast: tlast,
      AUCt: auc, AUMCt: aumc, lambdaZ: null, half: null, AUCinf: null, AUMCinf: null,
      extrap: null, MRT: null, CL: null, Vz: null, Vss: null, r2: null, adjR2: null,
      nLambda: 0, lambdaTimes: [],
    };
    if (best) {
      const lz = -best.slope;
      res.lambdaZ = lz; res.half = Math.LN2 / lz; res.r2 = best.r2; res.adjR2 = best.adjR2;
      res.nLambda = best.n; res.lambdaTimes = best.sel.map((i) => t[i]);
      res.lambdaIntercept = best.intercept;
      res.AUCinf = auc + clast / lz;
      res.AUMCinf = aumc + (clast * tlast) / lz + clast / (lz * lz);
      res.extrap = (100 * (clast / lz)) / res.AUCinf;
      res.MRT = res.AUMCinf / res.AUCinf - (opt.route === 'iv_infusion' ? (opt.tinf || 0) / 2 : 0);
      if (opt.dose) {
        res.CL = opt.dose / res.AUCinf;
        res.Vz = res.CL / lz;
        if (opt.route !== 'ev') res.Vss = res.CL * res.MRT;
      }
    }
    return res;
  }

  // ---------- 4. Compartmental fitting ----------
  function paramNames(model, routeType) {
    const base = model === '1cpt' ? ['V', 'k'] : ['V1', 'k10', 'k12', 'k21'];
    return routeType === 'first' ? [...base, 'ka'] : base;
  }

  function nelderMead(f, x0, iters) {
    const n = x0.length;
    let S = [x0.slice()];
    for (let i = 0; i < n; i++) { const x = x0.slice(); x[i] += 0.5; S.push(x); }
    let F = S.map(f);
    for (let it = 0; it < iters; it++) {
      const o = F.map((_, i) => i).sort((i, j) => F[i] - F[j]);
      S = o.map((i) => S[i]); F = o.map((i) => F[i]);
      if (Math.abs(F[n] - F[0]) <= 1e-12 * (Math.abs(F[0]) + 1e-30)) break;
      const xc = Array(n).fill(0);
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) xc[j] += S[i][j] / n;
      const pt = (s) => xc.map((v, j) => v + s * (S[n][j] - v));
      const xr = pt(-1), fr = f(xr);
      if (fr < F[0]) { const xe = pt(-2), fe = f(xe); [S[n], F[n]] = fe < fr ? [xe, fe] : [xr, fr]; }
      else if (fr < F[n - 1]) { S[n] = xr; F[n] = fr; }
      else {
        const xk = fr < F[n] ? pt(-0.5) : pt(0.5), fk = f(xk);
        if (fk < Math.min(fr, F[n])) { S[n] = xk; F[n] = fk; }
        else for (let i = 1; i <= n; i++) { S[i] = S[i].map((v, j) => S[0][j] + 0.5 * (v - S[0][j])); F[i] = f(S[i]); }
      }
    }
    let b = 0;
    for (let i = 1; i <= n; i++) if (F[i] < F[b]) b = i;
    return { x: S[b], f: F[b] };
  }

  function invert(M) {
    const n = M.length, A = M.map((r, i) => [...r, ...r.map((_, j) => (i === j ? 1 : 0))]);
    for (let i = 0; i < n; i++) {
      let p = i;
      for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
      [A[i], A[p]] = [A[p], A[i]];
      const d = A[i][i];
      if (Math.abs(d) < 1e-300) return null;
      for (let j = 0; j < 2 * n; j++) A[i][j] /= d;
      for (let r = 0; r < n; r++) if (r !== i) { const k = A[r][i]; for (let j = 0; j < 2 * n; j++) A[r][j] -= k * A[i][j]; }
    }
    return A.map((r) => r.slice(n));
  }

  // two-sided 95% Student-t quantile (Cornish–Fisher expansion)
  function t975(v) {
    const z = 1.959963985;
    return z + (z ** 3 + z) / (4 * v) + (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * v * v)
      + (3 * z ** 7 + 19 * z ** 5 + 17 * z ** 3 - 15 * z) / (384 * v ** 3);
  }

  // route: same object as simulate (F is held at 1 for extravascular → V means V/F).
  // opts.tlag: also estimate an absorption lag time (first-order routes only).
  function fit(model, route, t, c, dose, weighting, opts = {}) {
    const lag = route.type === 'first' && !!opts.tlag;
    const names = [...paramNames(model, route.type), ...(lag ? ['tlag'] : [])];
    const r = route.type === 'first' ? { ...route, F: 1 } : route;
    const R = (p) => (route.type === 'first' ? { ...r, ka: p.ka, tlag: lag ? p.tlag : r.tlag || 0 } : r); // fitted ka, tlag live in p
    const pts = t.map((ti, i) => ({ t: ti, c: c[i] })).filter((d) => d.c > 0 || weighting === '1');
    const w = (y) => (weighting === '1/Y' ? 1 / y : weighting === '1/Y2' ? 1 / (y * y) : 1);
    const toP = (x) => Object.fromEntries(names.map((nm, i) => [nm, Math.exp(x[i])]));
    const pred = (p) => pts.map((d) => conc(model, p, R(p), dose, d.t));
    const wssr = (x) => {
      const p = toP(x);
      if (model === '2cpt' && !(p.k10 + p.k12 + p.k21 < 1e4)) return 1e300;
      let s = 0;
      pts.forEach((d, i) => { const e = d.c - conc(model, p, R(p), dose, d.t); s += w(d.c) * e * e; });
      return Number.isFinite(s) ? s : 1e300;
    };

    // starting values from NCA, then a small multi-start
    const pre = nca(t, c, { dose, route: route.type === 'bolus' ? 'iv_bolus' : route.type === 'zero' ? 'iv_infusion' : 'ev', tinf: route.T });
    const lz = pre.lambdaZ || 0.1, V0 = pre.AUCinf ? dose / (pre.AUCinf * lz) : 10;
    const starts = [];
    const kas = route.type === 'first' ? [lz * 3, lz * 10, lz * 30] : [null];
    const firstPos = t[c.findIndex((v) => v > 0)] || 1, tl = lag ? firstPos * 0.5 : null;
    for (const ka of kas) {
      if (model === '1cpt') starts.push([V0, lz, ka, tl]);
      else for (const f of [2, 5]) starts.push([V0 / f, lz * f, lz * f / 2, lz * 1.5, ka, tl]);
    }
    let best = null;
    for (const s0 of starts) {
      let x = s0.filter((v) => v != null).map(Math.log);
      let res = nelderMead(wssr, x, 4000);
      res = nelderMead(wssr, res.x, 4000); // restart polishes the simplex
      if (!best || res.f < best.f) best = res;
    }
    const p = toP(best.x), n = pts.length, k = names.length;

    // Jacobian (natural parameters) → covariance → SE, CI
    const J = pts.map(() => Array(k).fill(0));
    names.forEach((nm, j) => {
      const h = p[nm] * 1e-5, up = { ...p, [nm]: p[nm] + h }, dn = { ...p, [nm]: p[nm] - h };
      pts.forEach((d, i) => { J[i][j] = (conc(model, up, R(up), dose, d.t) - conc(model, dn, R(dn), dose, d.t)) / (2 * h); });
    });
    const JtWJ = names.map((_, a) => names.map((_, b) => pts.reduce((s, d, i) => s + w(d.c) * J[i][a] * J[i][b], 0)));
    const dof = Math.max(n - k, 1), s2 = best.f / dof, cov = invert(JtWJ), tq = t975(dof);
    const est = names.map((nm, j) => {
      const se = cov ? Math.sqrt(Math.max(cov[j][j] * s2, 0)) : NaN;
      return { name: nm, value: p[nm], se, cv: (100 * se) / p[nm], lo: p[nm] - tq * se, hi: p[nm] + tq * se };
    });

    const yhat = pred(p), ym = pts.reduce((s, d) => s + d.c, 0) / n;
    const ssr = pts.reduce((s, d, i) => s + (d.c - yhat[i]) ** 2, 0), sst = pts.reduce((s, d) => s + (d.c - ym) ** 2, 0);
    const ll = n * Math.log(best.f);
    return {
      names, params: p, estimates: est, WSSR: best.f, R2: 1 - ssr / sst,
      AIC: ll + 2 * k, BIC: ll + k * Math.log(n), n, k,
      obs: pts, pred: yhat, wres: pts.map((d, i) => Math.sqrt(w(d.c)) * (d.c - yhat[i])),
      secondary: secondary(model, p, R(p), dose),
    };
  }

  function tmaxFirst(model, p, route) {
    const tEnd = (route.tlag || 0) + 10 * Math.LN2 / Math.min(p.ka, ...terms(model, p).map((x) => x.l));
    let best = { t: 0, c: 0 };
    for (let i = 0; i <= 4000; i++) { const t = (tEnd * i) / 4000, c = conc(model, p, route, 1, t); if (c > best.c) best = { t, c }; }
    return best;
  }

  // Derived (secondary) parameters
  function secondary(model, p, route, dose) {
    const out = {};
    if (model === '1cpt') {
      out['t½ (h)'] = Math.LN2 / p.k; out['CL (L/h)'] = p.V * p.k;
    } else {
      const [A, B] = terms(model, p);
      out['α (1/h)'] = A.l; out['β (1/h)'] = B.l;
      out['A (mg/L)'] = A.a * dose; out['B (mg/L)'] = B.a * dose;
      out['t½α (h)'] = Math.LN2 / A.l; out['t½β (h)'] = Math.LN2 / B.l;
      out['CL (L/h)'] = p.V1 * p.k10; out['Vss (L)'] = p.V1 * (1 + p.k12 / p.k21);
    }
    if (route.type === 'first') out['t½ abs (h)'] = Math.LN2 / p.ka;
    if (route.type === 'first') { const tm = tmaxFirst(model, p, route); out['Tmax (h)'] = tm.t; out['Cmax (mg/L)'] = tm.c * dose; }
    out['AUC0-∞ (mg·h/L)'] = aucInf(model, p, route, dose);
    return out;
  }

  const PK = { terms, single, conc, simulate, grid, aucInf, routeSummary, regimenSummary,
    applyBLQ, linreg, nca, paramNames, nelderMead, fit, secondary, t975 };
  if (typeof module !== 'undefined' && module.exports) module.exports = PK;
  else root.PK = PK;
})(typeof window !== 'undefined' ? window : globalThis);
