# Google Business Profile and Maps

Status: **Proposed / not connected**. The website publicly presents three branches and review ratings, but no GBP account IDs or API connection were verified.

## Intended data

- Map verified Mohammedwadi, Handewadi, and Wanwadi locations to CRM branches after IS MOTORS confirms canonical branch ownership and Google location IDs.
- Import only metrics/review information available through approved Google Business Profile APIs. Keep Google Maps discovery, GBP actions, website/phone taps, and actual CRM enquiries distinct.
- Do not scrape or treat homepage review summaries as live performance data.

## Auth and access prerequisites

Use a dedicated Google Cloud project, OAuth 2.0 with the Business Profile management scope (`https://www.googleapis.com/auth/business.manage`), least-privilege Google user/organization access, and encrypted refresh tokens. Google's prerequisites require an organization account and approved API project; the current prerequisite page states the profile must be verified/active for 60+ days and the applicant's website listed on the profile before requesting access.

Reference: [Google Business Profile API prerequisites](https://developers.google.com/my-business/content/prereqs).

## Sync and operations

- Discover authorized accounts/locations once, then store stable provider location IDs linked to branch rows.
- Poll supported performance endpoints by location/date with checkpoints; provider reviews/location data may have different endpoints and freshness.
- Upsert daily metrics by `(integration_id, location_id, report_date, metric_set_version)`.
- Throttle to the approved quota; Google's current prerequisites describe 0 QPM for unapproved projects and 300 QPM after approval, but verify the actual project quota rather than assuming it.
- Retry transient quota/network errors with bounded backoff; alert on revoked access, deleted/moved locations, or missing scopes.
- Define retention and review-response ownership. No reviews should be posted or replied to automatically without an explicit business approval workflow.

## Blockers

Verify GBP ownership/manager access, organization account, 60-day eligibility, website association, Cloud project/API approval, location identifiers, metric availability, and review-response policy. This integration is not operational in the repository.
