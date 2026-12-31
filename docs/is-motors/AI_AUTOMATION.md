# AI and Automation

## Implemented today

The existing `/agents` screen is an AI setup/playground/usage view, not a multi-agent workforce orchestrator. Source supports OpenAI, Anthropic, and OpenAI-compatible providers, encrypted account-level keys, draft replies, optional inbound WhatsApp auto-reply, a per-conversation response cap, human handoff, usage logs, and a knowledge base with full-text plus optional semantic retrieval. Existing automations and visual flows are separate systems. See [AI generation](../../src/lib/ai/generate.ts#L26), [auto-reply](../../src/lib/ai/auto-reply.ts#L50), [knowledge retrieval](../../src/lib/ai/knowledge.ts#L90), and [automation trigger types](../../src/types/index.ts#L481).

## Proposed IS MOTORS "AI Service Advisor"

- Start with agent-assisted drafting and approved FAQ/service knowledge; keep human approval before customer-facing sends.
- Source content must be maintained by authorized staff and versioned (service scope, branch hours, pickup/drop area, warranty terms, booking rules).
- Auto-reply may acknowledge, collect allowed intake facts, or offer appointment request options. It must not diagnose safety-critical faults, promise an exact quote/repair/time, recommend unsafe driving, or invent availability.
- Escalate complaints, safety concerns, price disputes, uncertain answers, and explicit human requests. Store handoff reason and route to an authorized branch member.
- Require documented purpose/consent for provider AI data sharing; minimize conversation context and redact payment/identity secrets.
- Add model/provider controls, latency/error telemetry, rate caps, usage spend alerts, prompt/version audit, feedback, and an emergency account/branch kill switch.

## Preserve current automation and WhatsApp behavior

Reuse the current engines and add typed triggers/actions only after schema validation and RLS. Deterministic business rules (lead assignment, task due time, reminders) should not be delegated to an LLM. A lead event must be idempotent before an automation fires; duplicate provider webhooks must not produce duplicate tasks/messages. Existing cron endpoints require external scheduling; a durable queue/worker is proposed for future reliable jobs.

## Tests and operational approval

Use mock provider clients and fake contacts only. Test prompt-injection attempts in customer messages, wrong-branch data isolation, knowledge miss/handoff, rate caps, duplicate event processing, provider outage, consent denial, and no send without approval. Never send real WhatsApp messages in tests. Real-provider credentials and any automatic reply mode require separate approval.
