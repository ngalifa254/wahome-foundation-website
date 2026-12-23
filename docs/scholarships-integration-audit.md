# Adding the Student Center to /admin — what exists today

An audit of the repository as it stands, written before any Student Center
(scholarship management) code is added. Nothing here proposes changes; it
describes what is already true, so the new work can be planned around it.

Read with `guidelines/Guidelines.md`, which carries the project's standing rules.

---

## 1. How /admin works today

### There is one app, and it routes itself

The site is a single Vite + React app. `firebase.json` rewrites **every** path to
`/index.html`, so the server has no idea whether a visitor asked for `/about` or
`/admin/registrations` — the browser gets the same HTML and the React app decides
what to show.

`react-router` is in `package.json`, but the app shell does not use it. Routing is
hand-written in [App.tsx](../src/app/App.tsx), reading `window.location.pathname`
directly:

- `pagePaths` ([App.tsx:108](../src/app/App.tsx#L108)) maps the seven public pages
  to their URLs.
- `pageFromPathname` ([App.tsx:166](../src/app/App.tsx#L166)) turns a URL back into
  a page, with a legacy-URL table for old WordPress paths. **Anything unrecognised
  falls through to the home page** — there is no 404.
- Navigation inside the site goes through one `navigate` function, which calls
  `history.pushState` and then scrolls. `popstate` is listened to for Back/Forward.

### Which URLs count as admin

```
ADMIN_ROUTE          = "/admin/registrations"        (App.tsx:265)
ADMIN_PATH_ALIASES   = "/admin", "/admin/registration", "/admin/registrations"
isAdminPathname()    lowercases the path and strips trailing slashes
```

So `/Admin/`, `/admin/Registration` and `/admin/registrations` all reach the
dashboard. Anything else — including `/adminx` or `/admin/students` — is **not**
treated as admin and falls through to the public router, which shows the home page.
Adding a Student Center URL therefore means adding it to this set, or the page will
silently render the public home page instead.

Once an admin alias is recognised, an effect at
[App.tsx:2650](../src/app/App.tsx#L2650) quietly rewrites the address bar to
`/admin/registrations` with `replaceState`, carrying over any query string or
fragment. It does not add a history entry.

### The login guard

[App.tsx:2662](../src/app/App.tsx#L2662), and it is three lines:

```
if (isAdminRoute) {
  if (!isAuthenticated) return <AdminLoginForm … />;
  return <EventRegistrationsDashboard … />;
}
```

`isAuthenticated` is set by `onAuthStateChanged` — it is simply **"is someone
signed in with Firebase Auth"**. It does *not* check whether that person is an
admin. A signed-in non-admin (the seed script creates one,
`viewer.local@example.test`) sees the dashboard shell and then an error in every
panel, because the server refuses the data.

`verifyAdminRole()` in [adminAuth.ts:18](../src/lib/adminAuth.ts#L18) exists to do
that check, but **nothing imports it**. It is dead code today. The one client-side
Firestore read in the whole app lives inside it, so in practice the browser never
reads Firestore at all.

The sign-in screen itself is [AdminLoginForm.tsx](../src/app/components/AdminLoginForm.tsx):
email + password, plus a "forgot password" mode that calls
`sendPasswordResetEmail`. Both branches deliberately give the same message whether
or not the email exists.

### Real enforcement is server-side

Every admin Cloud Function re-reads `admins/{uid}` itself and demands a role of
`staff` or `superadmin`. For example `listEventRegistrations`
([functions/src/index.ts:1406](../functions/src/index.ts#L1406)), and the shared
helper `getAdminManagementContext` ([index.ts:757](../functions/src/index.ts#L757)).
This is the only thing actually protecting the data, and the project guidelines say
so explicitly: *"Admin checks are enforced server-side, never only in the UI."*

### Roles

Two roles, stored as `role` on `admins/{uid}`:

| Role | What it can do |
| --- | --- |
| `staff` | Everything in the dashboard, including adding and removing other **staff** |
| `superadmin` | The same, plus granting and removing the `superadmin` role |

The rules live in [functions/src/adminUserAccess.ts](../functions/src/adminUserAccess.ts):
only a superadmin may grant or remove superadmin, nobody can remove themselves, and
the last superadmin can never be removed. Admin accounts are created from inside the
dashboard (`createAdminUser`, [index.ts:832](../functions/src/index.ts#L832)), which
creates the Firebase Auth user and the `admins/{uid}` document together and rolls the
Auth user back if the Firestore write fails.

There is no third role, no per-feature permission flag, and no custom claims — the
role is read fresh from Firestore on every call.

### Navigation inside the dashboard

[EventRegistrationsDashboard.tsx](../src/app/EventRegistrationsDashboard.tsx) is a
single 1,335-line component. Its left sidebar switches a piece of React state:

```
type DashboardView = "registrations" | "donations" | "sponsors"
                   | "inquiries" | "reports" | "settings";   (line 202)
```

The URL never changes as you move between views, so **dashboard views cannot be
linked to or bookmarked**, and a refresh always lands back on Registrations. A
Student Center added as another `DashboardView` entry inherits that behaviour; a
Student Center added as its own URL needs new entries in `ADMIN_PATH_ALIASES` and a
rethink of the `replaceState` normaliser above.

---

## 2. Public pages that show scholar content

**Short answer: all of it is hardcoded in `App.tsx`, and every photo is a file in
`src/imports/` compiled into the bundle. No scholar content comes from Firestore or
Cloud Storage. There is no Cloud Storage in this project at all.**

Photos are brought in as ES imports at the top of `App.tsx`
([lines 1–44](../src/app/App.tsx#L1-L44)), e.g. `import alexPhoto from
"@/imports/Alex.jpg"`. Vite hashes each one into `dist/assets/` at build time. To
change a scholar photo today you replace a file in the repo and redeploy.

### /thomas-dk-wahome-scholarship — "Scholar Profiles"

The main one. [App.tsx:1919](../src/app/App.tsx#L1919) onward.

- Five scholars — Alex Karani, Jedidah Watetu, James Ndungu, Newton Njenga, Samuel
  Mutero — written as an **inline array literal inside the JSX**
  ([App.tsx:1933–1994](../src/app/App.tsx#L1933-L1994)). Each entry carries a name,
  an all-caps label ("FUTURE AGRONOMIST"), a two-line headline, a quote, a context
  paragraph, the imported photo, and per-scholar layout tweaks (`objectPosition`,
  `headlineSize`).
- The array is not exported, not typed, and not reused anywhere else.
- Section anchor: `id="scholars"`, which the home page links to.

### /thomas-dk-wahome-scholarship — Rita Wanjira success story

Above the profiles, at [App.tsx:1758](../src/app/App.tsx#L1758). Three string
constants (`RITA_NAME`, `RITA_STANDFIRST`, `RITA_BODY`) plus
`ritaGraduationPhoto` (`src/imports/Rita1.jpg`), rendered at
[App.tsx:1873](../src/app/App.tsx#L1873).

There is a long comment above those constants: only three facts about Rita were
supplied, every sentence is built from those three, and nothing may be added. She is
a real, named person. This card replaced a standalone `/the-success-story` page,
which now 301s here from both `firebase.json` and the `legacyPagePaths` table.

### / (home page) — scholar quote band

[App.tsx:1424](../src/app/App.tsx#L1424). Alex Karani's photo and a quote, with a
"Meet our scholars" link that navigates to the scholarship page's `#scholars`
section. The quote text here is a **separate copy** of the wording on the
scholarship page, not a shared constant — the two already differ slightly ("High
School" vs "high school").

### /prize-giving — event gallery

[App.tsx:2039](../src/app/App.tsx#L2039) uses `import.meta.glob` to sweep
`src/imports/gallery/*.{png,jpg,jpeg,webp,…}` into the slideshow. A second guard,
the `peoplePhotos` set at [App.tsx:2051](../src/app/App.tsx#L2051), filters out every
portrait of a trustee, scholar or protégé in case one is dropped into that folder by
mistake. **Any new scholar photo added to the repo must be added to that set**, or it
risks appearing in the Prize Giving slider.

### Other people on public pages (not scholars, but adjacent)

- `/about` — seven board members with photos and biographies, inline at
  [App.tsx:1434](../src/app/App.tsx#L1434) onward.
- `/mentorship` and `/prize-giving` — two mentorship protégés, Cynthia and George,
  inline at [App.tsx:2423](../src/app/App.tsx#L2423) and
  [App.tsx:2547](../src/app/App.tsx#L2547).

### What the public site *does* fetch at runtime

Three Cloud Function callables, and nothing else:

| Where | Callable |
| --- | --- |
| `RegistrationForm.tsx` | `registerEvent` |
| `EventPage.tsx` | `submitSponsorInquiry` |
| Donate modal in `App.tsx` | `startDonationPayPalOrder`, `captureDonationPayPalOrder`, `recordMpesaDonation` |

Plus `paypalWebhook`, an HTTP function PayPal calls directly.

---

## 3. Firestore and Storage rules the public site depends on

### Firestore

[firestore.rules](../firestore.rules) is eleven lines and denies effectively
everything:

```
match /admins/{uid} {
  allow read:  if request.auth != null && request.auth.uid == uid;
  allow write: if false;
}
match /{document=**} {
  allow read, write: if false;
}
```

So: a signed-in user may read their own admin role document; no client may write
anything, anywhere; no client may read anything else. All real data access goes
through Cloud Functions using the Admin SDK, which bypasses rules entirely.

**The public site depends on none of this.** The only client-side read allowed —
`admins/{uid}` — is made solely by `verifyAdminRole`, which nothing calls. Public
pages never touch Firestore.

Collections currently written by the Functions (Admin SDK, so rules do not apply):
`admins`, `eventRegistrations`, `donations`, `donationAttempts`, `eventSponsors`,
`eventSponsorshipInquiries`.

`firestore.indexes.json` is empty (`"indexes": []`). Any Student Center query that
combines a filter and a sort, or filters on two fields, will need an index added
here — otherwise it fails at runtime in production with a "requires an index" error.

### Cloud Storage

**There is none.** No `storage.rules` file, no `storage` block in `firebase.json`,
and no code anywhere imports `firebase/storage` or calls `getStorage`. The only
trace is `VITE_FIREBASE_STORAGE_BUCKET`, passed into the Firebase config object and
never used.

If the Student Center needs to upload student photos or documents, Cloud Storage has
to be set up from scratch: a bucket, a `storage.rules` file, a `storage` entry in
`firebase.json`, and a deploy target. Until rules exist, a newly enabled bucket
starts from the Firebase default — which is not "deny all" — so the rules must land
in the same change as the bucket.

---

## 4. Build and deploy

### One bundle, one deploy — admin included

Yes: **the admin dashboard ships in the same JavaScript bundle as the public
website.** `src/main.tsx` imports `App.tsx`, `App.tsx` imports
`EventRegistrationsDashboard`, which imports `AdminReportsPage`, and there is no
`React.lazy`, no dynamic import, and no `manualChunks` config in
[vite.config.ts](../vite.config.ts). The last build produced a single
`dist/assets/index-*.js` of about **2.4 MB** (uncompressed) plus one 183 KB CSS file
— every visitor to the home page downloads the admin dashboard, ExcelJS, Recharts and
all.

So anything the Student Center adds to the dashboard is downloaded by every visitor
to the public site.

Build: `pnpm build` → `vite build` → `dist/`. `base` comes from `VITE_BASE_PATH`,
defaulting to `/`.

### The pipeline

[.github/workflows/firebase-deploy.yml](../.github/workflows/firebase-deploy.yml),
on pull requests to `main`, pushes to `main`, and manual dispatch.

**validate** (runs on PRs too):

1. `pnpm install --frozen-lockfile` and `npm ci --prefix functions`
2. Lint functions, then lint the frontend using the functions workspace's ESLint
   (`--config .eslintrc.frontend.cjs ../src`)
3. Typecheck the frontend: `tsc --noEmit --project ../tsconfig.json`
4. Build functions, then build the frontend

**deploy** (push to `main` or manual dispatch on `main` only):

1. Rebuild
2. Check that eight `VITE_*` GitHub Secrets exist, and refuse to continue unless
   `VITE_FIREBASE_PROJECT_ID` is exactly `wahome-foundation`
3. Build with those secrets baked in
4. Authenticate with `FIREBASE_SERVICE_ACCOUNT_WAHOME_FOUNDATION`
5. Write `PAYPAL_MODE=live` into `functions/.env.wahome-foundation`
6. `firebase deploy --project wahome-foundation --only hosting,functions,firestore`

That last line is the thing to keep in mind: **one command deploys the website, the
Cloud Functions and the Firestore rules together.** There is no way to ship a change
to one without shipping the others, and a push to `main` is a production deploy.

Functions also have a `predeploy` hook in `firebase.json` that runs their lint and
build again.

### Projects

`.firebaserc`:

- `default` → `wahome-foundation-dev`
- `production` → `wahome-foundation`

The dev alias is the default deliberately, so a bare `firebase deploy` cannot hit
production by accident. Production is on the Blaze plan.

Local development runs against the emulators (Auth 9099, Functions 5001, Firestore
8080, UI 4000) pinned to `wahome-foundation-dev`; `npm run seed:emulator` refuses to
run against anything else. See the README for the full loop.

### Deploying to a Firebase preview channel

There is **no preview-channel step in the workflow today** — pull requests validate
but never deploy anywhere. To get one, either run it by hand:

```powershell
pnpm build
firebase.cmd hosting:channel:deploy student-center --project production --expires 7d
```

…or add a job to the workflow using `FirebaseExtended/action-hosting-deploy@v0` with
`channelId: pr-${{ github.event.number }}` and the existing service-account secret.

Four things to know before relying on a preview channel here:

1. **A preview channel is hosting only.** It serves your built files, but it talks to
   the *same* Cloud Functions and the *same* Firestore as whichever project you
   deployed it to. A preview of the Student Center built against
   `wahome-foundation` reads and writes **live production data**. Rules and indexes
   are not previewable at all.
2. **The channel gets its own domain** (`wahome-foundation--student-center-xxxx.web.app`).
   Admin sign-in will fail there until that domain is added to Firebase
   Authentication → Settings → Authorized domains.
3. **Turnstile is hostname-bound.** The spam check on the donation and registration
   forms will fail on a channel domain unless the site key allows it.
4. **The build needs the `VITE_*` values.** Without a valid-looking API key,
   `src/lib/firebase.ts` sets `firebaseApp` to `null` and everything
   Firebase-backed — including the admin login — is inert. That is by design, but it
   makes an unconfigured preview look broken.

A safer preview path for Student Center work: deploy the channel against
`--project default` (`wahome-foundation-dev`) with the dev `VITE_*` values, after
deploying functions and rules to the dev project first.

---

## 5. Risks — what a change under /admin could break on the public site

Ordered roughly by how likely it is to bite.

**1. The admin bundle is the public bundle.** No code splitting at all. Every
kilobyte the Student Center adds — a date picker, a chart library, a PDF generator —
is downloaded by every visitor to the home page, on top of the 2.4 MB already there.
This is the most certain cost of the work: it is not a maybe, it happens
automatically. Mitigation is to lazy-load the dashboard behind `React.lazy`, which is
itself a change to the public site's loading behaviour and should be tested
separately.

**2. One deploy ships everything.** `firebase deploy --only hosting,functions,firestore`
means a Student Center change that only touches `/admin` still redeploys the public
website, every Cloud Function (including the payment ones), and the Firestore rules.
A broken Functions build fails the whole deploy; a successful one replaces the live
payment functions. A push to `main` is a production release.

**3. `App.tsx` is one 2,742-line file holding both the public pages and the admin
gate.** The Student Center will almost certainly need edits near the top of it — the
`Page` union, `pagePaths`, `ADMIN_PATH_ALIASES`, the guard. A mistake in
`pageFromPathname` or `pagePaths` breaks public URLs, and because unknown paths fall
through to the home page rather than a 404, **a broken public route fails silently**:
`/wells-of-hope` would just quietly show the home page, with no error anywhere.

**4. A new admin path that is not in `ADMIN_PATH_ALIASES` renders the public home
page.** The same silent failure, in the other direction. Conversely, broadening
`isAdminPathname` carelessly — a prefix match on `/admin` instead of the current
exact-alias set — would capture any future public path starting with those letters.

**5. Firestore rules are deployed with the same command and currently deny
everything.** If the Student Center is given direct client-side Firestore access, the
rules file has to be opened up. A mistake there is the one failure mode in this list
that exposes data rather than breaking a page, and the project guidelines require
Akim's review for rules changes. The safe pattern is the one already in use: keep the
rules closed and go through Cloud Functions.

**6. Scholar content on the public site is hardcoded, so the Student Center will
desynchronise from it on day one.** The five Scholar Profiles, the home-page quote
band, and Rita's card are all literal strings in `App.tsx`. The moment staff can edit
a student record in the admin, the public page will still show whatever was compiled
into the bundle. Worse, the home page holds its own slightly different copy of Alex's
quote — there is already drift between two hardcoded copies. If the plan is for the
public page to read from the Student Center eventually, that is a second, separate
piece of work with its own risks (a Firestore read on a public page, a loading state,
and a cache story), not a side effect of the admin build.

**7. Scholar photos are build-time imports, filtered by hand.** If Student Center
photos are uploaded and then also dropped into `src/imports/`, remember the
`peoplePhotos` set at [App.tsx:2051](../src/app/App.tsx#L2051): a portrait placed in
`src/imports/gallery/` and not added to that set is published in the Prize Giving
slideshow on a public page. The existing comment flags this as a real hazard.

**8. New Firestore queries need indexes, and `firestore.indexes.json` is empty.** A
query that works against the emulator (which creates indexes on demand) can fail in
production. Because indexes deploy with everything else, a missing one surfaces only
after the production deploy.

**9. Named, real people and privacy.** Scholars are minors in several cases, and the
guidelines already restrict what may be published about Rita and what personal data
may be shown or exported. A Student Center holds far more — schools, guardians,
possibly financial need. Anything that flows from it to a public page needs the same
restraint, and admin exports need the existing privacy rule applied.

**10. Auth changes hit the public site too.** The donation and registration flows do
not require sign-in, but they share the same `firebaseApp` and the same Auth instance.
Changes to how authentication is initialised in
[src/lib/firebase.ts](../src/lib/firebase.ts) or
[src/lib/adminAuth.ts](../src/lib/adminAuth.ts) — for instance, wiring up the unused
`verifyAdminRole` and the Firestore read it performs — affect every page, because
`main.tsx` imports `./lib/firebase` unconditionally.

**11. Hosting headers and the no-cache rule.** `firebase.json` sets
`Cache-Control: no-cache, max-age=0, must-revalidate` on `**`, overridden only for
`assets/**` and media. Any new hosting rule, redirect or rewrite added for the
Student Center sits in the same ordered lists as the ~40 legacy redirects for the old
WordPress URLs, and the catch-all `**` → `/index.html` rewrite must stay last.

**12. Lint and typecheck run over `src` as a whole.** The validate job lints the
frontend with the functions workspace's ESLint config and typechecks with
`tsc --noEmit`. A type error anywhere in the new admin code blocks the deploy of the
public site as well. That is a safety feature, but it means the Student Center branch
must be green before anything else can ship.

---

## Quick reference

| Thing | Where |
| --- | --- |
| Admin route and aliases | [App.tsx:265–278](../src/app/App.tsx#L265-L278) |
| Login guard | [App.tsx:2662](../src/app/App.tsx#L2662) |
| Sign-in form | [AdminLoginForm.tsx](../src/app/components/AdminLoginForm.tsx) |
| Unused client role check | [adminAuth.ts:18](../src/lib/adminAuth.ts#L18) |
| Server-side role rules | [functions/src/adminUserAccess.ts](../functions/src/adminUserAccess.ts) |
| Dashboard views | [EventRegistrationsDashboard.tsx:202](../src/app/EventRegistrationsDashboard.tsx#L202) |
| Scholar Profiles (public) | [App.tsx:1919–1995](../src/app/App.tsx#L1919-L1995) |
| Rita's story (public) | [App.tsx:1758](../src/app/App.tsx#L1758), [App.tsx:1873](../src/app/App.tsx#L1873) |
| Home-page scholar band | [App.tsx:1424](../src/app/App.tsx#L1424) |
| People-photo exclusion list | [App.tsx:2051](../src/app/App.tsx#L2051) |
| Firestore rules | [firestore.rules](../firestore.rules) |
| Hosting, functions, emulators | [firebase.json](../firebase.json) |
| Deploy pipeline | [.github/workflows/firebase-deploy.yml](../.github/workflows/firebase-deploy.yml) |
| Project aliases | [.firebaserc](../.firebaserc) |
| Standing project rules | [guidelines/Guidelines.md](../guidelines/Guidelines.md) |
