# EJsolemate · PABEROLA Steps

A role-aware footwear operations and customer-store application for ORG-002. The uploaded EJJJJ.html prototype is the workflow reference; this repository migrates the system to Next.js, Supabase Auth, PostgreSQL, Storage, and Vercel.

## Current foundation
- Next.js App Router + TypeScript.
- Supabase SSR cookie sessions using `@supabase/ssr` and request proxy session refresh with `auth.getClaims()`.
- Server-side profile checks and role-gated application routes.
- Five roles only: Organization Manager (ROL-002), Staff (ROL-003), Cashier (ROL-004), Supplier (ROL-005), Customer (ROL-006). No Super Admin role.
- Public product catalog; private operations protected by PostgreSQL RLS.
- Supabase tables for organization, branches, profiles, customers, products, inventory, purchase orders, orders, payments, carts, notifications, and audit logs.
- Product image and private profile-avatar Storage buckets.

## Local setup
1. Install Node.js 20.9+ (Node 22 or 26 recommended) and npm.
2. Run `npm install`.
3. Copy `.env.example` to `.env.local` and enter the Supabase URL and publishable key.
4. Run `npm run dev` and open `http://localhost:3000`.

Never put a Supabase service-role or secret key in a `NEXT_PUBLIC_` variable or browser bundle. The publishable key is safe to expose only because database access is protected by RLS.

## Connected services
- GitHub: `ejayberina-svg/EJsolemate_Paberola`
- Supabase: `EJsolemate_Paberola` (`uqqawbwipqxjdtrrijmp`, ap-southeast-1)
- Vercel: `ejsolematepaberola` (already linked to the GitHub repository)

Supabase database migrations have been applied to the active project. Organization and branch records:
- ORG-002 — PABEROLA Steps
- BRN-004 — Steps Main Store, Lacson St., Bacolod City
- BRN-005 — Steps Branch 2, Talisay City

New public registrations are assigned Customer (ROL-006) by a database trigger. Staff, Cashier, Supplier, and Organization Manager accounts must be provisioned by an authorized manager. Never accept a role from user-editable signup metadata.

## First Organization Manager
No default manager account or password is created. Create the intended manager user through Supabase Auth using a verified email, then assign ROL-002 to that user's `profiles` row through the Supabase SQL editor as a trusted project administrator. Never share passwords or service-role keys in source control.

The restricted manager access function only changes role, branch, and account status; it does not expose employee identity-field editing.

## Environment variables
- `NEXT_PUBLIC_SUPABASE_URL` — project API URL.
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` — public publishable key.

These variables have been added to the linked Vercel project for Development, Preview, and Production. Payment-provider secrets are not configured; payment processing must remain clearly marked unavailable/demo until provider credentials and webhook verification are set up.

## Access policy summary
- Organization Manager: organization-wide dashboards, catalog, inventory, suppliers, purchase orders, users, payment logs, reports; no POS and no direct online-order fulfillment.
- Staff: assigned-branch inventory, product catalog/image tasks, purchase-order receiving, and online fulfillment; no POS or organization-wide settings.
- Cashier: assigned-branch POS and sales history only.
- Supplier: assigned purchase orders only.
- Customer: public catalog and own account/order data.

Database RLS is the security boundary; hiding a navigation link is not authorization.

## Implementation status
This is an initial foundation, not a claim that every workflow is complete. POS posting, atomic stock operations, full CRUD forms, payment webhook verification, complete supplier delivery actions, email delivery settings, and end-to-end role tests remain to be implemented and verified before live store operations.
