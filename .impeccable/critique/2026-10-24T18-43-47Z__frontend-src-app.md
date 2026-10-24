---
target: frontend/src/app
total_score: 26
max_score: 40
na_heuristics: 
p0_count: 0
p1_count: 3
target_identity: "file:/Users/tobiassvasek/PycharmProjects/TS_Financial_Intelligence/frontend/src/app"
timestamp: 2026-10-24T18-43-47Z
slug: frontend-src-app
---
Method: dual-agent. Neither assessment had a browser; no visual verification.
Score 26/40 (Acceptable). Detector: static 0 findings; rendered 128 (88 undersized-ui-text, 31 low-contrast, 7 tiny-text, 1 straggler, 1 repeating-stripes = intentional demo-hatch).

Priority issues
- [P1] Muted text #6f7a8a fails WCAG AA (4.24:1 on panel, 3.69 on selected) at 10-11.5px. Fix: text-grade muted ~#8591a2, 12px floor. /impeccable colorize, typeset
- [P1] No learner affordance in the shell; tour and Data & sources missing from mobile; dashboard lands cold; ticker symbols unexplained. /impeccable onboard, adapt
- [P1] Command palette not an accessible combobox; no focus trap/restore; ungrouped results; poor empty state. /impeccable harden
- [P2] Mobile nav redundant, ~110px fixed chrome, ~26px targets. /impeccable adapt
- [P2] Flat type scale (11 sizes, 0.5px steps), no focal element, shell lacks Night Library specificity. /impeccable typeset, bolder, layout
