/* PK-Studio UI. All maths is in engine/pk.js (window.PK); this file only reads inputs and draws. */
{
'use strict';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fx = (v) => (v == null || !Number.isFinite(v) ? '–' : Math.abs(v) >= 1e4 ? v.toFixed(0) : String(Number(v.toPrecision(4))));
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const sd = (a) => { const m = mean(a); return a.length > 1 ? Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1)) : 0; };
const median = (a) => { const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
const store = { get(k) { try { return localStorage.getItem('pks.' + k); } catch { return null; } }, set(k, v) { try { localStorage.setItem('pks.' + k, v); } catch { /* private mode */ } } };

// ---------- routes: one colour each, used everywhere ----------
const ROUTES = {
  IV_BOLUS: { label: 'IV bolus', color: '#e03131', nca: 'iv_bolus', type: 'bolus' },
  IV_INFUSION: { label: 'IV infusion', color: '#f08c00', nca: 'iv_infusion', type: 'zero' },
  ORAL: { label: 'Oral', color: '#3b5bdb', nca: 'ev', type: 'first' },
  SUBLINGUAL: { label: 'Sublingual / buccal', color: '#f06595', nca: 'ev', type: 'first' },
  RECTAL: { label: 'Rectal', color: '#9c6b30', nca: 'ev', type: 'first' },
  IM: { label: 'Intramuscular', color: '#2f9e44', nca: 'ev', type: 'first' },
  SC: { label: 'Subcutaneous', color: '#ae3ec9', nca: 'ev', type: 'first' },
  TRANSDERMAL: { label: 'Transdermal', color: '#1098ad', nca: 'ev', type: 'zero' },
};
const ALIAS = { IV: 'IV_BOLUS', BOLUS: 'IV_BOLUS', IVB: 'IV_BOLUS', INFUSION: 'IV_INFUSION', IVINF: 'IV_INFUSION', IV_INF: 'IV_INFUSION',
  PO: 'ORAL', ORALLY: 'ORAL', INTRAMUSCULAR: 'IM', SUBCUTANEOUS: 'SC', SUBCUT: 'SC', TD: 'TRANSDERMAL', PATCH: 'TRANSDERMAL',
  SL: 'SUBLINGUAL', BUCCAL: 'SUBLINGUAL', PR: 'RECTAL', SUPPOSITORY: 'RECTAL' };
const normRoute = (s) => { const k = String(s || '').trim().toUpperCase().replace(/[\s-]+/g, '_'); return ROUTES[k] ? k : ALIAS[k] || ALIAS[k.replace(/_/g, '')] || null; };
const DEF = { IV_BOLUS: {}, IV_INFUSION: { T: 1 }, ORAL: { F: 0.8, ka: 1.2, tlag: 0 }, SUBLINGUAL: { F: 0.7, ka: 6, tlag: 0 }, RECTAL: { F: 0.6, ka: 1, tlag: 0.2 },
  IM: { F: 1, ka: 3, tlag: 0 }, SC: { F: 0.9, ka: 1.5, tlag: 0 }, TRANSDERMAL: { F: 0.9, T: 24 } };

// ---------- drug presets: approximate textbook values for a 70 kg adult (teaching only, not for dosing) ----------
// note = key PK facts + what students should notice. Index 0 opens first.
const PRESETS = [
  { group: 'Respiratory', name: 'Theophylline', note: 'V ≈ 0.5 L/kg, t½ ≈ 8 h, oral F ≈ 0.96, window 10–20 mg/L. Notice: a narrow window, so the IV route needs a slow infusion.', V: 35, half: 8, mec: 10, mtc: 20, tau: 12,
    routes: { IV_BOLUS: { dose: 400 }, IV_INFUSION: { dose: 400, T: 0.5 }, ORAL: { dose: 400, F: 0.96, ka: 1.5, tlag: 0 } } },
  { group: 'Antimicrobials', name: 'Gentamicin', note: 'V ≈ 0.25 L/kg, t½ ≈ 2.5 h. Not absorbed orally (F ≈ 0.01). Peak 5–10, trough < 2 mg/L. Notice: IM ≈ IV in AUC; oral gives almost nothing.', V: 17.5, half: 2.5, mec: 2, mtc: 12, tau: 8,
    routes: { IV_INFUSION: { dose: 120, T: 0.5 }, IM: { dose: 120, F: 1, ka: 3, tlag: 0 }, ORAL: { dose: 120, F: 0.01, ka: 1, tlag: 0 } } },
  { group: 'Antimicrobials', name: 'Amoxicillin', note: 'V ≈ 0.3 L/kg, t½ ≈ 1.2 h, oral F ≈ 0.9. MEC line = typical MIC 1 mg/L. Notice: β-lactams kill by time above MIC; compare τ = 8 h vs 12 h.', V: 21, half: 1.2, mec: 1, mtc: null, tau: 8,
    routes: { IV_BOLUS: { dose: 500 }, ORAL: { dose: 500, F: 0.9, ka: 1.5, tlag: 0.3 } } },
  { group: 'Antimicrobials', name: 'Ceftriaxone', note: 'V ≈ 0.15 L/kg, t½ ≈ 8 h, IM F ≈ 1. MEC = MIC 1 mg/L. Notice: the long t½ allows once-daily dosing; IM lowers the peak but keeps the AUC.', V: 10.5, half: 8, mec: 1, mtc: null, tau: 24,
    routes: { IV_INFUSION: { dose: 1000, T: 0.5 }, IM: { dose: 1000, F: 1, ka: 1.2, tlag: 0 } } },
  { group: 'Antimicrobials', name: 'Vancomycin', note: 'V ≈ 0.7 L/kg, t½ ≈ 6 h. Oral F ≈ 0 (used orally only for gut infection). Trough 10–20, peak < 40 mg/L. Notice: try multiple dosing every 12 h.', V: 49, half: 6, mec: 10, mtc: 40, tau: 12,
    routes: { IV_INFUSION: { dose: 1000, T: 1 }, ORAL: { dose: 125, F: 0.01, ka: 1, tlag: 0 } } },
  { group: 'Cardiovascular', name: 'Digoxin', note: 'V ≈ 7 L/kg, t½ ≈ 40 h, oral F ≈ 0.7, window 0.8–2 ng/mL (0.0008–0.002 mg/L). Notice: switch on multiple dosing; steady state takes ~8 days, hence a loading dose.', V: 490, half: 40, mec: 0.0008, mtc: 0.002, tau: 24,
    routes: { IV_BOLUS: { dose: 0.25 }, ORAL: { dose: 0.25, F: 0.7, ka: 1, tlag: 0.25 } } },
  { group: 'Cardiovascular', name: 'Lidocaine', note: 'Two-compartment: V1 ≈ 30 L, Vss ≈ 77 L, t½α ≈ 8 min, t½β ≈ 1.8 h, oral F ≈ 0.35 (first-pass), window 1.5–5 mg/L. Notice: the bolus falls out of the window within minutes as drug distributes; an infusion holds the level.', V: 77, half: 1.8, mec: 1.5, mtc: 5, tau: 4,
    model: '2cpt', p2: { V1: 30, k10: 1.17, k12: 2.68, k21: 1.71 },
    routes: { IV_BOLUS: { dose: 100 }, IV_INFUSION: { dose: 240, T: 2 }, ORAL: { dose: 100, F: 0.35, ka: 2, tlag: 0 } } },
  { group: 'Cardiovascular', name: 'Propranolol', note: 'V ≈ 4 L/kg, t½ ≈ 4 h, oral F ≈ 0.26 (high first-pass). Notice: per mg, oral gives only about a quarter of the IV exposure, so oral doses are much larger.', V: 280, half: 4, mec: 0.02, mtc: null, tau: 8,
    routes: { IV_BOLUS: { dose: 1 }, ORAL: { dose: 40, F: 0.26, ka: 1, tlag: 0.3 } } },
  { group: 'Cardiovascular', name: 'Nitroglycerin', note: 'V ≈ 3 L/kg, t½ ≈ 3 min, oral F < 0.01, sublingual F ≈ 0.4. Patch 0.4 mg/h for 12 h. Notice: sublingual acts in minutes; the patch gives a steady level for hours.', V: 210, half: 0.05, mec: null, mtc: null, tau: 24,
    routes: { SUBLINGUAL: { dose: 0.4, F: 0.4, ka: 15, tlag: 0 }, IV_INFUSION: { dose: 3, T: 1 }, TRANSDERMAL: { dose: 4.8, F: 0.75, T: 12 } } },
  { group: 'Analgesics', name: 'Paracetamol', note: 'V ≈ 0.9 L/kg, t½ ≈ 2.5 h, oral F ≈ 0.85, analgesic ≈ 10–20 mg/L. Notice: IV gives a faster, higher peak; similar AUC.', V: 63, half: 2.5, mec: 10, mtc: null, tau: 6,
    routes: { IV_INFUSION: { dose: 1000, T: 0.25 }, ORAL: { dose: 1000, F: 0.85, ka: 2.5, tlag: 0.2 }, RECTAL: { dose: 1000, F: 0.6, ka: 0.8, tlag: 0.3 } } },
  { group: 'Analgesics', name: 'Ibuprofen', note: 'V ≈ 0.15 L/kg, t½ ≈ 2 h, oral F ≈ 0.9. Analgesic above ≈ 10 mg/L. Notice: small V gives high mg/L levels from a 400 mg dose.', V: 10.5, half: 2, mec: 10, mtc: null, tau: 8,
    routes: { IV_INFUSION: { dose: 400, T: 0.5 }, ORAL: { dose: 400, F: 0.9, ka: 2, tlag: 0 } } },
  { group: 'Analgesics', name: 'Diclofenac', note: 'V ≈ 0.17 L/kg, t½ ≈ 1.5 h, oral F ≈ 0.55 (first-pass), IM F ≈ 1. Notice: the enteric-coated tablet gives a lag time; IM peaks fastest.', V: 12, half: 1.5, mec: null, mtc: null, tau: 8,
    routes: { ORAL: { dose: 50, F: 0.55, ka: 1.5, tlag: 1 }, IM: { dose: 75, F: 1, ka: 3, tlag: 0 }, RECTAL: { dose: 50, F: 0.6, ka: 1.2, tlag: 0.2 } } },
  { group: 'Analgesics', name: 'Morphine', note: 'V ≈ 3.5 L/kg, t½ ≈ 2.5 h, oral F ≈ 0.3 (first-pass). Analgesia above ≈ 15 ng/mL (0.015 mg/L). Notice: 30 mg oral ≈ 10 mg IM in AUC.', V: 245, half: 2.5, mec: 0.015, mtc: null, tau: 4,
    routes: { IV_BOLUS: { dose: 10 }, IM: { dose: 10, F: 1, ka: 4, tlag: 0 }, SC: { dose: 10, F: 0.9, ka: 2, tlag: 0 }, ORAL: { dose: 30, F: 0.3, ka: 1.5, tlag: 0.25 } } },
  { group: 'Analgesics', name: 'Fentanyl', note: 'V ≈ 4 L/kg, t½ ≈ 7 h. 50 µg/h patch = 3.6 mg over 72 h, F ≈ 0.92. Effect above ≈ 1 ng/mL. Notice: the patch takes about 9–12 h to reach effect and lingers after removal.', V: 280, half: 7, mec: 0.001, mtc: 0.003, tau: 72,
    routes: { IV_BOLUS: { dose: 0.1 }, TRANSDERMAL: { dose: 3.6, F: 0.92, T: 72 } } },
  { group: 'CNS and antiemetic', name: 'Midazolam', note: 'V ≈ 1 L/kg, t½ ≈ 2.5 h, IM F ≈ 0.9, oral F ≈ 0.4, buccal F ≈ 0.75. Sedation above ≈ 0.04 mg/L. Notice: buccal is nearly as fast as IM, without a needle.', V: 70, half: 2.5, mec: 0.04, mtc: null, tau: 6,
    routes: { IV_BOLUS: { dose: 5 }, IM: { dose: 5, F: 0.9, ka: 3, tlag: 0 }, SUBLINGUAL: { dose: 10, F: 0.75, ka: 4, tlag: 0 }, ORAL: { dose: 15, F: 0.4, ka: 3, tlag: 0.2 } } },
  { group: 'CNS and antiemetic', name: 'Ondansetron', note: 'V ≈ 2.3 L/kg, t½ ≈ 4 h, oral F ≈ 0.6, IM F ≈ 1. Notice: oral and IM give similar AUCs per mg, but IM peaks faster.', V: 160, half: 4, mec: null, mtc: null, tau: 8,
    routes: { IV_BOLUS: { dose: 8 }, ORAL: { dose: 8, F: 0.6, ka: 1.5, tlag: 0 }, IM: { dose: 4, F: 1, ka: 4, tlag: 0 } } },
  { group: 'Teaching cases', name: 'Flip-flop kinetics', note: 'Elimination t½ = 2 h, but the slow-release oral form has ka = 0.1 h⁻¹ (absorption t½ ≈ 7 h). Notice on semi-log: the oral terminal slope shows absorption, not elimination.', V: 20, half: 2, mec: null, mtc: null, tau: 12,
    routes: { IV_BOLUS: { dose: 100 }, ORAL: { dose: 100, F: 0.9, ka: 0.1, tlag: 0 } } },
  { group: 'Teaching cases', name: 'Custom drug (all routes)', note: 'Set any values. Units: mg, L, h, mg/L.', V: 20, half: 5, mec: null, mtc: null, tau: 8,
    routes: { IV_BOLUS: { dose: 100 }, IV_INFUSION: { dose: 100, T: 1 }, ORAL: { dose: 100, F: 0.7, ka: 1, tlag: 0 }, SUBLINGUAL: { dose: 100, F: 0.7, ka: 6, tlag: 0 }, RECTAL: { dose: 100, F: 0.6, ka: 1, tlag: 0.2 },
      IM: { dose: 100, F: 1, ka: 3, tlag: 0 }, SC: { dose: 100, F: 0.9, ka: 1.5, tlag: 0 }, TRANSDERMAL: { dose: 100, F: 0.9, T: 24 } } },
];

// ---------- Plotly theme (reads the page's resolved colours) ----------
function colorOf(v) { const p = document.createElement('i'); p.style.color = `var(${v})`; document.body.appendChild(p); const c = getComputedStyle(p).color; p.remove(); return c; }
function layout(o = {}) {
  const ink = colorOf('--ink'), line = colorOf('--line');
  const ax = (a, title) => Object.assign({ gridcolor: line, zerolinecolor: line, linecolor: line, title: { text: title }, automargin: true }, a);
  return {
    paper_bgcolor: 'rgba(0,0,0,0)', plot_bgcolor: 'rgba(0,0,0,0)', font: { family: 'Inter, sans-serif', size: 13, color: ink },
    margin: { l: 56, r: 12, t: o.t ?? 8, b: 44 }, showlegend: o.legend !== false,
    legend: { orientation: 'h', y: 1.0, yanchor: 'bottom', x: 0 }, hovermode: o.hover || 'closest',
    xaxis: ax(o.x || {}, o.xt || 'Time (h)'),
    yaxis: ax(Object.assign(o.log ? { type: 'log', dtick: 1, tickformat: '~g' } : { rangemode: 'tozero' }, o.y || {}), o.yt || 'Concentration (mg/L)'),
    shapes: o.shapes || [], annotations: o.ann || [],
  };
}
const CFG = { responsive: true, displaylogo: false, modeBarButtonsToRemove: ['lasso2d', 'select2d'], toImageButtonOptions: { format: 'png', scale: 3 } };
const draw = (el, traces, lay) => Plotly.react(el, traces, lay, CFG);

function seg(id, onChange) {
  const el = $(id);
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    el.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    onChange(b.dataset.v);
  });
  return () => el.querySelector('.on').dataset.v;
}

// =====================================================================
// 1. ROUTES LAB
// =====================================================================
const lab = { model: '1cpt', scale: 'linear', p1: {}, p2: {}, routes: {} };

function loadPreset(i) {
  const P = PRESETS[i];
  lab.p1 = { V: P.V, half: P.half };
  const k = Math.LN2 / P.half, V1 = P.V * 0.4, k21 = Math.max(4 * k, 0.3);
  lab.p2 = P.p2 ? { ...P.p2 } : { V1, k10: (k * P.V) / V1, k12: k21 * (P.V / V1 - 1), k21 };
  lab.model = P.model || '1cpt';
  document.querySelectorAll('#modelSeg button').forEach((b) => b.classList.toggle('on', b.dataset.v === lab.model));
  lab.routes = {};
  for (const r in ROUTES) lab.routes[r] = Object.assign({ on: !!P.routes[r], dose: Object.values(P.routes)[0].dose }, DEF[r], P.routes[r] || {});
  $('mec').value = P.mec ?? ''; $('mtc').value = P.mtc ?? ''; $('tau').value = P.tau;
  $('presetNote').textContent = P.note;
  buildSliders(); buildRoutes(); renderLab();
}

function slider(key, label, unit, min, max, val, set) {
  const toPos = (v) => Math.round((1000 * Math.log(v / min)) / Math.log(max / min));
  const fromPos = (x) => min * Math.pow(max / min, x / 1000);
  const id = 'sl_' + key;
  return { html: `<div class="slider"><div class="top"><label for="${id}">${label}</label><output id="o_${id}">${fx(val)} ${unit}</output></div><input type="range" id="${id}" min="0" max="1000" value="${toPos(val)}"></div>`,
    bind() { $(id).addEventListener('input', (e) => { const v = fromPos(+e.target.value); set(v); $('o_' + id).textContent = `${fx(v)} ${unit}`; renderLab(); }); } };
}
function buildSliders() {
  const P = PRESETS[$('preset').value], s = [];
  if (lab.model === '1cpt') {
    s.push(slider('V', 'Volume of distribution, V', 'L', P.V / 5, P.V * 5, lab.p1.V, (v) => (lab.p1.V = v)));
    s.push(slider('half', 'Elimination half-life, t½', 'h', P.half / 5, P.half * 5, lab.p1.half, (v) => (lab.p1.half = v)));
  } else {
    const q = lab.p2;
    s.push(slider('V1', 'Central volume, V1', 'L', q.V1 / 10, q.V1 * 10, q.V1, (v) => (q.V1 = v)));
    s.push(slider('k10', 'Elimination, k10', 'h⁻¹', q.k10 / 10, q.k10 * 10, q.k10, (v) => (q.k10 = v)));
    s.push(slider('k12', 'Central → peripheral, k12', 'h⁻¹', q.k12 / 10, q.k12 * 10, q.k12, (v) => (q.k12 = v)));
    s.push(slider('k21', 'Peripheral → central, k21', 'h⁻¹', q.k21 / 10, q.k21 * 10, q.k21, (v) => (q.k21 = v)));
  }
  $('paramSliders').innerHTML = s.map((x) => x.html).join('') + '<p class="note" id="derived"></p>';
  s.forEach((x) => x.bind());
}
function buildRoutes() {
  const fld = (r, k, label, step) => `<label>${label}<input type="number" step="${step}" min="0" data-r="${r}" data-k="${k}" value="${lab.routes[r][k]}"></label>`;
  $('routeBoxes').innerHTML = Object.entries(ROUTES).map(([r, R]) => {
    const q = lab.routes[r], f = [fld(r, 'dose', 'Dose mg', 'any')];
    if (R.type === 'first') f.push(fld(r, 'F', 'F', '0.01'), fld(r, 'ka', 'ka h⁻¹', 'any'), fld(r, 'tlag', 'tlag h', 'any'));
    if (r === 'IV_INFUSION') f.push(fld(r, 'T', 'Duration h', 'any'));
    if (r === 'TRANSDERMAL') f.push(fld(r, 'F', 'F', '0.01'), fld(r, 'T', 'Wear h', 'any'));
    return `<div class="route ${q.on ? '' : 'off'}" style="--c:${R.color}"><label class="chk"><input type="checkbox" data-r="${r}" data-k="on" ${q.on ? 'checked' : ''}>${R.label}</label><div class="rp">${f.join('')}</div></div>`;
  }).join('');
}
$('routeBoxes').addEventListener('input', (e) => {
  const { r, k } = e.target.dataset; if (!r) return;
  if (k === 'on') { lab.routes[r].on = e.target.checked; e.target.closest('.route').classList.toggle('off', !e.target.checked); }
  else { const v = parseFloat(e.target.value); if (!(v >= 0)) return; lab.routes[r][k] = v; }
  renderLab();
});

const labParams = () => (lab.model === '1cpt' ? { V: lab.p1.V, k: Math.LN2 / lab.p1.half } : lab.p2);
const engineRoute = (r, q) => { const t = ROUTES[r].type; return t === 'bolus' ? { type: 'bolus' } : t === 'zero' ? { type: 'zero', T: q.T, F: r === 'IV_INFUSION' ? 1 : q.F } : { type: 'first', ka: q.ka, F: q.F, tlag: q.tlag }; };

function renderLab() {
  const p = labParams(), m = lab.model, terms = PK.terms(m, p);
  const mec = parseFloat($('mec').value) || null, mtc = parseFloat($('mtc').value) || null;
  const multi = $('multi').checked, tau = Math.max(parseFloat($('tau').value) || 8, 0.1), n = Math.min(Math.max(parseInt($('ndose').value, 10) || 2, 2), 60);
  const on = Object.keys(ROUTES).filter((r) => lab.routes[r].on && lab.routes[r].dose > 0);
  const slow = Math.min(...terms.map((t) => t.l), ...on.filter((r) => ROUTES[r].type === 'first').map((r) => lab.routes[r].ka || 1e9));
  const extra = Math.max(0, ...on.map((r) => (lab.routes[r].T || 0) + (lab.routes[r].tlag || 0)));
  const tail = Math.min((5 * Math.LN2) / slow, 24 * 10);
  const tEnd = Math.min(multi ? (n - 1) * tau + Math.max(tau, tail) : extra + tail, 24 * 21);

  // derived parameter line
  $('derived').textContent = m === '1cpt'
    ? `k = ${fx(p.k)} h⁻¹ · CL = ${fx(p.V * p.k)} L/h`
    : `α = ${fx(terms[0].l)}, β = ${fx(terms[1].l)} h⁻¹ · t½β = ${fx(Math.LN2 / terms[1].l)} h · CL = ${fx(p.V1 * p.k10)} L/h · Vss = ${fx(p.V1 * (1 + p.k12 / p.k21))} L`;

  let ts = PK.grid(0, tEnd, 900);
  if (multi) for (let i = 1; i < n; i++) ts.push(i * tau - 1e-6, i * tau);
  ts = ts.sort((a, b) => a - b);
  const reg = multi ? { n, tau } : null;
  const traces = on.map((r) => {
    const q = lab.routes[r];
    return { x: ts, y: PK.simulate(m, p, engineRoute(r, q), q.dose, ts, reg), name: ROUTES[r].label, mode: 'lines', line: { color: ROUTES[r].color, width: 2.6 }, hovertemplate: '%{y:.4g} mg/L at %{x:.2f} h<extra>' + ROUTES[r].label + '</extra>' };
  });
  const shapes = [], ann = [];
  if (mec) { shapes.push({ type: 'rect', xref: 'paper', x0: 0, x1: 1, y0: mec, y1: mtc || mec, fillcolor: 'rgba(47,158,68,.10)', line: { width: 0 } }, { type: 'line', xref: 'paper', x0: 0, x1: 1, y0: mec, y1: mec, line: { color: '#2f9e44', dash: 'dash', width: 1.2 } }); ann.push({ xref: 'paper', x: 1, y: mec, text: 'MEC', showarrow: false, xanchor: 'right', yanchor: 'bottom', font: { size: 12, color: '#2f9e44' } }); }
  if (mtc) { shapes.push({ type: 'line', xref: 'paper', x0: 0, x1: 1, y0: mtc, y1: mtc, line: { color: '#e03131', dash: 'dash', width: 1.2 } }); ann.push({ xref: 'paper', x: 1, y: mtc, text: 'MTC', showarrow: false, xanchor: 'right', yanchor: 'bottom', font: { size: 12, color: '#e03131' } }); }
  if (mec && !mtc) shapes[0].y1 = Math.max(...traces.flatMap((t) => t.y), mec) * 1.05;
  const log = lab.scale === 'log';
  draw($('labPlot'), traces, layout({ log, shapes, ann, hover: 'x unified', y: log ? {} : {} }));
  $('labAxisNote').textContent = log ? 'A straight terminal line on semi-log = first-order elimination; its slope is the same for every route.' : '';

  // table
  const S = on.map((r) => {
    const q = lab.routes[r], er = engineRoute(r, q);
    const s = PK.routeSummary(m, p, er, q.dose, Math.max(tEnd, extra + tail), mec, mtc);
    const F = er.type === 'bolus' ? 1 : er.F;
    return { r, q, s, F, ss: multi ? PK.regimenSummary(m, p, er, q.dose, tau, n) : null };
  });
  const bestWin = mec ? S.reduce((b, x) => (!b || x.s.tWindow > b.s.tWindow ? x : b), null) : null;
  const head = ['Route', 'Dose (mg)', 'F', 'Cmax (mg/L)', 'Tmax (h)', 'AUC0-∞ (mg·h/L)', 'AUC/dose'];
  if (mec) head.push('Onset (h)', 'In window (h)'); if (mtc) head.push('Above MTC (h)');
  if (multi) head.push('Cmax,ss', 'Cmin,ss', 'Cavg,ss', 'Rac', 'Fluct. %');
  $('labTable').innerHTML = `<thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${S.map(({ r, q, s, F, ss }) => {
    const c = [`<td><span class="swatch" style="--c:${ROUTES[r].color}"></span>${ROUTES[r].label}</td>`, q.dose, F, s.Cmax, s.Tmax, s.AUC, s.AUC / q.dose].map((v, i) => (i ? `<td>${fx(v)}</td>` : v));
    if (mec) c.push(`<td>${s.onset == null ? 'never' : fx(s.onset)}</td>`, `<td class="${bestWin && bestWin.r === r ? 'key' : ''}">${fx(s.tWindow)}</td>`);
    if (mtc) c.push(`<td>${fx(s.tToxic)}</td>`);
    if (ss) c.push(...[ss.CmaxSS, ss.CminSS, ss.CavgSS, ss.Rac, ss.fluctuation].map((v) => `<td>${fx(v)}</td>`));
    return `<tr>${c.join('')}</tr>`;
  }).join('')}</tbody>`;

  // one-sentence finding
  if (!S.length) { $('labInsight').textContent = 'Switch on at least one route.'; return; }
  const top = S.reduce((a, b) => (b.s.Cmax > a.s.Cmax ? b : a)), slowest = S.reduce((a, b) => (b.s.Tmax > a.s.Tmax ? b : a));
  let msg = `<b>${esc(ROUTES[top.r].label)}</b> gives the highest peak (<mark>${fx(top.s.Cmax)} mg/L</mark>)`;
  if (slowest.r !== top.r) msg += `; <b>${esc(ROUTES[slowest.r].label)}</b> peaks last, at ${fx(slowest.s.Tmax)} h`;
  msg += '.';
  if (bestWin && bestWin.s.tWindow > 0) msg += ` Longest time inside the therapeutic window: <b>${esc(ROUTES[bestWin.r].label)}</b>, <mark>${fx(bestWin.s.tWindow)} h</mark>.`;
  if (multi) msg += ` After ${n} doses every ${fx(tau)} h, accumulation ratio = <mark>${fx(S[0].ss.Rac)}</mark>.`;
  $('labInsight').innerHTML = msg;
}

$('preset').innerHTML = [...new Set(PRESETS.map((P) => P.group))].map((g) => `<optgroup label="${esc(g)}">${PRESETS.map((P, i) => (P.group === g ? `<option value="${i}">${esc(P.name)}</option>` : '')).join('')}</optgroup>`).join('');
$('preset').addEventListener('change', (e) => loadPreset(+e.target.value));
$('labReset').addEventListener('click', () => loadPreset(+$('preset').value));
seg('modelSeg', (v) => { lab.model = v; buildSliders(); renderLab(); });
seg('labScale', (v) => { lab.scale = v; renderLab(); });
['mec', 'mtc', 'tau', 'ndose'].forEach((id) => $(id).addEventListener('input', renderLab));
$('multi').addEventListener('change', (e) => { $('multiBox').hidden = !e.target.checked; renderLab(); });

// =====================================================================
// 2. ANALYSE DATA (NCA)
// =====================================================================
const ds = { name: '', profiles: [] };

function parseCSV(text) {
  const lines = text.trim().split(/\r?\n/).filter((l) => l.trim());
  const sep = lines[0].includes('\t') ? '\t' : lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
  const H = lines[0].split(sep).map((h) => h.trim().toLowerCase());
  const col = (re) => H.findIndex((h) => re.test(h));
  const ci = { s: col(/^(subj|id|animal|patient|rat|rabbit)/), r: col(/^route/), d: col(/^dose/), t: col(/^time/), c: col(/^(conc|cp\b|c\b|plasma)/), i: col(/^(tinf|t_inf|dur|infusion)/) };
  if (ci.t < 0 || ci.c < 0) throw new Error('Need at least "Time" and "Conc" columns.');
  const uT = +$('uTime').value, uC = +$('uConc').value, uD = +$('uDose').value, bad = new Set();
  const rows = lines.slice(1).map((l) => {
    const f = l.split(sep).map((x) => x.trim());
    const raw = f[ci.c] ?? '', route = ci.r >= 0 ? normRoute(f[ci.r]) : 'ORAL';
    if (!route) bad.add(f[ci.r]);
    return { subject: ci.s >= 0 ? f[ci.s] : 'S1', route, dose: ci.d >= 0 ? parseFloat(f[ci.d]) * uD : NaN, time: parseFloat(f[ci.t]) * uT,
      conc: /blq|bql|<|nd|lloq/i.test(raw) || raw === '' ? null : parseFloat(raw) * uC, tinf: ci.i >= 0 && f[ci.i] ? parseFloat(f[ci.i]) * uT : null };
  }).filter((r) => r.route && Number.isFinite(r.time) && (r.conc === null || Number.isFinite(r.conc)));
  return { rows, warn: bad.size ? `Unknown route(s) skipped: ${[...bad].join(', ')}. Use IV_BOLUS, IV_INFUSION, ORAL, SUBLINGUAL, RECTAL, IM, SC, TRANSDERMAL.` : ci.r < 0 ? 'No Route column: treated as oral.' : '' };
}

function analyse() {
  let parsed;
  try { parsed = parseCSV($('csv').value); } catch (e) { $('parseMsg').textContent = e.message; return; }
  const g = new Map();
  for (const r of parsed.rows) { const k = r.subject + '|' + r.route; if (!g.has(k)) g.set(k, []); g.get(k).push(r); }
  ds.profiles = [...g.values()].map((rs) => {
    rs.sort((a, b) => a.time - b.time);
    const { route, subject } = rs[0], dose = rs.find((x) => Number.isFinite(x.dose))?.dose ?? null, tinf = rs.find((x) => x.tinf)?.tinf ?? null;
    const clean = PK.applyBLQ(rs.map((x) => x.time), rs.map((x) => x.conc));
    const res = PK.nca(clean.t, clean.c, { dose, route: ROUTES[route].nca, tinf });
    return { id: `${subject} · ${ROUTES[route].label}`, subject, route, dose, tinf, t: clean.t, c: clean.c, nBLQ: rs.filter((x) => x.conc === null).length, res };
  }).sort((a, b) => a.subject.localeCompare(b.subject, undefined, { numeric: true }) || Object.keys(ROUTES).indexOf(a.route) - Object.keys(ROUTES).indexOf(b.route));
  const nBLQ = ds.profiles.reduce((s, p) => s + p.nBLQ, 0);
  $('parseMsg').textContent = `${parsed.rows.length} rows · ${ds.profiles.length} profiles${nBLQ ? ` · ${nBLQ} BLQ values (pre-Cmax → 0, post-Cmax → dropped)` : ''}. ${parsed.warn}`;
  const opts = ds.profiles.map((p, i) => `<option value="${i}">${esc(p.id)}</option>`).join('');
  $('profile').innerHTML = opts; $('fitProfile').innerHTML = opts;
  renderNCA(); fitDirty = true; if (!$('tab-fit').hidden) runFit();
}

function renderProfile() {
  const P = ds.profiles[+$('profile').value]; if (!P) return;
  const R = ROUTES[P.route], r = P.res, inL = new Set(r.lambdaTimes);
  const obs = { x: P.t, y: P.c, mode: 'markers+lines', name: 'Observed', line: { color: R.color, width: 1.5 }, marker: { color: R.color, size: 7 } };
  const lam = { x: P.t.filter((t) => inL.has(t)), y: P.c.filter((_, i) => inL.has(P.t[i])), mode: 'markers', name: 'λz points', marker: { size: 14, color: 'rgba(0,0,0,0)', line: { color: colorOf('--ink'), width: 2 } } };
  const tr = [obs, lam];
  if (r.lambdaZ) { const xs = PK.grid(r.lambdaTimes[0], r.Tlast, 30); tr.push({ x: xs, y: xs.map((t) => Math.exp(r.lambdaIntercept - r.lambdaZ * t)), mode: 'lines', name: `λz = ${fx(r.lambdaZ)} h⁻¹`, line: { dash: 'dot', color: colorOf('--ink'), width: 1.5 } }); }
  draw($('ncaLin'), tr, layout({ legend: false }));
  draw($('ncaLog'), tr.map((t) => ({ ...t, y: t.y.map((v) => (v > 0 ? v : null)) })), layout({ log: true, legend: false, yt: 'ln scale', ann: r.lambdaZ ? [{ xref: 'paper', yref: 'paper', x: 1, y: 1, xanchor: 'right', yanchor: 'top', showarrow: false, text: `t½ = ${fx(r.half)} h · R²adj = ${fx(r.adjR2)} · n = ${r.nLambda}` }] : [] }));
}

function byRoute() { const m = {}; ds.profiles.forEach((p) => (m[p.route] = m[p.route] || []).push(p)); return m; }

function meanTraces(log) {
  return Object.entries(byRoute()).map(([route, ps]) => {
    const T = [...new Set(ps.flatMap((p) => p.t))].sort((a, b) => a - b);
    const pts = T.map((t) => ps.map((p) => p.c[p.t.indexOf(t)]).filter((v) => v != null && (log ? v > 0 : v >= 0) && Number.isFinite(v)));
    const keep = T.map((_, i) => pts[i].length > 0);
    return { x: T.filter((_, i) => keep[i]), y: pts.filter((_, i) => keep[i]).map(mean), error_y: { type: 'data', array: pts.filter((_, i) => keep[i]).map(sd), thickness: 1.2, width: 3, color: ROUTES[route].color },
      mode: 'lines+markers', name: `${ROUTES[route].label} (n=${ps.length})`, line: { color: ROUTES[route].color, width: 2.2 }, marker: { color: ROUTES[route].color, size: 6 } };
  });
}
let meanScale = 'log';
const renderMean = (el = $('meanPlot'), log = meanScale === 'log') => draw(el, meanTraces(log), layout({ log }));

const NCA_COLS = [['Cmax', 'Cmax (mg/L)'], ['Tmax', 'Tmax (h)'], ['C0', 'C0 (mg/L)'], ['AUCt', 'AUC0-t'], ['AUCinf', 'AUC0-∞'], ['extrap', '%Extrap'], ['lambdaZ', 'λz (h⁻¹)'], ['half', 't½ (h)'], ['adjR2', 'R²adj'], ['nLambda', 'n λz'], ['MRT', 'MRT (h)'], ['CL', 'CL or CL/F (L/h)'], ['Vz', 'Vz or Vz/F (L)'], ['Vss', 'Vss (L)']];
function ncaTableHTML() {
  return `<thead><tr><th>Profile</th><th>Dose (mg)</th>${NCA_COLS.map(([, h]) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${ds.profiles.map((p) =>
    `<tr><td><span class="swatch" style="--c:${ROUTES[p.route].color}"></span>${esc(p.id)}</td><td>${fx(p.dose)}</td>${NCA_COLS.map(([k]) => `<td${k === 'extrap' && p.res.extrap > 20 ? ' style="color:var(--warn);font-weight:700" title="More than 20% extrapolated: AUC0-∞ unreliable"' : ''}>${fx(p.res[k])}</td>`).join('')}</tr>`).join('')}</tbody>`;
}
function summaryRows() {
  const ms = (a) => (a.length ? `${fx(mean(a))} ± ${fx(sd(a))}` : '–');
  return Object.entries(byRoute()).map(([route, ps]) => {
    const v = (k) => ps.map((p) => p.res[k]).filter(Number.isFinite), tm = v('Tmax');
    return { route, n: ps.length, Cmax: ms(v('Cmax')), Tmax: tm.length ? `${fx(median(tm))} (${fx(Math.min(...tm))}–${fx(Math.max(...tm))})` : '–', AUCinf: ms(v('AUCinf')), half: ms(v('half')), CL: ms(v('CL')), Vz: ms(v('Vz')), halves: v('half') };
  });
}
function summaryHTML() {
  return `<thead><tr><th>Route</th><th>n</th><th>Cmax (mg/L)</th><th>Tmax (h) median (range)</th><th>AUC0-∞ (mg·h/L)</th><th>t½ (h)</th><th>CL(/F) (L/h)</th><th>Vz(/F) (L)</th></tr></thead><tbody>${summaryRows().map((s) =>
    `<tr><td><span class="swatch" style="--c:${ROUTES[s.route].color}"></span>${ROUTES[s.route].label}</td><td>${s.n}</td><td>${s.Cmax}</td><td>${s.Tmax}</td><td>${s.AUCinf}</td><td>${s.half}</td><td>${s.CL}</td><td>${s.Vz}</td></tr>`).join('')}</tbody>`;
}
function bioavailability() {
  const subj = {}; ds.profiles.forEach((p) => ((subj[p.subject] = subj[p.subject] || {})[p.route] = p));
  const ev = [...new Set(ds.profiles.filter((p) => ROUTES[p.route].nca === 'ev').map((p) => p.route))];
  const rows = [];
  for (const [s, rs] of Object.entries(subj)) {
    const iv = rs.IV_BOLUS || rs.IV_INFUSION; if (!iv || !iv.res.AUCinf || !iv.dose) continue;
    rows.push({ s, F: ev.map((r) => (rs[r] && rs[r].res.AUCinf && rs[r].dose ? (100 * rs[r].res.AUCinf * iv.dose) / (iv.res.AUCinf * rs[r].dose) : null)) });
  }
  return { ev, rows, means: ev.map((_, j) => rows.map((r) => r.F[j]).filter(Number.isFinite)) };
}
function bioHTML() {
  const b = bioavailability();
  if (!b.ev.length || !b.rows.length) return '<tbody><tr><td>Needs an IV profile and an extravascular profile in the same subject.</td></tr></tbody>';
  return `<thead><tr><th>Subject</th>${b.ev.map((r) => `<th>F ${ROUTES[r].label} (%)</th>`).join('')}</tr></thead><tbody>${b.rows.map((r) => `<tr><td>${esc(r.s)}</td>${r.F.map((v) => `<td>${fx(v)}</td>`).join('')}</tr>`).join('')}<tr><td><b>Mean ± SD</b></td>${b.means.map((a) => `<td class="key">${a.length ? `${fx(mean(a))} ± ${fx(sd(a))}` : '–'}</td>`).join('')}</tr></tbody>`;
}
function dataFinding() {
  const nS = new Set(ds.profiles.map((p) => p.subject)).size, routes = Object.keys(byRoute());
  let msg = `${nS} subject${nS > 1 ? 's' : ''} × ${routes.length} route${routes.length > 1 ? 's' : ''}.`;
  const b = bioavailability();
  if (b.rows.length && b.ev.length) msg += ` Mean absolute bioavailability: ${b.ev.map((r, j) => `${esc(ROUTES[r].label)} <mark>${b.means[j].length ? fx(mean(b.means[j])) : '–'}%</mark>`).join(', ')}.`;
  const hs = summaryRows().filter((s) => s.halves.length).map((s) => [s.route, mean(s.halves)]);
  if (hs.length > 1) {
    const vals = hs.map((h) => h[1]), spread = (Math.max(...vals) - Math.min(...vals)) / mean(vals);
    msg += spread < 0.25 ? ` Mean t½ is similar across routes (${vals.map(fx).join(', ')} h): elimination does not depend on the route.`
      : ` Mean t½ differs across routes (${hs.map(([r, v]) => `${esc(ROUTES[r].label)} ${fx(v)} h`).join(', ')}): a much longer apparent t½ after an extravascular route suggests flip-flop kinetics (ka < k).`;
  }
  return msg;
}
function renderNCA() {
  if (!ds.profiles.length) return;
  renderProfile(); renderMean();
  $('ncaTable').innerHTML = ncaTableHTML(); $('routeSummary').innerHTML = summaryHTML(); $('bioTable').innerHTML = bioHTML();
  $('dataInsight').innerHTML = dataFinding();
}

function loadText(name, text) { ds.name = name; $('csv').value = text; analyse(); }
$('sample').innerHTML = Object.keys(window.SAMPLES).map((k) => `<option>${esc(k)}</option>`).join('') + '<option value="">— your uploaded file —</option>';
$('sample').addEventListener('change', (e) => { if (e.target.value) { ['uTime', 'uConc', 'uDose'].forEach((id) => ($(id).selectedIndex = 0)); loadText(e.target.value, window.SAMPLES[e.target.value]); } });
$('file').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const text = /\.xlsx?$/i.test(f.name) ? (() => { return f.arrayBuffer().then((b) => { const wb = XLSX.read(b); return XLSX.utils.sheet_to_csv(wb.Sheets[wb.SheetNames[0]]); }); })() : f.text();
    $('sample').value = ''; loadText(f.name, await text);
  } catch (err) { $('parseMsg').textContent = 'Could not read file: ' + err.message; }
});
['uTime', 'uConc', 'uDose'].forEach((id) => $(id).addEventListener('change', analyse));
$('applyCsv').addEventListener('click', analyse);
$('profile').addEventListener('change', renderProfile);
seg('meanScale', (v) => { meanScale = v; renderMean(); });
function download(name, text) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }
$('dlNca').addEventListener('click', () => download('nca-results.csv', ['Profile,Subject,Route,Dose_mg,' + NCA_COLS.map(([, h]) => `"${h}"`).join(','),
  ...ds.profiles.map((p) => [`"${p.id}"`, `"${p.subject}"`, p.route, p.dose ?? '', ...NCA_COLS.map(([k]) => (Number.isFinite(p.res[k]) ? p.res[k] : ''))].join(','))].join('\n')));
$('dlTemplate').addEventListener('click', () => download('pk-template.csv', 'Subject,Route,Dose_mg,Time_h,Conc_mgL,Tinf_h\nR1,IV_BOLUS,10,0.25,8.1,\nR1,IV_BOLUS,10,0.5,7.4,\nR1,ORAL,10,0.5,2.2,\nR1,ORAL,10,1,3.9,\nR1,IV_INFUSION,10,0.5,3.0,1\nR1,ORAL,10,24,BLQ,\n'));

// =====================================================================
// 3. MODEL FITTING
// =====================================================================
let fitDirty = true, lastFit = null;
const PNAME = { V: 'V (L)', k: 'k (h⁻¹)', ka: 'ka (h⁻¹)', tlag: 'tlag (h)', V1: 'V1 (L)', k10: 'k10 (h⁻¹)', k12: 'k12 (h⁻¹)', k21: 'k21 (h⁻¹)' };
function fitRoute(P) { const R = ROUTES[P.route]; return R.type === 'zero' ? { type: 'zero', T: P.tinf || (P.route === 'TRANSDERMAL' ? 24 : 1) } : { type: R.type }; }
function doFit(P, model) { return PK.fit(model, fitRoute(P), P.t, P.c, P.dose || 1, $('fitW').value, { tlag: $('fitLag').checked }); }

function runFit() {
  const P = ds.profiles[+$('fitProfile').value]; if (!P) return;
  const model = $('fitModel').value;
  $('fitInsight').textContent = 'Fitting…'; $('compareOut').innerHTML = '';
  setTimeout(() => {
    const f = doFit(P, model), R = ROUTES[P.route], ev = R.type !== 'bolus' && P.route !== 'IV_INFUSION';
    lastFit = { P, f, model }; fitDirty = false;
    const tEnd = Math.max(...P.t), xs = PK.grid(0, tEnd, 400), fr = fitRoute(P), rr = fr.type === 'first' ? { ...fr, ka: f.params.ka, tlag: f.params.tlag || 0, F: 1 } : fr;
    const ys = PK.simulate(model, f.params, rr, P.dose || 1, xs);
    draw($('fitPlot'), [{ x: f.obs.map((d) => d.t), y: f.obs.map((d) => d.c), mode: 'markers', name: 'Observed', marker: { color: R.color, size: 8 } },
      { x: xs, y: ys, mode: 'lines', name: `${model === '1cpt' ? '1' : '2'}-compartment fit`, line: { color: colorOf('--ink'), width: 2 } }], layout({ log: true }));
    const mx = Math.max(...f.obs.map((d) => d.c), ...f.pred);
    draw($('ovpPlot'), [{ x: f.pred, y: f.obs.map((d) => d.c), mode: 'markers', marker: { color: R.color, size: 8 }, name: 'points' }, { x: [0, mx], y: [0, mx], mode: 'lines', line: { dash: 'dot', color: colorOf('--mute') }, name: 'line of identity' }],
      layout({ xt: 'Predicted (mg/L)', yt: 'Observed (mg/L)', legend: false }));
    draw($('resPlot'), [{ x: f.obs.map((d) => d.t), y: f.wres, mode: 'markers', marker: { color: R.color, size: 8 }, name: 'WRES' }],
      layout({ yt: 'Weighted residual', legend: false, y: { rangemode: 'normal', zeroline: true, zerolinewidth: 2 } }));
    $('fitTable').innerHTML = `<thead><tr><th>Parameter</th><th>Estimate</th><th>SE</th><th>CV %</th><th>95% CI</th></tr></thead><tbody>${f.estimates.map((e) => {
      const nm = ev && (e.name === 'V' || e.name === 'V1') ? PNAME[e.name].replace(' (L)', '/F (L)') : PNAME[e.name];
      return `<tr><td>${nm}</td><td>${fx(e.value)}</td><td>${fx(e.se)}</td><td${e.cv > 50 ? ' style="color:var(--warn)"' : ''}>${fx(e.cv)}</td><td>${fx(e.lo)} – ${fx(e.hi)}</td></tr>`;
    }).join('')}</tbody>`;
    $('fitSecondary').innerHTML = `<tbody>${Object.entries(f.secondary).map(([k, v]) => `<tr><td>${esc(ev ? k.replace('CL (', 'CL/F (').replace('Vss (', 'Vss/F (') : k)}</td><td>${fx(v)}</td></tr>`).join('')}</tbody>`;
    $('fitGof').innerHTML = [['R²', f.R2], ['AIC', f.AIC], ['BIC', f.BIC], ['WSSR', f.WSSR], ['n points', f.n]].map(([k, v]) => `<div class="kpi"><span>${k}</span><b>${fx(v)}</b></div>`).join('');
    // runs test on residual signs: few runs = systematic misfit
    const signs = f.wres.map((r) => r > 0), runs = 1 + signs.slice(1).filter((s, i) => s !== signs[i]).length;
    const trend = f.n >= 8 && runs <= Math.floor(f.n / 3);
    const half = f.secondary['t½ (h)'] ?? f.secondary['t½β (h)'];
    $('fitInsight').innerHTML = `${model === '1cpt' ? '1' : '2'}-compartment, ${esc($('fitW').selectedOptions[0].text)} weighting: t½${model === '2cpt' ? 'β' : ''} = <mark>${fx(half)} h</mark>, R² = ${fx(f.R2)}. `
      + (trend ? `Residuals form only ${runs} runs of the same sign: a systematic misfit. ${model === '1cpt' ? 'Try the 2-compartment model.' : ''}` : 'Residuals scatter randomly around zero.')
      + (ROUTES[P.route].type === 'first' && !$('fitLag').checked ? ' If absorption starts late, tick “Fit lag time” and keep it only if AIC falls.' : '');
  }, 20);
}
['fitProfile', 'fitModel', 'fitW', 'fitLag'].forEach((id) => $(id).addEventListener('change', runFit));
$('fitCompare').addEventListener('click', () => {
  const P = ds.profiles[+$('fitProfile').value]; if (!P) return;
  $('compareOut').innerHTML = '<p class="note">Fitting both models…</p>';
  setTimeout(() => {
    const a = doFit(P, '1cpt'), b = doFit(P, '2cpt'), d = a.AIC - b.AIC, win = d > 2 ? '2cpt' : '1cpt';
    $('compareOut').innerHTML = `<b>Model comparison</b><div class="scroll"><table class="num"><thead><tr><th>Model</th><th>Parameters</th><th>WSSR</th><th>R²</th><th>AIC</th><th>BIC</th></tr></thead><tbody>${[['1cpt', a], ['2cpt', b]].map(([m, f]) =>
      `<tr><td class="${m === win ? 'win' : ''}">${m === '1cpt' ? '1' : '2'}-compartment${m === win ? ' ✓' : ''}</td><td>${f.k}</td><td>${fx(f.WSSR)}</td><td>${fx(f.R2)}</td><td>${fx(f.AIC)}</td><td>${fx(f.BIC)}</td></tr>`).join('')}</tbody></table></div>
      <p class="note">ΔAIC (1 − 2) = ${fx(d)}. The model with the lower AIC is preferred; a drop of more than 2 justifies the extra parameters.</p>`;
  }, 20);
});

// =====================================================================
// 4. REPORT (practical record)
// =====================================================================
['rName', 'rRoll', 'rDrug'].forEach((id) => { $(id).value = store.get(id) || ''; $(id).addEventListener('input', () => { store.set(id, $(id).value); renderReport(); }); });
$('rDate').value = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
$('rDate').addEventListener('input', renderReport);
$('printBtn').addEventListener('click', () => window.print());

function renderReport() {
  const b = bioavailability(), sr = summaryRows(), f = lastFit;
  const blank = (v) => (v ? esc(v) : '<span class="muted">________________</span>');
  const fitPart = f ? `<p>Profile <b>${esc(f.P.id)}</b> was fitted to a ${f.model === '1cpt' ? 'one' : 'two'}-compartment model (${esc($('fitW').selectedOptions[0].text)} weighting, Nelder–Mead least squares).</p>
    <div class="scroll"><table class="num"><thead><tr><th>Parameter</th><th>Estimate</th><th>CV %</th></tr></thead><tbody>${f.f.estimates.map((e) => `<tr><td>${PNAME[e.name]}</td><td>${fx(e.value)}</td><td>${fx(e.cv)}</td></tr>`).join('')}${Object.entries(f.f.secondary).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${fx(v)}</td><td></td></tr>`).join('')}</tbody></table></div>
    <p>Goodness of fit: R² = ${fx(f.f.R2)}, AIC = ${fx(f.f.AIC)}, BIC = ${fx(f.f.BIC)}.</p>` : '<p class="muted">Open the Model fitting tab to add a fitted model here.</p>';
  const Fs = b.ev.map((r, j) => (b.means[j].length ? `${ROUTES[r].label}: ${fx(mean(b.means[j]))} ± ${fx(sd(b.means[j]))}%` : null)).filter(Boolean);
  $('record').innerHTML = `
    <h1>Experiment 20: Pharmacokinetic studies and data analysis of drugs given by different routes of administration using software</h1>
    <div class="meta"><span>Name: ${blank($('rName').value)}</span><span>Roll no.: ${blank($('rRoll').value)}</span><span>Date: ${blank($('rDate').value)}</span><span>Drug: ${blank($('rDrug').value)}</span><span>Dataset: ${esc(ds.name || '–')}</span><span>Software: PK-Studio (open source)</span></div>
    <h2>Aim</h2><p>To study the pharmacokinetics of a drug given by different routes of administration, and to analyse plasma concentration–time data by non-compartmental and compartmental methods using software.</p>
    <h2>Objectives</h2><ol><li>Compare plasma concentration–time profiles after intravascular and extravascular administration.</li><li>Calculate Cmax, Tmax, AUC, t½, MRT, CL and V by non-compartmental analysis.</li><li>Calculate the absolute bioavailability (F) of each extravascular route.</li><li>Fit a one- or two-compartment model and judge the fit by residuals, R², AIC and BIC.</li></ol>
    <h2>Principle</h2><p>After an IV dose the whole dose reaches the systemic circulation at once (bolus) or at a constant rate (infusion). After oral, IM, SC or transdermal dosing the drug must first be absorbed, so the peak is lower and later, and only a fraction F reaches the circulation. Elimination is a property of the drug and the patient, not of the route, so the terminal half-life should be the same for every route unless absorption is slower than elimination (flip-flop kinetics).</p>
    <p>Non-compartmental analysis (NCA) uses the trapezoidal rule (linear-up / log-down) for AUC and log-linear regression of the terminal phase for λz. Compartmental analysis describes the body as one or two well-stirred compartments with first-order transfer and fits the model to the data by weighted least squares.</p>
    <h2>Requirements</h2><p>Computer with a web browser; PK-Studio; plasma concentration–time dataset (Subject, Route, Dose, Time, Conc).</p>
    <h2>Procedure</h2><ol><li>Routes lab: select the drug, switch on the routes, and observe the effect of dose, F, ka and infusion duration on Cmax, Tmax and AUC. Note the time each route spends inside the therapeutic window.</li><li>Analyse data: load the dataset, set the units, and inspect each profile on linear and semi-log axes; check the terminal points chosen for λz.</li><li>Record the NCA parameters and the route summary; calculate F for each extravascular route.</li><li>Model fitting: fit 1- and 2-compartment models with 1/Y² weighting; compare AIC/BIC and the residual plots.</li><li>Print this record.</li></ol>
    <h2>Observations</h2><div class="plot" id="repPlot"></div>
    <h3>NCA summary by route (mean ± SD; Tmax median, range)</h3><div class="scroll"><table class="num">${summaryHTML()}</table></div>
    <h3>Absolute bioavailability</h3><div class="scroll"><table class="num">${bioHTML()}</table></div>
    <h3>Compartmental model</h3>${fitPart}
    <h2>Result</h2><ul>${sr.map((s) => `<li>${ROUTES[s.route].label}: Cmax ${s.Cmax} mg/L, Tmax ${s.Tmax} h, AUC0-∞ ${s.AUCinf} mg·h/L, t½ ${s.half} h.</li>`).join('')}${Fs.length ? `<li>Absolute bioavailability: ${Fs.join('; ')}.</li>` : ''}</ul>
    <h2>Conclusion</h2><p>${dataFinding().replace(/<\/?mark>/g, '')} Intravascular administration gives complete and immediate availability; extravascular routes lower and delay the peak in proportion to their absorption rate and bioavailability.</p>
    <details><summary>Viva questions</summary><ol>
      <li>Why is AUC used to measure bioavailability? <span class="muted">It is proportional to the amount of drug reaching the circulation (AUC = F·D/CL).</span></li>
      <li>Why does the IV route give F = 1? <span class="muted">The full dose enters the systemic circulation with no absorption or first-pass loss.</span></li>
      <li>What is the log-down trapezoidal rule and why use it? <span class="muted">It assumes exponential decline between falling points, which the linear rule overestimates.</span></li>
      <li>When is AUC0-∞ unreliable? <span class="muted">When more than 20% of it is extrapolated beyond the last measured point.</span></li>
      <li>What is flip-flop kinetics? <span class="muted">When ka &lt; k the terminal slope reflects absorption, not elimination.</span></li>
      <li>Why weight by 1/Y²? <span class="muted">Assay error is roughly proportional to concentration; 1/Y² stops high values dominating the fit.</span></li>
      <li>How do AIC and BIC choose a model? <span class="muted">They reward a lower residual sum of squares but penalise extra parameters; lower is better.</span></li>
      <li>What determines the accumulation ratio on multiple dosing? <span class="muted">Rac = 1/(1 − e^(−kτ)): the dosing interval relative to the half-life.</span></li>
    </ol></details>`;
  if (ds.profiles.length) renderMean($('repPlot'), true);
}

// =====================================================================
// tabs, theme, boot
// =====================================================================
document.querySelector('.tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  document.querySelectorAll('.tabs button').forEach((x) => x.setAttribute('aria-selected', x === b));
  document.querySelectorAll('.tab').forEach((s) => (s.hidden = s.id !== 'tab-' + b.dataset.tab));
  if (b.dataset.tab === 'fit' && fitDirty) runFit();
  if (b.dataset.tab === 'report') renderReport();
  document.querySelectorAll('#tab-' + b.dataset.tab + ' .js-plotly-plot').forEach((p) => Plotly.Plots.resize(p));
});
const rerender = () => { renderLab(); renderNCA(); if (lastFit) runFit(); };
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', rerender);
new MutationObserver(rerender).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

loadPreset(0);
const first = Object.keys(window.SAMPLES)[0];
$('sample').value = first; loadText(first, window.SAMPLES[first]);
}
