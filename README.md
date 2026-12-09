# PK-Studio

**Pharmacokinetic studies and data analysis of drugs given by different routes of administration using software**: M.Pharm Pharmacology (1st semester) practical, Experiment 20.

A free, open-source teaching app that runs in any browser. No installation, no login, works offline once downloaded.

## What students do in it

| Tab | What it does |
|---|---|
| **Routes lab** | Simulate one drug given IV bolus, IV infusion, oral, sublingual/buccal, rectal, IM, SC and transdermal on the same plot. Move V, t½ (or 2-compartment rate constants), dose, F, ka, tlag and infusion time; see Cmax, Tmax, AUC, onset and time inside the therapeutic window update live. Multiple dosing with steady-state Cmax/Cmin/Cavg, accumulation ratio and fluctuation. 18 drug presets in 6 groups: theophylline; gentamicin, amoxicillin, ceftriaxone, vancomycin; digoxin, lidocaine, propranolol, nitroglycerin; paracetamol, ibuprofen, diclofenac, morphine, fentanyl; midazolam, ondansetron; a flip-flop kinetics teaching case and a custom drug. Each preset says what students should notice. |
| **Analyse data** | Load a CSV/Excel file (or the built-in datasets). Non-compartmental analysis of every profile: Cmax, Tmax, C0, AUC0-t, AUC0-∞, %extrapolated, λz, t½, MRT, CL(/F), Vz(/F), Vss. Linear and semi-log plots with the terminal-phase points marked, mean ± SD curves, summary by route and absolute bioavailability. Unit conversion (h/min, mg/L, µg/mL, ng/mL) and BLQ handling. |
| **Model fitting** | Fit 1- or 2-compartment models with 1, 1/Y or 1/Y² weighting, optionally estimating an absorption lag time. Estimates with SE, CV% and 95% CI, secondary parameters (α, β, A, B, CL, Vss), R², AIC, BIC, observed-vs-predicted and residual plots, and a one-click 1 vs 2 compartment comparison. |
| **Report** | A complete practical record (aim, principle, procedure, observations, result, conclusion, viva questions) filled from the analysis. Print or save as PDF. |
| **Theory** | The formula sheet: every equation the software uses. |

## Use it

- **Online:** open the GitHub Pages link of this repository.
- **Offline:** download the repository (Code → Download ZIP), unzip, and double-click `index.html`.

### Data format

CSV or Excel, one row per sample:

```
Subject,Route,Dose_mg,Time_h,Conc_mgL,Tinf_h
R1,IV_BOLUS,10,0.25,8.1,
R1,ORAL,10,1,3.9,
R1,IV_INFUSION,10,0.5,3.0,1
R1,ORAL,10,24,BLQ,
```

Routes: `IV_BOLUS`, `IV_INFUSION`, `ORAL`, `SUBLINGUAL`, `RECTAL`, `IM`, `SC`, `TRANSDERMAL` (`IV`, `PO`, `SL`, `PR`, `TD` also accepted). `Tinf` is the infusion or patch duration. `BLQ` = below the limit of quantification (before Cmax → 0, after Cmax → dropped).

### Built-in datasets

Synthetic data made by `tools/make_data.js` from known true parameters, listed in [data/TRUE_PARAMETERS.md](data/TRUE_PARAMETERS.md), so students can check their answers:

1. Three-way crossover: 6 subjects × IV bolus, oral and IM, 500 mg, 1-compartment drug (true F oral 0.70, IM 0.95).
2. Two-compartment drug: IV bolus vs 1 h IV infusion, 300 mg (for model selection).

## Verified maths

All equations live in one file, [engine/pk.js](engine/pk.js). The test suite checks the engine against closed-form answers (within 0.5%; fitted parameters within 1%):

```bash
node --test tests/
```

Covered: IV bolus, infusion, oral (Bateman, ka = k limit), 2-compartment A/B/α/β, NCA AUC/t½/MRT/CL/V, multiple-dose accumulation, BLQ rule, recovery of 1- and 2-compartment parameters by fitting, AIC model selection and the t-distribution.

## Publish on GitHub Pages

1. Create a new repository on GitHub and push this folder to it.
2. Repository → Settings → Pages → Source: *Deploy from a branch*, branch `main`, folder `/ (root)`.
3. The app appears at `https://<your-username>.github.io/<repository>/`.

The included workflow runs the tests on every push.

## Project layout

```
index.html        page structure and the formula sheet
style.css         look
app.js            UI: reads inputs, calls the engine, draws with Plotly
engine/pk.js      all pharmacokinetic maths (no DOM)
tests/            closed-form verification tests (node --test)
data/             sample datasets and their true parameters
tools/            dataset generator
vendor/           Plotly 2.35.2 and SheetJS 0.18.5 (bundled for offline use)
```

## Disclaimer

Drug presets use approximate textbook values for teaching. This software is not for clinical dosing.

## Licence

MIT. Plotly.js (MIT) and SheetJS Community Edition (Apache-2.0) are bundled in `vendor/`.
