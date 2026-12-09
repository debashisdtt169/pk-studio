# PK-Studio — M.Pharm Pharmacology Practical, Experiment 20

"Pharmacokinetic studies and data analysis of drugs given by different routes of
administration using software."

## Shape (keep it this simple)
- Static web app, no build step, no backend. Opens from `index.html`; hosted on GitHub Pages.
- `engine/pk.js` — all PK math, pure functions, no DOM. The only file with equations.
- `app.js` — UI only. Calls the engine, draws with Plotly (CDN, pinned version).
- `tests/pk.test.js` — `node --test tests/` against closed-form answers. Must pass before any change ships.
- `data/*.csv` — synthetic teaching datasets made by `tools/make_data.js` from known true parameters.

## PK rules (do not guess equations)
- Internal units: dose mg, time h, concentration mg/L (= µg/mL). Convert at the edges only.
- Linear model = sum of exponentials. Unit-impulse response of the central compartment:
  - 1-cpt: (1/V)·e^(−k·t)
  - 2-cpt: A·e^(−αt) + B·e^(−βt), A = (α−k21)/(V1(α−β)), B = (k21−β)/(V1(α−β))
- Inputs, all convolved analytically with each exponential term:
  - IV bolus: dose at t = 0.
  - Zero-order (IV infusion, transdermal/controlled release): rate F·D/T for duration T.
  - First-order (oral, IM, SC): F·D·ka·e^(−ka(t−tlag)); handle ka = λ limit.
- Multiple dosing: superposition of shifted single doses.
- NCA: linear-up / log-down trapezoid. λz = log-linear regression on the last ≥3 points after
  Cmax, choosing the set with best adjusted R² (ties → more points). IV bolus C0 by back-
  extrapolating the first two points. Report Cmax, Tmax, AUC0-t, AUC0-∞, %extrap, λz, t½,
  AUMC, MRT (minus T/2 for infusion), CL or CL/F, Vz or Vz/F, Vss (IV only).
- BLQ: before Cmax → 0, after Cmax → dropped.
- Fitting: Nelder–Mead on log-parameters, weights 1, 1/Y, 1/Y². SE from (JᵀWJ)⁻¹·s².
  AIC = n·ln(WSSR) + 2p, BIC = n·ln(WSSR) + p·ln(n).

## Verification gate
`node --test tests/` — AUC, t½, Cmax, Tmax, accumulation and fitted parameters must match
closed-form values within 0.5% (fit: 1%).
