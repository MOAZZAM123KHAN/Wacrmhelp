# Meta Ads and Instant Form Integration

Status: **Proposed / not connected**. Existing Meta integration is WhatsApp Cloud API only; it is not an Ads or Lead Ads integration.

## Intended data and events

- Import Facebook/Instagram campaign performance and lead-form submissions.
- Support Meta Instant Form leadgen notifications and click-to-WhatsApp attribution when Meta supplies valid referral/ad identifiers.
- Preserve `page_id`, `form_id`, `leadgen_id`, `ad_id`, campaign identifiers, creation time, source fields, and permission/consent context.
- Do not treat every WhatsApp inbound as paid traffic.

## Auth, permissions, and approval

Use a Meta app with the approved Business/Page assets and a server-held long-lived Page token or approved system-user flow, chosen with IS MOTORS' Meta administrator. Meta's lead-retrieval guide lists `leads_retrieval`, `pages_show_list`, `pages_read_engagement`, and `pages_manage_ads` for full lead/ad data; ad-specific fields may require `ads_management`, and webhook subscription requires `pages_manage_metadata`. Obtain the relevant app review/advanced access and Page Leads Access Manager grant before claiming production access.

Reference: [Meta lead retrieval and webhook guide](https://developers.facebook.com/documentation/ads-commerce/marketing-api/guides/lead-ads/retrieving).

## Webhook and sync

- Register `leadgen` Page webhook subscriptions, answer the verification challenge, verify HMAC over the raw body, cap request size, and persist the event before acknowledging it.
- The notification identifies `leadgen_id`; fetch full lead fields through Graph API after verifying permissions. Use a periodic backfill/cursor sync to recover delayed or missed notifications.
- Unique `(provider, leadgen_id)` prevents duplicate leads; also dedupe webhook event IDs. Store event receipt and processing status durably.
- Respect Graph API version, app/account-specific rate limits, pagination, transient failures, token expiry/revocation, and permissions errors. Refresh or reauthorize only through the approved token process.
- Use bounded retry with jitter; dead-letter/alert permanent failures. Keep a least-PII payload audit and retention schedule.

## Click-to-WhatsApp

The existing WhatsApp webhook must be reviewed for Meta referral/ad context before attaching a source. The current WhatsApp route handles messages/statuses, but this audit did not verify persisted ad-referral attribution. Proposed adapter: validate referral fields when present, attach to the inbound event/conversation and lead, preserve attribution evidence, and fall back to `unknown` when absent.

## Blockers

No Meta app, app-review status, Page, Ad Account, lead access, token, Graph API version, campaign mapping, or non-production end-to-end validation was inspected. The current WhatsApp Cloud API version is separately pinned in `src/lib/whatsapp/meta-api.ts`; a new Meta Ads adapter must independently select a supported Graph API version.
