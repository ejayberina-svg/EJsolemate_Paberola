# SOLEMATE release gates — review-only
Baseline: branch commit 7301a753569b522c2c631a8aff53eb4663e49530. No production migration or deployment is authorized by this document.

## Security blocker
The live profile self-update policy checks row ownership, while effective authenticated UPDATE grants include role_id, org_id, branch_id and status. No non-internal profile trigger was found. Existing authorization helpers read active profiles. This is a potential self-service authorization escalation, not an observed exploitation. The proposed column-grant restriction in solemate_profile_permissions_review.sql preserves the fields directly updated by account settings and leaves existing guarded Manager access RPC intact. Check all other profile writers before release. In a disposable environment, test ordinary users cannot change protected fields, can update personal settings, and the existing manager RPC still works only for authorized managers. Do not exercise privilege escalation against real accounts.

## Release sequence
1. Obtain a no-cost isolated database or explicitly approved alternative. Verify available storage and monthly egress; do not purchase resources.
2. Take a schema/grant snapshot and verify rollback capability. Review existing profile writers and apply the reviewed profile-permission patch in isolation. Verify role checks and run advisors.
3. Apply solemate_banner_setup_review.sql in isolation. Verify bucket size/MIME restrictions, published vs draft settings, organization-specific permissions, media fallback and manager-only publishing. Note public marketing media URLs can be accessed before publish. Add server-side config validation and test upload quota handling before release.
4. Apply solemate_combined_reporting_review.sql in isolation. Compare all-time, branch and date-filter totals using the verification script. Wire the shared manager RPC into the UI; connect the authorized Super Admin repository and wire combined_demonstration separately from actual financial figures. Preserve historical and actual-only reports.
5. Run authenticated end-to-end tests, including customer cart, POS, online orders, inventory, account management, new order lifecycle, and historical pagination beyond 1,000 rows. No real payment processing or inventory changes for synthetic tests.
6. Bundle remaining code changes and use one preview deployment. Review playable advertising assets, if available, before publishing. Obtain owner approval before live schema activation or production deployment.

## Rollback
Do not restore broad unsafe profile grants as a routine rollback. Diagnose any account-setting regression and use the minimum required permissions. For a banner regression, deactivate published content and retain the existing storefront fallback. Restore the prior application deployment and previously captured reporting function definition if necessary. Preserve all transactions and historical records; no SQL DELETE or TRUNCATE.
