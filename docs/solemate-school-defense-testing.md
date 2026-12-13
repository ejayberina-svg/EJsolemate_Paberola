# SOLEMATE school defense testing checklist
Use the Vercel development preview. Do not submit live payments, orders, inventory changes or access changes. Record actual observed results, not presumed passes.

| Test | Expected result | Status |
|---|---|---|
| Storefront branding | SOLEMATE by PABEROLA, existing navy/blue palette | To test |
| Manager navigation | Dashboard, orders, reports and banner menu accessible | To test |
| Actual online orders | Actual records only; operational workflows unchanged | To test |
| Historical records | 1,800 simulated records, 50 per page; page 21 available | To test |
| Combined records | Separate actual and synthetic tables; no operational actions | To test |
| POS records | Actual POS table and current historical page POS subset | To test |
| Channel filter | Historical filter applies to current page only until dedicated reporting migration | Known limitation |
| Banner local preview | Select a local image or MP4; no upload or publish | To test |
| Banner publish | Requires database activation and permission tests | Blocked |
| Security and Super Admin synchronization | Isolated database and authorized integration required | Blocked |

Baseline at last read-only check: 3 actual online, 4 actual POS; 1,080 simulated online, 720 simulated POS. Actual counts may change. Synthetic records are demonstration data, not genuine revenue.
