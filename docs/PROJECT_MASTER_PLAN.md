# ONLY US — Project Master Plan

Last reviewed: 2026-12-14
Repository: https://github.com/alexveyronai-dot/ONLY-US
Production branch: `main`
Planning branch: `project-control`
Production URL: https://alexveyronai-dot.github.io/ONLY-US/
Supabase project: `cwytgjfdnehsvsofevtx`

## 1. Product definition

ONLY US is a private, two-person shared space designed for Android and iPhone. The initial visual language is restrained black and white, with optional transparency and user-controlled customization. The application is intended to include private messaging, shared moments and media, profiles, calls, and a unified settings/customization center.

Core principles:
- Private by default; space membership is limited to two people.
- Personal appearance preferences remain per-user; shared-space data is shared.
- Do not present unfinished features as working controls.
- Preserve working behavior; make one scoped change at a time.
- Design and agree on behavior before implementation.
- A code change is not considered complete until it is tested on real devices or with an appropriate automated test.
- Never commit secrets, service-role keys, private tokens, or personal conversation content.

## 2. Source of truth and environments

- GitHub is the source of truth for application code and project documentation.
- `main` is the production branch and is deployed through GitHub Pages.
- Work on a separate branch, then review before merging to `main`.
- Supabase project `cwytgjfdnehsvsofevtx` is the currently connected backend. Treat it as production data: inspect before changing; do not run destructive migrations casually.
- PostHog is intended for product analytics and error visibility after its project and SDK are configured.
- Do not let multiple agents edit the same branch or production database simultaneously.
- Public frontend configuration may contain only the Supabase publishable/anon key. Never expose service-role or secret keys.

## 3. Current repository map

Known application files:
- `index.html` — application structure, auth gate, space onboarding, views, settings and controls.
- `style.css` — responsive layout, monochrome design system, customization variables and component styles.
- `app.js` — Supabase client integration and primary application behavior.
- `config.js` — public client configuration; verify contents before editing and never put secrets here.
- `manifest.webmanifest`, `sw.js` — PWA metadata and service worker.
- `cat.svg` — ONLY US cat mark.
- `supabase_schema.sql` — intended database schema and policies.
- `README.md` — project overview, verified implementation status, backend and development/safety guidance.

The main JavaScript is currently concentrated in one large `app.js`; modularization is a future engineering task, not part of the immediate stabilization fix.

## 4. Current implementation status

Status reflects the code/database audit on 2026-12-14. “Implemented” means code exists, not that end-to-end behavior has been proven.

| Area | Current status | Evidence / remaining verification |
|---|---|---|
| Email/password auth | Implemented, partially verified | Earlier signup email rate limits and stale localhost confirmation links were observed. |
| Google OAuth | User-confirmed working | Verify redirect and session persistence during regression testing. |
| Create space | Implemented and database-confirmed | One space exists; creator is its only member. |
| Join by invite code | Implemented, not end-to-end verified | Must test from a second independent account/device. |
| Profiles | Implemented | Cross-user visibility and profile updates need testing. |
| Chat/realtime | Code implemented | Database currently has zero messages; send/receive flow needs testing. |
| Attachments | Code implemented | Private bucket and policies exist; upload/download needs testing. |
| Moments | Implemented partially | Four moment records and four media objects were observed. |
| Reactions | Code and table implemented | No reaction records observed; test required. |
| Voice messages/video circles | Code implemented | MediaRecorder behavior needs real-device testing. |
| Audio/video calls | WebRTC code implemented | Uses STUN only; no TURN configured; two-device calls not verified. |
| Push/background incoming calls | Not implemented | Future phase. |
| Gallery as a separate view | Not implemented | Future phase. |
| Games/quizzes | Not implemented | Future phase. |
| Customization | First version implemented | Local customization exists; full visual editor and shared/personal settings separation remain incomplete. |
| Privacy/notifications/security settings | Informational placeholders | Must not be represented as functional settings yet. |
| PWA/offline shell | Service-worker syntax fixed on `project-control`; not yet in production | Parser and GitHub Pages subpath matching passed. Browser registration, cache lifecycle and offline behavior still need device testing. |

## 5. Backend snapshot from audit

Observed on 2026-12-14:
- Auth users: 2.
- Spaces: 1.
- Space members: 1.
- Space profiles: 1.
- Moments: 4.
- Messages: 0.
- Message reactions: 0.
- Call signals: 0.
- Private Storage bucket: `only-us-media`, 50 MB limit, MIME restrictions configured.
- RLS enabled on all public tables checked during audit.
- Public RPC execute permissions: authenticated allowed; anon denied.
- Invite code exists, but do not place invite codes or personal identifiers in public documentation.
- Only one member is currently in the space. Two auth accounts do not mean two joined members.

RPC security reconciliation completed on 2026-12-14:
- Live public wrappers `public.create_our_space()` and `public.join_our_space(text)` now use `SECURITY INVOKER`.
- Restricted implementation functions remain `SECURITY DEFINER` in the non-public `private` schema, with explicit authentication checks.
- `anon` cannot execute the public wrappers; `authenticated` can.
- Supabase Advisor no longer reports these wrappers. The separate leaked-password-protection warning remains.

## 6. Known defects and documentation drift

### P0 — Service worker browser verification
The malformed shell-path regular expression was corrected on `project-control` and the cache version was advanced to v19. `node --check sw.js` passes, and the asset matcher was checked against the GitHub Pages `/ONLY-US/` subpath. These changes are not merged to `main` or deployed. Browser registration, install/activate lifecycle, cache refresh and offline fallback still require testing on Android and iPhone.

### P1 — Auth password protection
Supabase Advisor reports leaked-password protection as disabled. This remains a separate Auth configuration warning. Review and enable it in a controlled step, considering the effect on password creation and reset.

### P1 — Functional and browser test coverage
The JavaScript syntax checks are in place. An initial Playwright smoke-test layer has now been added on `project-control`: it serves the app under the GitHub Pages `/ONLY-US/` path, mocks the Supabase client to avoid real accounts/network state, checks the signed-out gate and core asset references, and verifies service-worker registration/scope. The first GitHub Actions execution exposed that `ubuntu-latest` had moved to Ubuntu 26.04, which Playwright 1.56.1 does not yet support. The browser-test job is pinned to `ubuntu-24.04`. The corrected run passed: all three Chromium smoke tests passed, including signed-out gate, core asset loading and Service Worker scope under `/ONLY-US/`. These tests do not prove authentication, membership, messaging, media, calls, offline fallback or cross-device behavior.

## 7. Roadmap and task statuses

### Phase 0 — Project control
- [x] Complete read-only baseline audit.
- [x] Record master plan and current status.
- [ ] Maintain a task log and decision log as work proceeds.
- [x] Reconcile the README with the audited implementation and backend state on `project-control`; merge remains pending PR review.

### Phase 1 — Stabilize foundation
- [x] Fix the service-worker syntax error on `project-control`; `node --check` passed and asset-path matching was verified for the GitHub Pages `/ONLY-US/` subpath. Browser registration, cache lifecycle and offline behavior still require live testing.
- [x] Add automated JavaScript syntax validation to CI for `config.js`, the `app.js` ES module, and `sw.js`; validation runs on pull requests and gates production deployment. The syntax-check job has passed on the PR.
- [x] Add Playwright browser smoke tests and gate deployment on them. The successful GitHub Actions run installed Chromium on `ubuntu-24.04` and passed all three tests: signed-out auth gate, core assets under `/ONLY-US/`, and Service Worker registration/scope. Supabase is mocked; no real account or backend mutation occurs.
- [x] Inspect live RPC function definitions, grants and ownership.
- [x] Reconcile the public RPC wrapper security mode: production public wrappers now use `SECURITY INVOKER`, while the restricted implementations remain `SECURITY DEFINER` in `private`.
- [x] Confirmed `anon` cannot execute either public RPC; `authenticated` can. Confirmed the Supabase security advisor no longer reports these two wrappers.
- [x] Review all seven public tables, RLS flags, policies, Storage bucket settings and application grants against `supabase_schema.sql` (read-only audit). The expected tables and policies are present; all seven public tables have RLS enabled, and `only-us-media` is private with the expected 50 MB limit and MIME allowlist.
- [ ] Review remaining function/schema exposure settings and run an authenticated end-to-end RPC check from the app.
- [ ] Verify email auth, Google auth, session restore, sign-out and invite joining.
- [ ] Verify second-member join using a separate account and device.

### Phase 2 — Messaging
- [ ] Test realtime text messaging in both directions.
- [ ] Test image/video/audio upload, signed access and RLS boundaries.
- [ ] Test reactions and message history.
- [ ] Add pagination rather than relying on fixed recent-item limits.
- [ ] Add failure, retry, loading and empty states.

### Phase 3 — Shared space
- [ ] Verify profiles and membership display.
- [ ] Build a dedicated shared gallery.
- [ ] Complete Moments and shared media behavior.
- [ ] Separate personal preferences from shared-space settings.

### Phase 4 — Calls and notifications
- [ ] Test voice/video circles on Android and iPhone.
- [ ] Configure a TURN provider securely; do not hardcode credentials.
- [ ] Test calls across different networks and NAT conditions.
- [ ] Design push notifications and incoming-call behavior.

### Phase 5 — Design, settings and customization
- [ ] Build a unified settings center.
- [ ] Implement real privacy, notification, storage and security settings before exposing controls.
- [ ] Evolve customization into a coherent engine with per-user and shared settings.
- [ ] Add visual editing, preview, undo and reset behavior.

### Phase 6 — Release quality
- [ ] Cross-device testing on Android and iPhone.
- [ ] Accessibility, performance, offline and recovery testing.
- [ ] Monitoring and analytics review.
- [ ] Release checklist and current user documentation.

## 8. Definition of done

A task is complete only when:
1. Scope and acceptance criteria were agreed before implementation.
2. Changes are isolated to the relevant branch and files.
3. Syntax/build checks pass.
4. Relevant functional tests pass.
5. Security and RLS implications are reviewed where applicable.
6. Production behavior is verified when the task affects the live app.
7. The task status and any remaining limitations are recorded here.
8. No unrelated feature work was bundled into the change.

## 9. Immediate next task

The user clarified that the existing interface is fully open to redesign during the process. Existing layouts, controls and visual patterns are prototypes, not constraints. Preserve verified product behavior and backend contracts where useful, but redesign the interface and interaction patterns freely when the new design improves the product. Work in small reviewable iterations: design one screen, implement it on `project-control`, test its behavior, show it to the user, revise from feedback, then move to the next screen. Do not wait for every screen to be fully specified before beginning implementation. Do not alter `main` or production without explicit review.

The first implementation candidate was the Chat screen. A first visual pass is now committed on `project-control`; it updates the chat composition and Soft Monochrome surfaces while preserving existing DOM IDs and JavaScript event contracts. The pass includes the conversation header, call controls, message bubbles, reactions, attachment/recording area, composer and call panel. It is a first iteration, not final approved design.

A first architecture document has been created on `project-control`:
- `docs/UI_ARCHITECTURE.md` — screen inventory, responsibilities, navigation rules, shared states, Soft Monochrome principles and the agreed design-first sequence.
- `docs/SCREEN_DESIGN_SHARED_FRAME.md` — first-pass specification for the shared app frame, header, four-item navigation, settings entry point, responsive behavior and visual hierarchy.

Current design direction:
- Soft Monochrome, based on the user's selected third visual reference.
- Apply the same visual language across the whole application.
- Do not assume a strict black-and-white-only palette: the user initially considered removing color, then explicitly corrected that and accepted the third reference as-is. The exact palette remains to be decided during design-system work.
- Interface changes are allowed screen-by-screen before the entire app is fully specified. Each iteration stays on `project-control`, is shown for review, and can be revised.

Next work:
1. Finalize the shared app frame and navigation as a reusable shell.
2. Design and implement the Chat screen as the first full redesign iteration.
3. Verify existing message, attachment, recording, reaction and call behaviors; identify missing backend/device capabilities separately from UI work.
4. Show the result for review and iterate before moving to Moments.
5. Continue screen-by-screen through Gallery, Us, profile and settings.
6. Evolve the design system and customization controls alongside the screens, then verify responsive behavior on Android and iPhone.
7. Expand Playwright coverage after each implemented screen has an agreed structure and meaningful behavior.

Keep the existing three technical Playwright smoke tests unchanged for now. Keep all work on `project-control`; do not merge or deploy to `main` without explicit review.

### Chat screen iteration 1 — 2026-12-14
- `index.html`: added a versioned chat redesign class and semantic labels while preserving all JavaScript-targeted IDs.
- `style.css`: added a scoped Soft Monochrome presentation layer for the chat header, messages, reactions, recording controls, composer, attachment preview and call panel, including narrow-phone and reduced-motion rules.
- `app.js`: adds a real review step for recorded voice/video: local audio/video preview, explicit send, retake and remove actions. Recording no longer auto-sends on stop. Pending attachments lock recording controls to prevent accidental replacement. Existing message/storage/realtime contracts remain in place.
- Static DOM audit: all 101 unique IDs referenced through `$(...)` in `app.js` are present in `index.html` (no missing IDs).
- Static source checks: `app.js` and `sw.js` parse successfully; all 101 unique app.js DOM IDs exist in index.html.
- Playwright regression coverage added for redesigned chat DOM hooks and the recorded-media preview/send/retake/remove source contract. CI run `49242345203` was queued at the time of this update; its final result remains to be checked.
- Not yet verified: rendered appearance in a real browser/device, actual microphone/camera capture and playback, end-to-end messaging/media, and WebRTC across two devices/networks.
- PWA shell cache bumped to `only-us-shell-v21`.
- Commits: HTML `cceb54027dac9e01c20b2c21ca30dc00b833bd12`; CSS `ca44128b862ca453d323983dc1391a5a71e83f24`; JS `33833e96cecbebfa5517acfdbfb0ed89fd2add49`; service worker `1a328cdf4ae98bba538e17c5f1986aea8a3f77ea`.


### Recording lifecycle hardening — 2026-12-14
- Captures the selected recording mode before requesting permissions so switching modes during a pending permission prompt cannot mismatch the stream and file type.
- Locks both recording controls while microphone/camera permission is pending; prevents duplicate permission requests and mode changes during initialization.
- Adds explicit MediaRecorder error handling, stops active tracks on both success and failure, clears the duration timer, and restores control state after startup/recording errors.
- Uses the specific recorder instance in callbacks, preventing a stale callback from reading a later recorder's state.
- Empty recordings now produce a clear status instead of silently leaving the UI in an ambiguous state.
- Added source-contract regression assertions for the error handler, track cleanup, stable mode capture and startup lock.
- Still not device-verified: browser permission UX, actual microphone/camera capture, iOS Safari MediaRecorder MIME compatibility, background interruption and upload against the live Storage bucket.
