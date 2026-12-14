# ONLY US

Приватное пространство для двоих с адаптивным веб-интерфейсом для Android и iPhone.

- Production: https://alexveyronai-dot.github.io/ONLY-US/
- Repository: https://github.com/alexveyronai-dot/ONLY-US
- Project plan and verified status: [docs/PROJECT_MASTER_PLAN.md](docs/PROJECT_MASTER_PLAN.md)

## Product

ONLY US is designed around a private two-person space. The initial visual system is monochrome (black and white), with user-controlled customization.

The application shell currently contains Chat, Moments and Us views, plus a centralized settings area and a space onboarding screen.

## Current implementation

The repository currently includes:

- Supabase email/password authentication and Google OAuth.
- Create a private space and join an existing space using an invite code.
- Space membership, profile records and Row Level Security policies.
- Realtime chat data model and message UI.
- Private media storage for chat and Moments attachments.
- Message reactions.
- Moments with optional media.
- Browser MediaRecorder support for voice messages and video circles.
- WebRTC call signaling and an in-app call interface.
- PWA manifest and service worker.
- A first version of local visual customization.

Implementation does not mean every feature has passed end-to-end testing. Audio/video calls, cross-device realtime behavior, media recording, and second-member onboarding still require verification on real Android and iPhone devices. WebRTC currently has no configured TURN relay, so calls may fail on some networks. Background push notifications and incoming calls while the app is closed are not implemented.

The dedicated shared gallery, games/quizzes, full visual editor, and functional privacy/notification/security controls are not yet complete. Some settings categories are informational placeholders.

## Backend

Supabase project reference: `cwytgjfdnehsvsofevtx`.

The intended database schema and policies are documented in [supabase_schema.sql](supabase_schema.sql). The live project has migrations for the initial schema, profiles, private media, reactions, Moments attachments, WebRTC signaling, and space RPC permissions.

Space creation and invite joining use public RPC wrappers with `SECURITY INVOKER`. Their restricted implementation functions are in the non-public `private` schema and use `SECURITY DEFINER` with an empty search path and explicit authentication checks. Public RPC execution is granted to `authenticated`, not `anon`.

Public tables use Row Level Security. The media bucket `only-us-media` is private, with a 50 MB file limit and MIME restrictions.

## Development and safety

- `main` is the production branch.
- Use a separate branch for changes and review before merging.
- Do not make simultaneous edits to the same branch or production database from multiple agents.
- The frontend may contain only the Supabase publishable/anon key.
- Never commit service-role keys, secret keys, passwords, access tokens, or private conversation data.
- Treat production database changes as sensitive. Inspect first, use migrations, and verify after changes.
- A successful deployment is not proof that the application works. Run syntax checks and functional tests.
- Browser smoke tests use Playwright (`npm install`, `npx playwright install chromium`, `npm run test:e2e`). The CI workflow installs Chromium and runs these tests before deployment.
- The initial browser suite checks the signed-out gate, core asset loading, and Service Worker registration under the GitHub Pages `/ONLY-US/` path. It mocks Supabase and does not test real authentication or backend behavior.

## Project status

The current implementation audit, known defects, roadmap, and definition of done are maintained in [docs/PROJECT_MASTER_PLAN.md](docs/PROJECT_MASTER_PLAN.md).
