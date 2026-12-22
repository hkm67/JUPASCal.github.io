# Versioning

JUPAS Cal is a **continuously-deployed website** — every push to `main` builds and
deploys via GitHub Actions. Because there are no downstream package consumers, the
version exists to (a) identify exactly what's deployed and (b) signal meaningful
updates. We split that into **three independent parts** — don't conflate them.

> TL;DR for agents: **a routine push does NOT change any version.** Only bump
> `package.json` `"version"` when you're cutting a *release*. The exact deploy is
> always identified automatically by the build stamp. Every push to `upstream main`
> deploys production and needs the owner's explicit approval.

## The three parts

| Part | Where | When it changes | Who sets it |
|------|-------|-----------------|-------------|
| **App version** (semver) | `package.json` `"version"` | only on a **release** | a human/agent, by hand |
| **Admission cycle** (entry year) | `package.json` `"admissionCycle"` | only when the **data year** changes | a human/agent, by hand |
| **Build stamp** (`git short SHA` + date) | injected at build time (`__BUILD_SHA__` / `__BUILD_DATE__`) | every deploy | **automatic — never touch** |

All three show in the About footer, e.g.:
`v1.2.0 · 2026 entry · build a1b2c3d (2026-06-20)`

## When do I bump the app version?

**Default: you don't.** A normal change → push to `main` once approved. The build stamp makes
that deploy uniquely identifiable, so there's no need to touch `"version"`.

Bump `"version"` **only when cutting a release worth announcing**, following semver:

- **PATCH** `1.0.x` — bug fixes, copy/data corrections.
- **MINOR** `1.x.0` — new features. **The annual data refresh is a MINOR** (bump
  `version` *and* `admissionCycle` together; title the release "vX.Y.0 — 2027 cycle").
- **MAJOR** `x.0.0` — overhauls / breaking UX or data-model changes.

A release worth announcing is any *user-facing* fix or feature batch (e.g. corrected
admission calculations, a new view), tagged + with notes. *Trivial/internal* pushes
(cosmetic tweaks, refactors, docs, CI) stay routine: no bump, the build stamp
identifies the deploy.

Versions only ever go **up** (semver precedence). Never reuse or lower a number.

## How to cut a release (procedure)

1. Edit `package.json` `"version"` (and `"admissionCycle"` if the data year changed).
2. Commit.
3. With the owner's explicit approval, push to `upstream main` → CI builds, stamps the exact commit, and deploys.
4. Tag it and publish notes:
   ```bash
   git tag v1.2.0 && git push upstream v1.2.0
   gh release create v1.2.0 --title "v1.2.0 — <summary>" --notes "<changelog>"
   ```

## Routine pushes (the common case)

Push to `upstream main` once the owner approves. **Do not bump `"version"`.** The deploy is still uniquely
identified by its build stamp, which is exactly what a bug report needs.

## Why not bump every push?

Manual per-push bumping is toil and easy to forget, and a monotonic "beta.NNN"
counter conveys nothing. The build stamp already gives every deploy a precise,
automatic identity, so the human version is freed up to mean something — "this is a
release" — instead of just "another push".
