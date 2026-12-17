# VibeRounds Pattern Analytics

**Prototype. Synthetic or de-identified, ethically approved and legally permitted data only. Not for clinical use.**

Takes FHIR data, discovers statistical patterns in it (associations, sequences, temporal relationships, unexpected findings), keeps each one as a versioned pattern in a **Pattern Registry** with provenance, an AI review and a human review, revalidates it when new data arrives, and can share a pattern as a research package for independent validation.

Core idea: FHIR (structure) + terminology (meaning) + context + time = a Contextual Clinical Element; patterns are computed over those elements and kept as knowledge.

> **Data-use rule (PD-17).** Use only de-identified data that is ethically approved and legally permitted. The AI review features are off by default and send aggregate pattern data only (PD-13). Every pattern is an association, not a causal claim (PD-9).

## Status

**Foundation built (phase A): sign-in, audit and database setup. No data import or analysis yet.** Read these first:

- [`PLAN.md`](PLAN.md): plan index; the plan is in small files under `plan/`, including Cascade in `plan/cascade/`.
- [`DECISIONS.md`](DECISIONS.md): decisions PD-1 to PD-30.
- [`TRACKER.md`](TRACKER.md): rules, split-first rule, snapshot, phase list. Task rows are in `tracker/PHASE-*.md`.

Related apps (read-only references): [cohort app](https://github.com/avi33tbtt/VibeRounds-Clinical-Analytics-App), [case app](https://github.com/avi33tbtt/VibeRounds-Case-Based-Clinical-Analytics-App).

## Run

Node 18 or newer and PostgreSQL. `npm ci`, `cp .env.example .env`, create the read-only role (`db-readonly.sql`), then `npm start`.

## Test

`npm test` (unit and route tests, no database, no real model). Planned: `npm run smoke` (needs a throwaway `SMOKE_DATABASE_URL`).

## Working method

One task row per session ("do next"). Medium and large rows are split before they are built. See `TRACKER.md`.

## License

MIT, see `LICENSE`.
