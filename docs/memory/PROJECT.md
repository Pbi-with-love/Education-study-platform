# Project
Idea, goals, non-goals, demo story. Owner: Opus (orchestrator). Workers read only.

## Idea
Nexus (Education Online): group study rooms with a rhythm. 3 to 6 people set goals, focus together, discuss in phases, then see what they really did. Full plan: `docs/refactor-plan.md` (Vietnamese). Where this folder and the plan disagree, `docs/memory/ARCHITECTURE.md` wins. Data model: `docs/database-design.md`.

## Goals / non-goals
- Current goal (2026-12-24): fix the room foundation (specs 012-022), then build release R1 (FR-01 to FR-24 in the plan).
- The first users are IT students in groups of 3 to 6 studying DSA and backend. UI text is English. Product name: Nexus.
- Non-goals now: anything that needs an AI provider, an email service, TURN/LiveKit, or a deploy target. Those wait for the user's keys and choices.
- Never invent content: no made-up numbers, school names, testimonials or sample activity in the product. An empty state is the right answer when there is no data.
- Agents never touch the remote (Supabase) database. Migrations run only on local test databases; the user applies them to the remote one.

## Demo story
A host creates a room and sends the link. Two friends join, each sets a goal, the shared timer runs, chat folds away during focus, someone's network drops and they return without losing anything, and the end-of-session summary shows real minutes.
