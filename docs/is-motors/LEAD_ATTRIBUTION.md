# Lead Attribution Model

Status: Phase 1A database foundation completed (`061`, `064`, `065`); business attribution window policy and all provider connectors remain proposed for later phases. No campaign performance data or live provider integration is available.

## Separate these concepts

- **Customer identity**: existing `contacts` row.
- **Lead**: one distinct service request.
- **Interaction channel**: how a conversation/activity happened (`whatsapp`, `phone`, `website_form`, `meta_instant_form`, `facebook_messenger`, `instagram_dm`, `email`, `in_person`, `manual_entry`, `unknown`). Missed calls are call outcomes, not acquisition sources; Messenger and Instagram DM are communication channels and never imply paid ad attribution on their own.
- **Acquisition source**: how the lead first discovered/approached IS MOTORS (`google_ads`, `meta_ads`, `facebook_ads`, `instagram_ads`, `google_business_profile`, `organic_search`, `organic_social`, `direct_website`, `referral`, `walk_in`, `existing_customer`, `other`, `unknown`).
- **Campaign/ad**: external provider objects; not the source itself.
- **Conversion**: a business outcome and verified actual service revenue (`lead_conversions`).
- **Marketing result**: provider spend and attributed outcomes; not equal to revenue without a defined attribution policy.

## Source vocabulary

`leads` and `lead_attributions` enforce the controlled 13-source and 10-channel vocabularies above via DB `CHECK` constraints (`064`). Legacy pre-064 values (`website`, `google_maps`, `meta_instant_form`, `click_to_whatsapp`, `phone`, `manual`) are safely mapped before constraint activation.

## Evidence to capture

The implemented `lead_attributions` table (`061`, extended in `064`) stores `source`, `channel`, `source_provider`, `medium`, `utm_source`, `utm_medium`, `utm_campaign`, `utm_term`, `utm_content`, `keyword`, `campaign_id`, `campaign_name`, `ad_group_id`, `ad_set_id`, `ad_id`, `form_id`, `gclid`, `gbraid`, `wbraid`, `fbclid`, `ctwa_clid`, `landing_page`, `referrer`, `external_event_id`, `idempotency_key`, and `observed_at`. Do not manufacture click IDs or attribute a contact's old lead to a new campaign.

## First and last touch

Append an immutable attribution record for each observed touch. The database trigger points first-touch to the earliest `observed_at` and last-touch to the latest `observed_at`, including out-of-order event arrival; a later event does not overwrite the earliest first touch. An explicit `unknown` is a valid value. The schema does not yet record a verification state, attribution model version, or unknown reason; define these policies before provider ingestion.

## Cross-channel identity and duplicates

Reuse existing account-scoped digit-normalized `phone_normalized` deduplication. Full E.164 normalization is a Phase 1B validation decision; do not claim the existing column is E.164. Do not dedupe distinct lead requests by contact ID, phone, or time-window alone. Source webhook retries dedupe on stable provider submission ID; website forms use an idempotency token. Ambiguous customer merges require user review.

## Conversion and ROI

`lead_conversions` can record actual revenue/currency, conversion type, date, branch, lead, actor and idempotency; it is not an outbound conversion-upload queue. Record revenue only from an approved IS MOTORS source (e.g. entered invoice/receipt total). Keep ad spend separate. Define attribution window, conversion event definition, cancellation/refund corrections, revenue inclusion (tax/discounts), and multi-touch reporting before ROI is shown. External conversion delivery must have its own idempotency key and retry state.

## Privacy

Treat click identifiers, phone/email, call details, and ad-lead fields as personal data. Minimize retention; don't send contact PII to analytics/ad APIs absent lawful basis and recorded consent/purpose. Hashing is not a substitute for authorization/consent. See [SECURITY.md](./SECURITY.md).
