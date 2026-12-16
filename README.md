# VibeRounds Pattern Analytics

**Prototype. Synthetic or de-identified, ethically approved and legally permitted data only. Not for clinical use.**

Takes FHIR data, discovers statistical patterns in it (associations, sequences, temporal relationships, unexpected findings), keeps each one as a versioned pattern in a **Pattern Registry** with provenance, an AI review and a human review, revalidates it when new data arrives, and can share a pattern as a research package for independent validation.

Core idea: FHIR (structure) + terminology (meaning) + context + time = a Contextual Clinical Element; patterns are computed over those elements and kept as knowledge.

> **Data-use rule (PD-17).** Use only de-identified data that is ethically approved and legally permitted. The AI review features are off by default and send aggregate pattern data only (PD-13). Every pattern is an association, not a causal claim (PD-9).

## Status

**Planning stage, no application code yet.** Programme stage: phase A (foundation). Read these first:

- [`PLAN.md`](PLAN.md): the plan (architecture, data model, sharing, API). Read only the section you need.
- [`DECISIONS.md`](DECISIONS.md): accepted decisions PD-1 to PD-18.
- [`TRACKER.md`](TRACKER.md): rules, split-first rule, snapshot, phase list. Task rows are in `tracker/PHASE-*.md`.

Related apps (read-only references): [cohort app](https://github.com/avi33tbtt/VibeRounds-Clinical-Analytics-App), [case app](https://github.com/avi33tbtt/VibeRounds-Case-Based-Clinical-Analytics-App).

## Run

Not runnable yet. Planned (rows A2 to A5): Node 18 or newer and PostgreSQL; `npm ci`, `cp .env.example .env`, `npm start`. Settings are listed in `.env.example`.

## Test

Planned: `npm test` (unit and route tests, no database, no real model), `npm run smoke` (needs a throwaway `SMOKE_DATABASE_URL`).

## Working method

One task row per session ("do next"). Medium and large rows are split before they are built. See `TRACKER.md`.

## License

MIT, see `LICENSE`.
