// Verification gate: every number is checked against a closed-form answer.
// Run: node --test tests/
const test = require('node:test');
const assert = require('node:assert');
const PK = require('../engine/pk.js');

const near = (got, want, tol = 0.005, label = '') =>
  assert.ok(Math.abs(got - want) <= tol * Math.abs(want),
    `${label} got ${got}, want ${want} (±${tol * 100}%)`);

const times = [0.25, 0.5, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 36, 48, 72];
const bolus = { type: 'bolus' };
const oral = { type: 'first', ka: 1, F: 1 };

test('IV bolus closed form: C = D/V·e^(−kt)', () => {
  const p = { V: 10, k: 0.1 };
  near(PK.conc('1cpt', p, bolus, 100, 5), 10 * Math.exp(-0.5), 1e-12, 'C(5)');
  near(PK.aucInf('1cpt', p, bolus, 100), 100, 1e-12, 'AUC = D/(V·k)');
});

test('NCA on IV bolus: AUC0-∞ = 100 mg·h/L, t½ = 6.93 h (D=100 mg, V=10 L, k=0.1/h)', () => {
  const p = { V: 10, k: 0.1 };
  const c = PK.simulate('1cpt', p, bolus, 100, times);
  const r = PK.nca(times, c, { dose: 100, route: 'iv_bolus' });
  near(r.C0, 10, 0.005, 'C0');
  near(r.AUCinf, 100, 0.005, 'AUCinf');
  near(r.half, Math.LN2 / 0.1, 0.005, 't½');
  near(r.CL, 1, 0.005, 'CL');
  near(r.Vz, 10, 0.005, 'Vz');
  near(r.MRT, 10, 0.005, 'MRT = 1/k');
  near(r.Vss, 10, 0.005, 'Vss');
});

test('NCA on oral Bateman curve: AUC = FD/(Vk), Tmax = ln(ka/k)/(ka−k)', () => {
  const p = { V: 10, k: 0.1 }, ka = 1, k = 0.1;
  const tt = PK.grid(0, 96, 960);
  const c = PK.simulate('1cpt', p, oral, 100, tt);
  const r = PK.nca(tt, c, { dose: 100, route: 'ev' });
  const tmax = Math.log(ka / k) / (ka - k);
  const cmax = (100 * ka) / (10 * (ka - k)) * (Math.exp(-k * tmax) - Math.exp(-ka * tmax));
  near(r.AUCinf, 100, 0.005, 'AUCinf');
  near(r.Tmax, tmax, 0.05, 'Tmax (grid 0.1 h)');
  near(r.Cmax, cmax, 0.005, 'Cmax');
  near(r.half, 6.931, 0.005, 't½');
  near(r.MRT, 1 / k + 1 / ka, 0.005, 'MRT = 1/k + 1/ka');
});

test('ka = k limit is continuous', () => {
  const p = { V: 10, k: 0.5 };
  const a = PK.conc('1cpt', p, { type: 'first', ka: 0.5 }, 100, 3);
  const b = PK.conc('1cpt', p, { type: 'first', ka: 0.5000001 }, 100, 3);
  near(a, b, 1e-5, 'limit');
});

test('IV infusion: plateau and post-infusion decay', () => {
  const p = { V: 10, k: 0.1 }, T = 2, D = 100, R = D / T;
  const inf = { type: 'zero', T };
  near(PK.conc('1cpt', p, inf, D, 1), (R / (10 * 0.1)) * (1 - Math.exp(-0.1)), 1e-12, 'during');
  const cEnd = (R / 1) * (1 - Math.exp(-0.2));
  near(PK.conc('1cpt', p, inf, D, 5), cEnd * Math.exp(-0.3), 1e-12, 'after');
  const c = PK.simulate('1cpt', p, inf, D, [0.5, 1, 2, ...times.filter((x) => x > 2)]);
  const r = PK.nca([0.5, 1, 2, ...times.filter((x) => x > 2)], c, { dose: D, route: 'iv_infusion', tinf: T });
  near(r.AUCinf, 100, 0.005, 'AUCinf');
  near(r.MRT, 10, 0.005, 'MRT corrected for T/2');
});

test('2-compartment bolus: A, B, α, β and AUC = D/(V1·k10)', () => {
  const p = { V1: 10, k10: 0.3, k12: 0.5, k21: 0.2 };
  const [A, B] = PK.terms('2cpt', p);
  near(A.l * B.l, 0.3 * 0.2, 1e-12, 'αβ = k10·k21');
  near(A.l + B.l, 1.0, 1e-12, 'α+β');
  near(100 * (A.a + B.a), 10, 1e-12, 'C0 = D/V1');
  near(PK.aucInf('2cpt', p, bolus, 100), 100 / (10 * 0.3), 1e-12, 'AUC');
});

test('Multiple dosing: Cmax,ss = (D/V)/(1−e^(−kτ)), Rac = 1/(1−e^(−kτ))', () => {
  const p = { V: 10, k: 0.1 }, tau = 6;
  const s = PK.regimenSummary('1cpt', p, bolus, 100, tau, 40);
  const R = 1 / (1 - Math.exp(-0.1 * tau));
  near(s.CmaxSS, 10 * R, 0.005, 'Cmax,ss');
  near(s.CminSS, 10 * R * Math.exp(-0.6), 0.005, 'Cmin,ss');
  near(s.CavgSS, 100 / tau, 0.005, 'Cavg,ss = AUC/τ');
  near(s.Rac, R, 0.005, 'Rac');
});

test('BLQ rule: pre-Cmax → 0, post-Cmax → dropped', () => {
  const r = PK.applyBLQ([0, 1, 2, 3, 4], [null, 5, 8, 2, null]);
  assert.deepStrictEqual(r, { t: [0, 1, 2, 3], c: [0, 5, 8, 2] });
});

test('Fit recovers true 1-cpt oral parameters from clean data (±1%)', () => {
  const p = { V: 20, k: 0.15, ka: 1.2 };
  const tt = [0.25, 0.5, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24];
  const c = PK.simulate('1cpt', p, { type: 'first', ka: 1.2 }, 250, tt);
  const f = PK.fit('1cpt', { type: 'first' }, tt, c, 250, '1/Y2');
  near(f.params.V, 20, 0.01, 'V/F'); near(f.params.k, 0.15, 0.01, 'k'); near(f.params.ka, 1.2, 0.01, 'ka');
  assert.ok(f.R2 > 0.9999);
});

test('Fit recovers true 2-cpt IV bolus parameters from clean data (±1%)', () => {
  const p = { V1: 10, k10: 0.3, k12: 0.5, k21: 0.2 };
  const c = PK.simulate('2cpt', p, bolus, 100, times);
  const f = PK.fit('2cpt', bolus, times, c, 100, '1/Y2');
  for (const k of Object.keys(p)) near(f.params[k], p[k], 0.01, k);
});

test('Fit SE is finite and 2-cpt wins AIC on biexponential noisy data', () => {
  const p = { V1: 10, k10: 0.3, k12: 0.5, k21: 0.2 };
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
  const c = PK.simulate('2cpt', p, bolus, 100, times).map((v) => v * (1 + 0.1 * rnd()));
  const f1 = PK.fit('1cpt', bolus, times, c, 100, '1/Y2');
  const f2 = PK.fit('2cpt', bolus, times, c, 100, '1/Y2');
  assert.ok(f2.AIC < f1.AIC, `AIC 2cpt ${f2.AIC} < 1cpt ${f1.AIC}`);
  f2.estimates.forEach((e) => assert.ok(Number.isFinite(e.se) && e.se > 0, e.name));
});

test('t-quantile is accurate', () => {
  near(PK.t975(10), 2.228, 0.002, 't(10)'); near(PK.t975(5), 2.571, 0.005, 't(5)');
});

test('Fit with tlag recovers a lagged oral profile; without tlag it is biased', () => {
  const p = { V: 20, k: 0.15 }, r = { type: 'first', ka: 1.2, tlag: 0.5 };
  const tt = [0.25, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24];
  const c = PK.simulate('1cpt', p, r, 250, tt);
  const f = PK.fit('1cpt', { type: 'first' }, tt, c, 250, '1/Y2', { tlag: true });
  near(f.params.V, 20, 0.01, 'V/F'); near(f.params.k, 0.15, 0.01, 'k');
  near(f.params.ka, 1.2, 0.01, 'ka'); near(f.params.tlag, 0.5, 0.01, 'tlag');
  const g = PK.fit('1cpt', { type: 'first' }, tt, c, 250, '1/Y2');
  assert.ok(f.AIC < g.AIC, 'tlag model wins AIC');
});
