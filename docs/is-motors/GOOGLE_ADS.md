# Google Ads Integration

Status: **Proposed / not connected**. The repository has no Google Ads adapter.

## Intended data

- Read campaign/ad-group/ad daily spend, impressions, clicks, conversions and dimensions for approved accounts.
- Preserve `gclid`, `gbraid`, `wbraid`, campaign/ad identifiers and timestamp only when actually received and permitted.
- Later, upload qualified/converted lead outcomes only after conversion definitions, consent, attribution window, and deduplication are approved.

## Authentication and access

Use Google OAuth 2.0 for the selected IS MOTORS Google Ads account or manager relationship. The standard Google Ads API OAuth scope is `https://www.googleapis.com/auth/adwords`; keep access server-side and store refresh credentials encrypted. Restrict granted Google account users to the required customer/manager accounts.

Google's current documentation says API access levels are attached to the Google Cloud project. As of the current documentation, developer tokens were sunset on 2026-09-09; production access now requires an appropriate project access level, and the current Explorer/Basic/Standard approval and brand-verification requirements must be checked in Google Cloud before launch. Do not copy stale developer-token instructions from older tutorials.

References: [Google Ads OAuth overview](https://developers.google.com/google-ads/api/docs/oauth/overview), [current API access and developer-token transition](https://developers.google.com/google-ads/api/docs/api-policy/developer-token).

## Sync design

- Performance data is polled; do not assume an Ads webhook exists for the required reporting dimensions.
- Store provider customer/campaign IDs and daily aggregates with unique `(integration_id, provider_resource_id, report_date, segment_key)`.
- Paginate reports, respect project/account quota and `Retry-After`, and checkpoint the last successful date/segment.
- Retry transient 429/5xx/network errors with bounded exponential backoff and jitter; send permanent permission/schema errors to an operator-visible failed-sync state.
- Do not overwrite locally recorded actual service revenue with Google-reported modeled conversions.

## Conversion upload

Use a durable conversion outbox keyed by provider and stable conversion id. Require eligible click identifiers or a separately approved enhanced-conversion path, recorded lawful basis/consent, value/currency, timestamp, and event type. Retry only retryable errors; record response IDs and terminal reasons. Test with Google test accounts / conversion diagnostics, never actual customer communications or fabricated production conversions.

## Operational blockers

No Google Cloud project, API access level, OAuth client, Google Ads customer/manager access, consent policy, mapping, or end-to-end test was verified. Select account ownership and least-privilege model before implementation.
