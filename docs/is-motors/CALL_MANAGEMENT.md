# Call Management

Status: **Proposed / provider not selected**. No telephony adapter, call logs, missed-call workflow, or call transcript model was found in the repository.

## Proposed event model

Capture inbound/outbound call IDs, direction, number, branch/line, staff, start/answer/end timestamps, outcome (answered, missed, busy, failed), callback state, and linked customer/lead. Store a call as an activity; do not create a new customer or lead for every status callback. Missed calls can produce a follow-up task only once, keyed by provider call ID.

## Provider decision and security

Select an India-supported cloud telephony vendor and verify its number ownership, API/webhook documentation, hosting/data location, support, pricing, call recording terms, and service-level commitment. The provider determines:

- API-key/OAuth signing, token rotation, and webhook signature/timestamp verification.
- Call detail record and recording APIs, event names, retry rules, quotas, IP ranges, and callback configuration.
- Whether a callback requires local number provisioning or telecom registration.

Never trust caller-supplied account/branch IDs; resolve them from a server-side provider-number mapping. Validate E.164 numbers and restrict call access to authorized branches. Store recording URLs as private references, not public links.

## Idempotency, retries, and monitoring

Use unique `(provider, provider_call_id, event_type_or_revision)` for event intake and an append-only event log for late/out-of-order callbacks. A retry must update the same call rather than create a duplicate. Apply bounded backoff for provider API sync, alert on stale webhook delivery, invalid signatures, and unmatched DID/branch mappings, and reconcile recent calls periodically.

## Privacy and blockers

Call recordings/transcripts are optional and deferred. Obtain legal/privacy approval for recording notice, consent, purpose limitation, access, retention, deletion, and any transcript/AI processing. No provider, API access, DID inventory, call routing policy, consent text, or retention period has been approved.
