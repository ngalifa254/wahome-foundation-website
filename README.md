# Responsive Nonprofit Website

This repository contains the Wahome Foundation website and the Miles for Minds event registration flow.

## Run locally in VS Code

Use two integrated terminal tabs from the repository root:

1. Start the Firebase Functions and Firestore emulators:

   ```powershell
   npm.cmd run emulators
   ```

   This builds the Functions source, then starts Auth (9099), Functions (5001), Firestore (8080), and the Emulator Suite UI (4000). The project is explicitly pinned to `wahome-foundation-dev`.

2. Start the Vite website:

   ```powershell
   npm.cmd run dev:emulator -- --host 127.0.0.1 --port 5173
   ```

   Open <http://127.0.0.1:5173/#/miles-for-minds> to use the site and admin dashboard. Emulator connections are opt-in. In PowerShell, add this line once to the ignored `.env.development.local` file (create it if needed):

   ```powershell
   Add-Content .env.development.local 'VITE_USE_EMULATORS=true'
   ```

   Keep your existing Firebase web app settings in that file. The emulator mode flag directs Auth, Firestore, and Functions to localhost; without it, local development uses the configured Firebase endpoints.

3. In a third terminal, seed the local Auth and Firestore emulators:

   ```powershell
   $env:FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080'
   npm.cmd run seed:emulator
   ```

   Admin login: `admin.local@example.test` / `LocalAdmin!2026`. Non-admin login: `viewer.local@example.test` / `LocalViewer!2026`.

   The seed command refuses to run without `FIRESTORE_EMULATOR_HOST` and refuses any project other than `wahome-foundation-dev`. It is safe to rerun; seeded records are overwritten by stable document IDs.

The local environment file `.env.development.local` is ignored by Git. It contains the development Firebase web app settings and may also contain Cloudflare's published Turnstile test site key and the PayPal sandbox web client ID. Do not put production secrets in the Vite environment file. See [PAYMENTS.md](PAYMENTS.md) to enable PayPal sandbox checkout.

To test against the cloud project instead, use the separate ignored `.env.cloud.local` file and run `npm.cmd run dev:cloud -- --host localhost --port 5173`; open `http://localhost:5173/#/miles-for-minds`. Set its `VITE_TURNSTILE_SITE_KEY` to a Cloudflare Turnstile site key configured for `localhost`, and set the matching `TURNSTILE_SECRET_KEY` in the production Firebase project. Cloudflare supports registering `localhost` as an allowed hostname for development. Deploy only the registration and dashboard functions:

```powershell
firebase.cmd functions:secrets:set TURNSTILE_SECRET_KEY --project production
firebase.cmd deploy --only functions:registerEvent,functions:listEventRegistrations --project production
```

The cloud mode writes test registrations to production Firestore. They remain unpaid unless someone starts PayPal checkout. To show registrations on the admin dashboard, enable Email/Password sign-in in Firebase Authentication, create an admin Auth user, and add `admins/{uid}` in Firestore with a `role` of `staff` or `superadmin`.

Roles and permissions are documented in [docs/rbac-permissions.md](docs/rbac-permissions.md). A record created by hand needs only `role`; `roles` is written beside it by the Team & roles screen and by `functions/scripts/migrate-admin-roles.cjs`, and an account with neither resolves to no permissions at all.

Once one administrator can sign in, the rest of the team is managed from the dashboard: **Settings → Team & roles**, under the account menu. It lists the team, defines the roles, and records every change to either. Seeing it needs `team.view`; changing anything needs `team.manage`, which only a superadmin has.

## Firebase project and billing

The Firebase CLI aliases are `default` (`wahome-foundation-dev`) for development and `production` (`wahome-foundation`) for the live project. Keep local development on the emulators. The production project uses the Blaze plan so it can run Cloud Functions.

Before the first production deployment, configure the `TURNSTILE_SECRET_KEY`, `PAYPAL_CLIENT_ID`, and `PAYPAL_CLIENT_SECRET` Functions secrets in the production project. Set `VITE_PAYPAL_CLIENT_ID` as a GitHub Actions repository variable for the Pages build. Follow [PAYMENTS.md](PAYMENTS.md) to configure PayPal sandbox and live checkout. Deploy production services with an explicit project alias, for example:

```powershell
firebase.cmd deploy --only firestore --project production
firebase.cmd deploy --only functions --project production
```

Firestore rules allow a signed-in user to read only their own admin role document; client writes remain denied. Other registration data is accessed through server functions. The dev alias remains the default, so a bare deploy command does not target production.
