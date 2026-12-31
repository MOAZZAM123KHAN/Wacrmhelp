# IS MOTORS Website Integration

Status: **Proposed**. The public website at [ismotors.in](https://www.ismotors.in/) exposes a Book Service flow, branch pages, service pages, and a WhatsApp CTA. Its implementation/source repository is not this CRM repo, and the booking form's backend/data flow was not verified.

## Proposed intake contract

Create a CRM-side signed server endpoint such as `POST /api/integrations/website/leads`. The website backend, not browser JavaScript, submits validated JSON with:

- Stable submission/idempotency ID, source timestamp, form name/version.
- Name and permitted contact fields; E.164 phone; email only when supplied.
- Service selection/request, optional vehicle details, selected branch, pickup/drop request, preferred appointment window.
- Landing page, referrer, UTMs and click IDs actually observed.
- Consent purpose, wording/version, timestamp and capture method.

The endpoint should validate schema/size/rate, verify HMAC or a rotatable machine credential, persist an event inbox row before returning success, and return a non-sensitive acknowledgement. It must not expose Supabase service-role credentials or integration secrets to the browser. Spam controls should not prevent legitimate users; use rate limits and review queues rather than fabricated leads.

## Attribution and behavior

Persist first/last attribution as described in [LEAD_ATTRIBUTION.md](./LEAD_ATTRIBUTION.md). Deduplicate retries by submission ID, not by contact phone. Resolve the customer through existing contact dedupe; create a distinct lead for each genuine service request. Unknown source is explicit when the page lacks evidence.

Keep the existing WhatsApp CTA functioning. If the website moves a user to WhatsApp, pass only approved, non-sensitive correlation/source identifiers; do not assume that a click produced a conversation or service booking.

## Blockers and verification

Confirm access to the site/backend repository, actual booking fields, data controller/processor roles, privacy notice and consent language, destination branch IDs, security ownership, source parameter allowlist, and deployment secrets process. Validate against a non-production CRM with synthetic payloads; do not submit real customer data during testing. The public `/book` page returned a loading shell in the read-only fetch, so field-level behavior is unverified.
