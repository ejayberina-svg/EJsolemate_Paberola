# SOLEMATE school defense testing checklist
Use the Vercel development preview. Do not submit live payments, orders, inventory changes or access changes. Record actual observed results, not presumed passes.

| Test | Expected result | Status |
|---|---|---|
| Storefront branding | SOLEMATE by PABEROLA, existing navy/blue palette | To test |
| Manager navigation | Dashboard, orders, reports and banner menu accessible | To test |
| Combined orders | Default manager view, one table, 50 per page, origin labels, includes online and POS | To test |
| Pagination | Baseline 1,807 records, 37 pages, no duplicates across source boundary | To test |
| Fulfillment | Manage online fulfillment opens existing actual-only workflow | To test |
| Banner local preview | Select a local image or MP4; no upload or publish | To test |
| Banner publish | Requires database activation and permission tests | Blocked |
| Security and Super Admin synchronization | Isolated database and authorized integration required | Blocked |

Baseline at last read-only check: 3 actual online, 4 actual POS; 1,080 simulated online, 720 simulated POS. Actual counts may change. Synthetic records are demonstration data, not genuine revenue.
