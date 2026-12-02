# First-publication fulfillment extension

Local implementation: 1 December 2026. This documents an implemented extension to the existing signed catalogue endpoint, not an invented existing upstream API.

The existing strict `shop` object accepts an optional `initialFulfillment` object:

```json
{"deliveryEnabled":false,"pickupEnabled":true}
```

Both fields are booleans; unknown fields and disabling both methods are rejected. Absent fields preserve legacy initial defaults. Apply this object only when creating a vendor mapping. Never apply it to an existing vendor, including catalogue retries, updates or republication. Existing authenticated vendor settings remain authoritative thereafter.

Galla persists the optional object in its existing versioned, signed outbox for first publication. No new app-to-app route, merchant-supplied seller ID, payment method, commission, fulfilment state or standalone vendor login is introduced. Existing TLS, Ed25519/HMAC, revision, idempotency/version checks and eligibility verification remain required.

Deploy this compatible consumer before the Galla producer or new frontend. The paired localhost TLS/two-PostgreSQL acceptance includes pickup-only initialization, owner operations, sale/stock effects, republication preserving settings, and commit-outage cancellation. No production customer data is used.
