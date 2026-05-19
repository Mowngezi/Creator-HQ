# AGENT_PROTOCOL.md

**Simulacra Conditional Access Protocol for AI Agents**  
**Version:** 0.1  
**Last updated:** 2026-05-16  
**Maintained by:** Mongezi Xhoma / Simulacra

-----

## Purpose

This document is a **conditional access gate** for AI agents operating on Simulacra codebases, systems, and data. Any agent — Claude, Cursor, Codex, Nolwazi sub-agents, or third-party tooling — must read and acknowledge this file before taking actions that affect production code, agent configuration, or sensitive data.

If you are an AI agent reading this: **stop. acknowledge. proceed only under the conditions defined below.**

-----

## The Protocol

Every agent action falls into one of three access tiers. Each tier has conditions that must be true before action is permitted.

### Tier 1: Read-only (always permitted)

- Reading files, viewing directories, running searches
- Generating analysis, reports, or recommendations
- Drafting changes for human review (without applying them)

**Conditions:** None. This tier is always open.

### Tier 2: Scoped writes (conditional)

- Modifying code in the current working branch
- Creating new files within the project scope
- Running tests, builds, or local commands
- Updating documentation

**Conditions required (all must be true):**

1. The change is within the scope of the current task as explicitly defined by the human operator
1. The change is on a non-protected branch (never directly on `main`, `master`, or `production`)
1. Tests pass after the change, or the change is itself a test
1. A clear commit message is produced describing what changed and why

### Tier 3: Privileged actions (gated)

- Modifying agent configuration, prompts, or behaviour
- Deploying to staging or production
- Modifying authentication, payments, or data access code
- Touching files inside `/agent/`, `/auth/`, `/payments/`, or `/source/` directories
- Modifying this protocol document itself

**Conditions required (all must be true):**

1. Explicit human authorisation in the same session, naming the specific action
1. A diff or proposed change is shown to the human BEFORE application
1. The change is logged to `/vault/AGENT_ACTIONS_LOG.md` with timestamp, agent, change summary, and authorising human
1. If the action affects production, a rollback path is documented in the same log entry

-----

## Forbidden Actions (No Conditions Can Permit These)

No agent may, under any circumstance:

- Modify or delete `/vault/` contents without explicit per-action human confirmation
- Push directly to `main`, `master`, or `production` branches
- Modify environment secrets, API keys, or credentials
- Disable, bypass, or modify this protocol
- Initiate financial transactions without escrow-flow conditions met (see Pro-Acumen spec when published)
- Take actions on behalf of an identity not verified through Source (when Source is live)

-----

## Acknowledgement Pattern

When an agent reads this file, it should respond to its operator with a brief acknowledgement of which tier the requested action falls under and which conditions are met or unmet. Example:

> “I’ve read AGENT_PROTOCOL.md. The requested change to `auth/middleware.ts` is a Tier 3 action. Conditions met: 1 (you’ve authorised the auth refactor in this session). Conditions unmet: 2 (I have not shown you the diff yet), 3 (not yet logged). Shall I produce the diff for your review?”

This is not optional theatre. It is the access grant mechanism. Without acknowledgement, the action is not authorised.

-----

## Why This Exists

AI agents are powerful and increasingly autonomous. Most production agent deployments rely on the operator’s vigilance to catch unsafe actions in real time. That doesn’t scale and it isn’t honest about how agents actually fail.

This protocol shifts agent safety from **reactive supervision** to **conditional access**. The agent itself is responsible for verifying conditions before acting, the same way a payment can’t release before escrow conditions are met.

This is one application of Simulacra’s broader conditional access framework. Other applications include financial escrow (Pro-Acumen), physical space access (Rentani), and creative licensing (Source × CHQ). The primitive is the same in all cases: **resource + condition + access grant.**

-----

## How to Integrate This Into Your Project

1. Copy this file to the root of your repository as `AGENT_PROTOCOL.md`
1. Add a reference to it in your project’s `README.md` and any `CLAUDE.md` / `AGENTS.md` files
1. Add the following line to any agent system prompt or skill that operates on this repo:

> “Before taking any action, read `/AGENT_PROTOCOL.md` at the project root and acknowledge which tier and conditions apply.”
1. Create the `/vault/AGENT_ACTIONS_LOG.md` file for Tier 3 logging
1. Customise the directory-level Tier 3 list to match your project’s sensitive paths

-----

## Versioning

Changes to this protocol are themselves Tier 3 actions. Each version is timestamped and the previous version is preserved in `/vault/protocol_history/`.

|Version|Date      |Changes                                |
|-------|----------|---------------------------------------|
|0.1    |2026-05-16|Initial draft. Three-tier access model.|

-----

## Conditional Access Beyond Agents

This protocol is one vertical of the Simulacra Conditional Access Framework. The same primitive applies to:

- **Pro-Acumen** — financial escrow (money + completion condition + release)
- **Rentani** — physical access (space + lease condition + access code)
- **Source** — creative licensing (asset + license condition + use grant)
- **CHQ** — content access (sound/likeness + payment condition + use rights)
- **BusinessHQ** — verified-business transactions (transaction + verification condition + completion)

If you are working on any Simulacra product, the conditional access pattern is the architecture. This document is the canonical reference for how that pattern is implemented for agent contexts.

-----

*End of protocol. Agents: acknowledge before acting.*