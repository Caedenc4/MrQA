# MrQA — Mapping AI

A self-directed agent that independently maps **200+ test cases in minutes** with zero human intervention. It plans its own approach, explores autonomously, and delivers a detailed map of how your product really works.

> **Join early access** — available in product test outline and AI chat prompt.

---

## Table of Contents

1. [What is MrQA?](#what-is-mrqa)
2. [Why MrQA Exists](#why-mrqa-exists)
3. [How It Works](#how-it-works)
4. [Autonomous AI Exploration](#autonomous-ai-exploration)
5. [Mapping Agent Benchmarks](#mapping-agent-benchmarks)
6. [Continuously Expanding Coverage](#continuously-expanding-coverage)
7. [Document-Driven Exploration](#document-driven-exploration)
8. [Key Capabilities](#key-capabilities)
9. [Use Cases](#use-cases)
10. [Comparison: Traditional QA vs. MrQA](#comparison-traditional-qa-vs-mrqa)
11. [Architecture Overview](#architecture-overview)
12. [Workflow Lifecycle](#workflow-lifecycle)
13. [FAQ](#faq)
14. [Glossary](#glossary)
15. [Getting Started](#getting-started)

---

## What is MrQA?

MrQA (**Mapping AI**) is an autonomous QA agent that explores your application the way a real user would — clicking, typing, switching accounts, swapping devices — and produces a living map of every meaningful workflow it discovers. Unlike scripted test runners, MrQA does not require you to predefine flows, selectors, or assertions. You point it at your product; it figures out the rest.

The output is more than a list of tests: it is a structured, navigable model of your application's behavior, including the relationships between features, user roles, and platforms.

---

## Why MrQA Exists

Modern products evolve faster than QA teams can keep up with. Manual test authoring is slow, brittle, and expensive — and the moment a feature ships, the test suite is already out of date. MrQA addresses three persistent gaps:

- **Coverage gap** — Teams know they're missing flows but lack the time to enumerate them.
- **Maintenance gap** — Existing tests rot as the UI changes.
- **Knowledge gap** — Tribal knowledge about *how the product actually works* lives in a few people's heads.

By mapping the product autonomously and continuously, MrQA closes all three.

---

## How It Works

At a high level, the Mapping Agent operates in a loop:

1. **Plan** — The agent forms a hypothesis about what to explore next based on what it has already seen and any documentation provided.
2. **Act** — It drives the application directly (web browser, iOS simulator, or Android emulator).
3. **Observe** — It captures the resulting state: DOM, screenshots, network calls, role context.
4. **Reason** — It updates its internal map, identifies new branches, and decides where to go next.
5. **Record** — Each completed workflow is saved as a structured test case with steps, expected outcomes, and platform metadata.

The agent runs this loop in parallel across many sessions, which is why it can map hundreds of workflows in minutes.

---

## Autonomous AI Exploration

**Prompt the agent to map your application.**

The Mapping Agent independently navigates an application and creates a detailed map of its features and user workflows. As needed, it can:

- Switch user roles (admin, member, guest, custom personas)
- Toggle between devices (web, iOS, and Android)
- Discover workflows that span multiple users and multiple platforms
- Handle authentication, MFA, and session state
- Recognize modal dialogs, multi-step forms, and async loading states

You give it a single prompt — *"Map our application"* — and walk away.

---

## Mapping Agent Benchmarks

**200 workflows mapped without intervention.**

Years of R&D into agent performance have made the latest Mapping Agent (V3):

- **4× more effective** at identifying critical workflows without human intervention
- **Run time cut in half** compared to prior versions
- **Higher fidelity** in distinguishing meaningful workflows from incidental UI noise

| Metric | V2 | V3 | Improvement |
|---|---|---|---|
| Workflows discovered (avg) | ~50 | 200+ | 4× |
| Time to first map | Baseline | 50% | 2× faster |
| Human intervention required | Frequent | None | — |

*Measured on the Autonomous Exploration Benchmark.*

---

## Continuously Expanding Coverage

**Map new coverage as you ship new features.**

Rather than just adding isolated tests as your product grows, the Mapping Agent:

1. **Detects** new screens, routes, and components after each deploy
2. **Learns** how new features fit into existing user flows
3. **Adjusts** relevant existing tests so they don't break
4. **Creates** new tests where coverage is missing
5. **Notifies** the team in chat when changes are made

> In the chat, MrQA proactively says: *"I noticed a new checkout step. I've added 3 tests and updated 2 existing flows."*

This means your test suite keeps pace with your roadmap instead of falling behind it.

---

## Document-Driven Exploration

**Train the agent on your documentation.**

The Mapping Agent's multi-modal input also accepts:

- Test plans
- Product requirements (PRDs)
- Help docs and knowledge bases
- API documentation
- Design specs and Figma exports
- Past bug reports

The agent uses this context to understand:

- **Business logic** — what the product is *supposed* to do
- **Dynamic element behaviors** — components that change based on state
- **Feature flags** — variants and rollout segments
- **Integrations** — third-party services in the flow
- **External dependencies** — APIs, webhooks, payment providers

The more context you give it, the smarter its exploration becomes.

---

## Key Capabilities

| Capability | Description |
|---|---|
| Autonomous mapping | 200+ test cases mapped in minutes, zero human intervention |
| Multi-platform | Web, iOS, and Android in a single coherent map |
| Multi-user | Switches roles to map cross-user and collaborative workflows |
| Continuous coverage | Adapts tests as your product evolves |
| Document-aware | Ingests PRDs, help docs, test plans, and requirements |
| Self-healing tests | Updates selectors and steps when the UI changes |
| Chat-native | Proactive notifications and natural-language prompts |
| Parallel execution | Runs many exploration sessions concurrently |

---

## Use Cases

- **Pre-release regression** — Run the full map before each deploy to catch breakage.
- **Feature audits** — Ask the agent to focus on a specific area ("map everything in billing").
- **Onboarding new engineers** — Use the generated map as living documentation.
- **Post-incident discovery** — Find related flows after a bug to expand coverage where it matters.
- **Compliance and audit trails** — Produce evidence of test coverage across user roles and platforms.
- **Cross-platform parity** — Verify that web, iOS, and Android behave consistently.

---

## Comparison: Traditional QA vs. MrQA

| Dimension | Traditional QA | MrQA Mapping AI |
|---|---|---|
| Test authoring | Manual, per-flow | Autonomous |
| Time to coverage | Weeks to months | Minutes |
| Maintenance | High — selectors break | Self-healing |
| Cross-platform | Separate suites | Unified map |
| Multi-user flows | Hard to script | Native |
| Adapts to new features | No | Yes |
| Documentation as input | No | Yes |
| Output | List of tests | Living map of the product |

---

## Architecture Overview

MrQA is composed of a few cooperating systems:

- **Planner** — Decides what to explore next based on the current map and prompts.
- **Executor** — Drives browsers and mobile emulators; handles auth, role switching, and device toggles.
- **Perception layer** — Multi-modal model that interprets DOM, screenshots, and accessibility trees.
- **Memory** — Persistent map of discovered workflows, screens, and state transitions.
- **Doc ingestor** — Indexes PRDs, help docs, and other context for the planner.
- **Notifier** — Posts updates and discoveries to chat.

---

## Workflow Lifecycle

A single workflow goes through these stages inside MrQA:

1. **Discovered** — The agent reached a new screen or interaction.
2. **Explored** — The agent completed the flow end-to-end at least once.
3. **Mapped** — The flow has stable steps, expected outcomes, and metadata.
4. **Verified** — The flow has run successfully across the configured platforms and roles.
5. **Maintained** — The agent updates the flow automatically as the product changes.

---

## FAQ

**Does MrQA require me to write any tests?**
No. You provide access to your application and (optionally) documentation. The agent does the rest.

**What platforms are supported?**
Web, iOS, and Android. The agent can switch between them within a single workflow.

**How does it handle authentication?**
You provide credentials or a sign-in method once. The agent manages sessions, role switches, and re-authentication automatically.

**Can it test multi-user flows (e.g., one user invites another)?**
Yes — multi-user, cross-role, and cross-device flows are first-class.

**What happens when my UI changes?**
The agent notices the change, updates affected workflows, and notifies you in chat.

**Can I scope it to a specific area of the product?**
Yes. Prompt it: *"Map only the settings and billing areas"* — and it will.

**Is my data safe?**
MrQA runs in isolated environments and supports configurable data handling for sensitive flows.

---

## Glossary

- **Mapping Agent** — The autonomous AI that explores and maps your application.
- **Workflow** — A discrete user task (e.g., "create a project," "invite a teammate").
- **Map** — The structured collection of all discovered workflows and their relationships.
- **Role** — A user persona (admin, member, guest, etc.) the agent can switch between.
- **V3** — The current generation of the Mapping Agent.
- **Autonomous Exploration Benchmark** — The internal benchmark used to measure agent performance.

---

## Getting Started

1. **Join early access** — request an invite.
2. **Connect your application** — provide a URL or mobile build, plus sign-in credentials.
3. **(Optional) Upload documentation** — PRDs, help docs, test plans.
4. **Prompt the agent** — *"Map my application."*
5. **Review the map** — explore discovered workflows, share with your team, and let MrQA keep it up to date.

---

*MrQA — autonomous mapping for the products you actually ship.*
