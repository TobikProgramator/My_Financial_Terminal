# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Learners and students building an understanding of how markets, macro data and housing fit together. They arrive curious rather than expert, mostly at a desk, and use the product to research an asset, compare instruments and read what a metric means. The guided tour and the "why this matters" explanations are central to their experience, not an add-on.

## Product Purpose
TS Financial Intelligence is a research terminal that brings equities, ETFs, crypto, commodities, currencies, government bond yields, macro indicators, an economic calendar, market intelligence and Czech residential real estate into one application. Success is a user who understands what they are looking at and can reason across asset classes, not one who is told what to buy.

## Positioning
Guided, teachable research. The product explains why each metric matters, walks users through real screens with an interactive tour, and keeps data provenance explicit (observations computed from stored data, interpretations attributed to a named source, generated analysis labelled with its method). Neighbouring terminals present numbers for people who already know how to read them.

## Operating Context
Runs locally: FastAPI backend, React frontend, SQLite by default or PostgreSQL. First launch shows a welcome screen with a ~4-minute guided tour (17 steps, 8 chapters) or direct dashboard access. Global search opens with Ctrl/Cmd K or `/`.

## Capabilities and Constraints
- Sections: Overview, Markets (48 instruments, 7 asset classes), Asset pages, Compare (up to 8, rebased to 100), Watchlists, Intelligence, Calendar & macro, Real estate (14 Czech regions), Workspace, Data & sources.
- Bond yields are shown in percent and basis-point changes, never as percentage returns.
- Runs only on a deterministic demonstration dataset for now; real providers are planned. Every simulated value carries a `SIMULATED` label and a persistent Demo mode indicator stays visible while demo data is in use.
- Nothing is investment advice. Copy stays factual and non-promissory.
- Desktop-first, responsive down to tablet and phone.

## Evidence on Hand
Demo dataset and provenance metadata only (`backend/data`, `docs/DATA_SOURCES.md`). There are no real customers, testimonials, benchmarks or live-market claims; future work must not invent any.

## Product Principles
1. Teach as you show: every metric should be explainable in place.
2. Provenance is visible: never present a number without its origin, freshness and fact/interpretation/generated status.
3. Simulated data is never disguised as real.
4. Inform, never advise.
5. Guidance never blocks: the tour and explanations are optional and the real screen stays interactive.

## Accessibility & Inclusion
WCAG AA is required, including keyboard operation (the tour supports arrow keys and Esc) and respect for reduced motion.
