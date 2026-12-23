# Serving the Student Center under /admin/scholarships

A plan for putting the Student Center (the `scholar-app` repo, an App Hosting
backend) behind `wahomefoundation.com/admin/scholarships` using a Firebase
Hosting rewrite, without touching a single public page.

**Nothing in this plan has been applied.** No file in `src/` was changed,
`firebase.json` was not edited, nothing was committed, pushed or deployed. The
`firebase.json` change is given below as a patch to apply by hand and revert.

Read with [`docs/scholarships-integration-audit.md`](scholarships-integration-audit.md)
(this repo) and `docs/integration-audit.md` in `scholar-app`.

---

## 0. What was actually verified

| Claim | How | Result |
| --- | --- | --- |
| The backend and its Cloud Run service | `firebase apphosting:backends:get --json` | ✅ found, see §1 |
| `europe-west4` is a supported `run` rewrite region | Firebase docs | ✅ it is on the published list |
| No redirect intercepts `/admin/scholarships*` | Ran all 40 redirect regexes against 9 candidate paths | ✅ none match |
| No redirect currently intercepts the public pages | Same script, 7 `pagePaths` + 2 admin paths | ✅ none match |
| The Student Center is live and responds | `curl -D -` on the hosted.app URL | ✅ `307 → /login?next=%2F` |
| The app already uses the one cookie name Hosting forwards | Code read + docs | ✅ `__session` |
| `staging` channel does not exist yet | `firebase hosting:channel:list` | ✅ only `live` |

Two things could **not** be verified from this machine and must be checked
before the test: the Cloud Run service's **ingress** setting and whether it
**allows unauthenticated invocations**. `gcloud` is not installed here.
Commands are in §1.

---

## 1. The Cloud Run service behind the backend

### What is there

```
$ firebase apphosting:backends:get student-center --project wahome-foundation --json
```

```json
"name": "projects/wahome-foundation/locations/europe-west4/backends/student-center",
"uri": "student-center--wahome-foundation.europe-west4.hosted.app",
"managedResources": [
  { "runService": { "service": "projects/47753704930/locations/europe-west4/services/student-center" } }
],
"serviceAccount": "firebase-app-hosting-compute@wahome-foundation.iam.gserviceaccount.com",
"runtime": { "value": "nodejs24" },
"servingLocality": "GLOBAL_ACCESS"
```

So:

| | |
| --- | --- |
| **Cloud Run service id** | `student-center` |
| **Region** | `europe-west4` |
| **Project** | `wahome-foundation` (number `47753704930`) — the same project as Hosting |
| **Runtime** | Node.js 24, served by the App Hosting Next.js adapter |

The service name happens to match the backend id. Do not assume that stays
true — App Hosting owns this resource and may rename or replace it. Re-read
`managedResources` before relying on the name again.

### Is a Hosting `run` rewrite to it supported?

**Yes, with two caveats to confirm.**

- **Region: supported.** Firebase publishes a list of regions that `run`
  rewrites work from, and `europe-west4` is on it
  ([Hosting + Cloud Run](https://firebase.google.com/docs/hosting/cloud-run),
  [Configure Hosting behavior](https://firebase.google.com/docs/hosting/full-config)).
  There is a separate "for best performance, colocate with Hosting" list
  (`us-west1`, `us-central1`, `us-east1`, `europe-west1`, `asia-east1`) —
  that is advice, not a requirement. `europe-west4` is not on it, so expect
  some added latency on cache misses.
- **Same project: satisfied.** The service is in `wahome-foundation`, which is
  also the Hosting project.
- **Caveat 1 — ingress must be `all`.** The docs are explicit: a native rewrite
  "requires your Cloud Run service's Ingress setting to be All". With
  *Internal* or *Internal and Cloud Load Balancing*, the rewrite returns
  **403 Forbidden**.
- **Caveat 2 — unauthenticated invocation.** Hosting calls the service without
  a credential, so the service must permit it. The docs cover this only as a
  deploy-time prompt, not as a named rewrite requirement, but a service that
  requires IAM auth will return 403 the same way.

Check both before testing (gcloud is not installed on this machine):

```bash
gcloud run services describe student-center \
  --region europe-west4 --project wahome-foundation \
  --format='value(metadata.annotations["run.googleapis.com/ingress"])'
# want: all

gcloud run services get-iam-policy student-center \
  --region europe-west4 --project wahome-foundation
# want: roles/run.invoker granted to allUsers
```

If either is wrong, changing it by hand is possible but **App Hosting manages
this service and may reset it on the next rollout**. Treat a hand-edit as part
of the experiment, not as the final design.

### If the rewrite turns out not to be usable

In rough order of how well each fits this project:

1. **A subdomain on the App Hosting backend** — `scholarships.wahomefoundation.com`,
   added as a custom domain on the backend itself. No rewrite, no `basePath`,
   no proxy, nothing to go wrong on the public site, and the Student Center
   keeps its own CDN. The cost is that it is a *different origin*, so the
   one-click hand-off in §4 needs CORS and a `SameSite=None` cookie, or staff
   simply sign in again. **If the only real requirement is "reachable from the
   admin sidebar", this is the cheapest and safest answer, and it is worth
   deciding against it deliberately rather than by default.**
2. **Global external Application Load Balancer with a serverless NEG** — the
   documented route when ingress must stay restricted. Gives a true path rule
   for `/admin/scholarships/*` on the apex domain. Costs a forwarding rule
   (roughly US$18/month before traffic) and moves DNS and TLS off Firebase
   Hosting for the whole site, which is a much larger change than this plan.
3. **Proxy through a Cloud Function in this repo** — an `onRequest` function
   that forwards to the backend. Not recommended: two hops, Hosting's 60-second
   ceiling on top of the function's own, and `/api/files` streams bodies, which
   a naive proxy will buffer.
4. **Serve the Student Center from this repo's own Cloud Run service** instead
   of App Hosting. Full control, but it means owning the Next.js build and
   deploy pipeline here, which is most of the merge work anyway.

---

## 2. The `firebase.json` change

### Ordering, and why there are two rules

Hosting's response priority is: reserved `/__/*` paths → redirects → exact
static file → rewrites (first match wins) → 404. Two consequences:

- The new rules must sit **before** `{ "source": "**" }`, or the catch-all
  swallows them and serves the public SPA shell. The audit flagged what that
  looks like: `pageFromPathname` does not recognise `/admin/scholarships`, so
  the visitor silently gets the **public home page** — no error anywhere.
- `/admin/scholarships/**` does **not** match the bare path
  `/admin/scholarships`. Without a second rule for the bare path, the entry
  point itself falls through to that same silent home page. Hence two entries.

Position relative to `/assets/**` is immaterial — that rule can never match an
`/admin/scholarships` path — so the patch leaves it where it is.

### The diff

```diff
--- a/firebase.json
+++ b/firebase.json
@@ -119,10 +119,24 @@
     "rewrites": [
       {
         "source": "/assets/**",
         "destination": "/__asset-not-found__"
       },
+      {
+        "source": "/admin/scholarships",
+        "run": {
+          "serviceId": "student-center",
+          "region": "europe-west4"
+        }
+      },
+      {
+        "source": "/admin/scholarships/**",
+        "run": {
+          "serviceId": "student-center",
+          "region": "europe-west4"
+        }
+      },
       {
         "source": "**",
         "destination": "/index.html"
       }
     ]
```

Nothing else in the file changes: not `public`, not `ignore`, not one of the
eight `headers` blocks, not one of the forty `redirects`, not the `firestore`,
`functions` or `emulators` sections.

### Two header interactions this creates

Both follow from the docs' note that **custom header matching happens before
rewrites are applied**, so this repo's `headers` rules land on the proxied
Next.js responses too:

- `{ "source": "**", "Cache-Control": "no-cache, max-age=0, must-revalidate" }`
  will very likely override the `private, max-age=86400` that
  `GET /api/files` sets on photos, and the long cache on `_next/static/**`
  chunks. Correctness is unaffected — `/api/files` forwards `If-None-Match`,
  so revalidation still costs no bytes — but thumbnails and JS chunks stop
  being cached by the browser. Confirm empirically on the channel (§5, step 8)
  before deciding whether a narrow `/admin/scholarships/_next/static/**`
  header rule is worth adding later.
- `Strict-Transport-Security` is applied to `**` as well. Harmless here.

Also inherited: **Hosting times a request out at 60 seconds and returns 504.**
A full-collection CSV export or `recomputeAllScores` over a large `applicants`
collection could reach that.

---

## 3. What the Student Center app needs

A Hosting `run` rewrite is a reverse proxy, not a path mapper: the **full
original path is forwarded** to Cloud Run, prefix included. The app therefore
has to believe it lives at `/admin/scholarships`. (The docs state full-path
forwarding explicitly only for Cloud Functions, not Cloud Run — §5 step 7
verifies it for real before anything else is built on it.)

All changes below are in the `scholar-app` repo. None are in this one.

### 3.1 `next.config.ts` — the base path

```ts
basePath: "/admin/scholarships",
```

`assetPrefix` defaults to `basePath`, so `_next/static/**` is served under the
prefix automatically. Do **not** set a different `assetPrefix`; that breaks it.

`next/link`, `useRouter`, and App Router `redirect()` all apply `basePath`
automatically. `revalidatePath()` takes basePath-less internal route paths, so
all 64 calls stay as they are.

### 3.2 `src/proxy.ts` — the unauthenticated redirect

This is a confirmed break, not a theoretical one. The live app today answers:

```
$ curl -D - https://student-center--wahome-foundation.europe-west4.hosted.app/
HTTP/1.1 307 Temporary Redirect
location: /login?next=%2F
x-fah-adapter: nextjs-14.0.21
```

The proxy builds that with `new URL("/login", request.url)`, which does **not**
apply `basePath`. Mounted under the rewrite it would send the browser to
`https://wahomefoundation.com/login` → no such rewrite → catch-all →
`index.html` → **the public home page**. Every signed-out visit would land
there instead of the sign-in screen.

Fix by cloning `request.nextUrl` (a `NextURL` re-applies `basePath` when it is
serialised) rather than constructing a `URL` from `request.url`.

Two further things to confirm while in this file:

- Proxy/middleware `matcher` patterns are matched against the path **without**
  `basePath`, so the existing matcher should keep working unchanged — verify,
  because getting it wrong either locks out the install assets or opens up
  every page.
- The `next` parameter is built from `request.nextUrl.pathname`, which excludes
  `basePath`. That is what you want: `router.replace(next)` in `LoginForm`
  re-applies the prefix. Confirm it does not end up doubled.

### 3.3 Asset and file paths

- **Install assets move.** `/icon-192.png`, `/manifest.webmanifest`,
  `/wahome-logo.png` and friends become
  `/admin/scholarships/icon-192.png` and so on. The manifest's `start_url` is
  `/` and must become `/admin/scholarships` (or Next's basePath handling must
  be confirmed to rewrite it) or the installed app opens the public site.
- **Stored file URLs are the biggest problem.** Every photo and document URL in
  Firestore is stored as a root-relative `/api/files?path=…`. Under the new
  mount those resolve to `https://wahomefoundation.com/api/files?…` → public
  catch-all → **public home page**. So **every photo and every document link
  breaks**, across all three record types.

  Where they are rendered:

  | Kind | Sites | Through a helper? |
  | --- | --- | --- |
  | Photos | `ui/applicant-avatar.tsx:36`, `ui/portrait.tsx:32` | Yes — both go through `photoVariantUrl()` |
  | Documents | `applicants/DocumentsTab.tsx:150` and `:210`, `scholars/ScholarDocuments.tsx:150`, `resources/ManagedFiles.tsx:119` | **No — raw `href={url}`** |

  **Prefix at read time, do not migrate the data.** The stored string is also
  the key that `storagePathFromPrivateUrl()` parses back out in
  `bulk-actions.ts`, `actions.ts` and the backfill script; rewriting it in
  Firestore means touching every one of those and leaves the collection
  unmigratable if the mount point ever changes again. `photoVariantUrl()` is
  already a choke point for photos; the four document sites need an equivalent.

### 3.4 `ALLOWED_ORIGINS`

Exact string match on the `Origin` header, comma-separated, no trailing slash.
It needs **every** origin the app is reachable from, which after this change is
more than one:

```
https://student-center--wahome-foundation.europe-west4.hosted.app,
https://wahomefoundation.com,
https://wahome-foundation--staging-<hash>.web.app
```

Add `https://www.wahomefoundation.com` too if that host serves the site. Drop
the staging entry once the experiment is over. Changing this is an App Hosting
env change (`apphosting.yaml`), so it needs a Student Center deploy.

### 3.5 The session cookie

| | Now | Should be |
| --- | --- | --- |
| Name | `__session` | **keep exactly** |
| Path | `/` | `/admin/scholarships` |

The name is already right, and that is lucky rather than planned: **Firebase
Hosting strips every inbound cookie except `__session`** before forwarding to
Cloud Run, and includes it in the CDN cache key so two people cannot be served
each other's cached page ([Firebase cache docs](https://firebase.google.com/docs/hosting/manage-cache?hl=es-419),
[NextAuth discussion #5301](https://github.com/nextauthjs/next-auth/discussions/5301),
[a case of this exact breakage](https://github.com/Lumertech/Lumera-Gemini-edit/pull/126)).
Any other cookie name and the session would simply vanish at the proxy. There
is a 4096-byte cap; the current token is a few hundred bytes, so there is room.

Narrowing `path` to `/admin/scholarships` stops the cookie riding along on
every public page request. `sameSite: "lax"` and `secure` need no change — and
note the mount makes the cookie genuinely first-party for the first time.

Firebase Auth authorized domains already include `wahomefoundation.com`,
because this repo's admin signs in there.

### 3.6 Things that break at the old URL

With `basePath` set, `https://student-center--wahome-foundation.europe-west4.hosted.app/`
stops working — every route moves under `/admin/scholarships`. Consequences:

- The hosted.app URL becomes `…hosted.app/admin/scholarships`, which is odd but
  harmless.
- `defaultUrl` in `electron/main.cjs` points at the hosted.app root. The desktop
  shell is on hold, but it would open a 404.
- **You cannot test `basePath` without deploying it**, and deploying it means
  pushing to `scholar-app`'s `main`, which App Hosting deploys automatically.
  There is no preview-channel equivalent for an App Hosting backend. Either
  accept a short window where the current URL changes shape, or create a second
  App Hosting backend from a branch and point the rewrite at *that* service for
  the experiment. **The second option is the right one if anyone is using the
  Student Center day to day** — see §5, step 0.

---

## 4. The sign-in hand-off

### The shape of it

The website's admin is signed in with the Firebase client SDK; the Student
Center wants its own `__session` cookie. Once both live on
`wahomefoundation.com` they are same-origin, so the hand-off is one fetch:

```
Admin sidebar "Scholarships" clicked
  └─ idToken = await auth.currentUser.getIdToken(true)
  └─ POST /admin/scholarships/api/auth/session   { idToken }
       credentials: "same-origin"        → Set-Cookie: __session=…; Path=/admin/scholarships
  └─ window.location.assign("/admin/scholarships")
```

The browser sets `Origin: https://wahomefoundation.com` itself, which
`isAllowedOrigin` will accept once §3.4 is done. A full page load (not
`pushState`) is required: the Student Center is a separate app served by Cloud
Run, not a route in the Vite bundle.

### The part that will not work as written

**`getIdToken(true)` does not reset `auth_time`.** It refreshes the ID token,
but `auth_time` records when the person actually authenticated, and
`POST /api/auth/session` rejects anything older than five minutes:

```ts
if (!Number.isFinite(authTime) || Date.now() / 1000 - authTime > 5 * 60 || …)
  return 401 AUTHENTICATION_TOO_OLD
```

An admin who signed in to the dashboard ten minutes ago — i.e. almost always —
gets `401 AUTHENTICATION_TOO_OLD`. The hand-off succeeds only in the first five
minutes of a session. This needs deciding before it is built:

| Option | What it costs |
| --- | --- |
| **Re-authenticate on click** — `reauthenticateWithCredential` with a freshly typed password, which does bump `auth_time` | A password prompt every time; honest, and arguably right for children's records |
| **Widen the window** in the Student Center for this flow | Weakens the freshness guarantee on the one endpoint that mints sessions |
| **Let the Student Center do its own sign-in** — the link just navigates, and `/admin/scholarships/login` handles it, with `?next=` preserving the destination | A second sign-in, but zero new code and no weakening of anything. **Start here** |

The third option is also the only one that still works if the apps end up on
different origins (§1 alternative 1), which makes it the safest first step.

### Error handling the link needs

Whatever is chosen, the click must handle: `401 AUTHENTICATION_TOO_OLD`,
`403 STAFF_ACCESS_DENIED` (signed in to the website dashboard but not in
`admins` with a staff role — possible, since the two apps resolve access
differently), `403 INVALID_REQUEST_ORIGIN` (misconfigured `ALLOWED_ORIGINS`),
and `500 SESSION_CREATE_FAILED`. Silently navigating on failure drops the
person on `/admin/scholarships/login` with no explanation — or, if §3.2 is not
fixed, on the public home page.

---

## 5. Testing on the `staging` channel only

A Hosting preview channel serves your built files but **talks to the same Cloud
Run service, the same Cloud Functions and the same Firestore as live**. This
test therefore reads and writes **production scholarship data**. Rules,
indexes and functions are not previewable and are not touched by a channel
deploy.

`firebase hosting:channel:deploy` deploys **hosting only** — it cannot touch
Functions or Firestore rules. That is what makes this safe to run.

### Step 0 — decide what the rewrite points at

If anyone is using the Student Center day to day, create a second App Hosting
backend from a branch with `basePath` set and point `serviceId` at *its* Cloud
Run service, so the live one keeps working at its current URL. Otherwise accept
that the hosted.app URL changes shape for the duration.

### Step 1 — confirm the Cloud Run service will accept Hosting

```bash
gcloud run services describe student-center \
  --region europe-west4 --project wahome-foundation \
  --format='value(metadata.annotations["run.googleapis.com/ingress"])'

gcloud run services get-iam-policy student-center \
  --region europe-west4 --project wahome-foundation
```

Stop here if ingress is not `all` or `allUsers` lacks `roles/run.invoker`.

### Step 2 — apply the patch, outside git

Save the diff from §2 to a scratch file **outside the repo**, then:

```powershell
cd C:\Users\gngan\Downloads\wahome-foundation-website
git stash list                      # note what is already stashed
git apply --check "$env:TEMP\scholarships-rewrite.patch"
git apply "$env:TEMP\scholarships-rewrite.patch"
git diff --stat                      # expect: firebase.json | 14 +
```

`--check` first: if the context has moved, it fails without writing anything.

### Step 3 — build the public site the way the channel needs

```powershell
pnpm install --frozen-lockfile
pnpm exec vite build --mode cloud
```

**Not `pnpm build`.** That runs a bare `vite build`, and this repo has no
`.env.production*` file — so the bundle would ship with no Firebase API key,
`firebaseApp` would be `null`, and the admin login would be dead on arrival.
`--mode cloud` loads `.env.cloud.local`, which targets `wahome-foundation`.
`vite build` is a production build regardless of mode, so the emulator wiring
in `src/lib/firebase.ts` is still compiled out.

### Step 4 — deploy to the channel, and only the channel

```powershell
firebase hosting:channel:deploy staging --project production --expires 7d
```

Note the explicit `--project production`. The default alias is
`wahome-foundation-dev`, where the Cloud Run service does not exist.

The command prints a URL of the form
`https://wahome-foundation--staging-<hash>.web.app`. Keep it; several steps
need it. (No `staging` channel exists yet, so this creates one.)

### Step 5 — authorise the channel origin

Before anything will sign in:

- Add the channel URL to `ALLOWED_ORIGINS` in `scholar-app`'s
  `apphosting.yaml` and deploy the Student Center.
- Add the channel domain under Firebase console → Authentication → Settings →
  Authorized domains.

### Step 6 — prove the proxy is reached

The App Hosting adapter stamps every response it serves with `x-fah-adapter`.
Nothing from the Vite site has that header, which makes it an exact test of
*which* backend answered:

```bash
CH=https://wahome-foundation--staging-<hash>.web.app

for p in /admin/scholarships /admin/scholarships/ /admin/scholarships/login; do
  printf '%-34s ' "$p"
  curl -s -o /dev/null -D - "$CH$p" | grep -iE '^(HTTP|location|x-fah-adapter)' | tr '\n' ' '
  echo
done
```

Expect `x-fah-adapter` present on all three, and a `location` on the first two
that **starts with `/admin/scholarships`**. A `location: /login?next=%2F` means
§3.2 was not done. No `x-fah-adapter` at all means the rewrite is not matching.

### Step 7 — confirm the full path really is forwarded

The docs do not state this for Cloud Run, and everything in §3 depends on it.
Hit a path only the Next app can answer and see what it thinks it received:

```bash
curl -s -o /dev/null -D - "$CH/admin/scholarships/applicants" | grep -iE '^(HTTP|location|x-fah-adapter)'
```

If the prefix were being stripped, a `basePath`-configured app would 404 and an
unconfigured one would serve `/applicants` — either way you will know
immediately which assumption holds.

### Step 8 — check the header interaction from §2

```bash
curl -s -o /dev/null -D - "$CH/admin/scholarships/_next/static/chunks/main.js" | grep -i cache-control
```

If this comes back `no-cache, max-age=0, must-revalidate`, the `**` header rule
is overriding the Next.js adapter's immutable caching, as predicted.

### Step 9 — the public-page checklist

Every path in `pagePaths` ([App.tsx:108](../src/app/App.tsx#L108)) must be
byte-identical to live. They all serve the same `dist/index.html`, so the test
is: **200, no `x-fah-adapter`, and the same body hash as the live site.**

```bash
CH=https://wahome-foundation--staging-<hash>.web.app
LIVE=https://wahomefoundation.com

for p in / /about /thomas-dk-wahome-scholarship /wells-of-hope /prize-giving /mentorship /miles-for-minds; do
  cs=$(curl -s -o /dev/null -w '%{http_code}' "$CH$p")
  ls=$(curl -s -o /dev/null -w '%{http_code}' "$LIVE$p")
  ch=$(curl -s "$CH$p" | sha256sum | cut -c1-12)
  lh=$(curl -s "$LIVE$p" | sha256sum | cut -c1-12)
  fah=$(curl -s -o /dev/null -D - "$CH$p" | grep -ci x-fah-adapter)
  printf '%-32s channel %s/%s  live %s/%s  fah:%s  %s\n' \
    "$p" "$cs" "$ch" "$ls" "$lh" "$fah" \
    "$([ "$cs" = "$ls" ] && [ "$ch" = "$lh" ] && [ "$fah" = 0 ] && echo PASS || echo CHECK)"
done
```

| Path | Page | Expect |
| --- | --- | --- |
| `/` | home | 200, SPA shell, no `x-fah-adapter` |
| `/about` | about | 200, same hash as `/` |
| `/thomas-dk-wahome-scholarship` | scholarship, incl. Scholar Profiles | 200, same hash |
| `/wells-of-hope` | wells | 200, same hash |
| `/prize-giving` | prize giving | 200, same hash |
| `/mentorship` | mentorship | 200, same hash |
| `/miles-for-minds` | event | 200, same hash |

Then, by hand in a browser on the channel URL:

- [ ] Each of the seven pages renders, and the client router shows the right
      page — a matching hash only proves the same shell was served, not that
      `pageFromPathname` still resolves it.
- [ ] The scholarship page's "Scholar Profiles" section and Rita's card render,
      with photos.
- [ ] "Meet our scholars" on the home page still lands on `#scholars`.
- [ ] `/admin` and `/admin/registration` still normalise to
      `/admin/registrations` and show the admin login — **the one case the new
      rules sit closest to.**
- [ ] `/admin/registrations` signs in and loads registrations.
- [ ] A legacy redirect still works: `/the-success-story` → 301 →
      `/thomas-dk-wahome-scholarship`; `/boston` → 301 → `/miles-for-minds`.
- [ ] `/robots.txt` and `/sitemap.xml` return their files, not the SPA shell.
- [ ] A nonexistent path such as `/nope` still falls through to the home page
      (unchanged behaviour, not a regression).
- [ ] The donate modal opens and PayPal renders — it is in the same bundle and
      must be untouched.
- [ ] `curl -s "$CH/assets/nope.js"` still hits the `/assets/**` guard rather
      than the SPA shell.

### Step 10 — clean up, always

```powershell
git checkout -- firebase.json
git diff --stat                      # expect: no output
firebase hosting:channel:delete staging --project production
```

Then remove the channel origin from `ALLOWED_ORIGINS` and from Firebase Auth's
authorized domains, and redeploy the Student Center.

Leaving the patch in the working tree is the realistic accident here: the next
`git commit -a` in this repo would carry a production Hosting rewrite with it,
and a push to `main` deploys hosting, functions and Firestore rules in one
command.

---

## What could go wrong

1. **Silent failure, in both directions.** Unknown paths fall through to the
   public home page rather than a 404. A mis-ordered or mistyped rewrite does
   not error — `/admin/scholarships` just quietly shows the public site. So
   does `/login` if §3.2 is missed. Always test by asserting on
   `x-fah-adapter`, never by eyeballing a page.
2. **403 from Cloud Run.** Wrong ingress or missing `allUsers` invoker both
   present as 403, and App Hosting may reset either on its next rollout —
   meaning a configuration that works today can break on an unrelated
   Student Center deploy.
3. **Every photo and document 404s** until the stored `/api/files?path=…` URLs
   are prefixed at read time. Four of the six render sites do not go through a
   helper.
4. **The hand-off fails for anyone who signed in more than five minutes ago**,
   because `getIdToken(true)` does not reset `auth_time`. Plan for the plain
   "navigate and sign in there" path first.
5. **The old URL changes shape the moment `basePath` ships**, and App Hosting
   has no preview channel. Use a second backend if the tool is in daily use.
6. **The test writes to production data.** A preview channel is hosting-only;
   everything behind it is live. Do not exercise delete paths —
   `clearApplicants` needs only a staff session and wipes every applicant and
   their files.
7. **Caching gets worse before it gets better.** The `**` no-cache header
   almost certainly overrides the Next adapter's immutable asset caching and
   `/api/files`'s day-long private cache. Measure it (step 8) rather than
   guessing, and fix it with a narrow header rule afterwards if it matters.
8. **Two CDNs, one app.** Traffic via `wahomefoundation.com` reaches Cloud Run
   through Hosting's CDN, bypassing App Hosting's own. The two caches are
   independent and the hosted.app URL stays publicly reachable in parallel.
9. **A subdomain may simply be the better answer.** Everything in §3 — basePath,
   the proxy redirect, asset paths, stored file URLs, cookie path — exists only
   because of the path prefix. A subdomain on the existing backend needs none
   of it. The path mount is worth doing only if "one domain, one sidebar" is a
   requirement someone has actually stated.
