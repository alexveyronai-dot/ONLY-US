# ONLY-US · Connected Plugin Integration Plan

This plan applies only to `redesign/liquid-glass`. Production, the backup branch, the migration branch, and the live Supabase schema remain unchanged.

## GitHub
- Source of truth for the redesign branch, reviewable commits, diffs, and CI.
- Keep all UI work isolated from `migration/react-vite` while Manus is working there.
- Require TypeScript + Vite build checks before considering a UI milestone complete.

## Kokonut UI
- Use the component registry to discover and inspect components before choosing one.
- Integrated: `file-upload` is already used by `ChatView` as the attachment queue (up to five files, three concurrent uploads, progress, retry/cancel, drag/drop and image previews). It is connected to the real `uploadResumable` TUS transport and message insert flow.
- Existing ONLY-US uploads already include resumable TUS behavior, storage integration, retry/cancel, and progress. Do not replace that transport with a simulated or non-resumable uploader.
- Keep Kokonut as the presentation/queue layer and bridge it to the existing upload service through its `onUpload(file, { onProgress, signal })` contract. Preserve resumability and storage cleanup on cancellation. Never display synthetic progress as if it came from the network.
- Evaluated: `smooth-tab` provides swipeable tab panels, but it would duplicate the app's five-destination navigation and introduce a second competing navigation model. Do not install it in the current architecture. Revisit only if a nested tab flow is introduced.
- Installation must use the documented shadcn registry CLI so packages and aliases are handled correctly. Do not copy registry source manually.

## Supabase
- Use the connected Supabase tools for read-only inspection of project health, schema, migrations, RLS, Storage, and logs.
- The live project is currently `ACTIVE_HEALTHY` on PostgreSQL 17.
- Current security advisor warning: Leaked Password Protection is disabled. This is a dashboard Auth setting and has not been changed.
- Do not apply migrations, alter policies, deploy functions, or change Auth settings as part of a visual redesign without a separate explicit decision.
- Keep publishable keys in the client; never expose service-role or secret keys.

## TinyFish
- Use browser automation for end-to-end checks only when a dedicated preview/test URL is available.
- Do not claim to have tested the new branch in a browser while only the production Pages URL is available.

## Manus
- Do not create a second website/app for ONLY-US.
- Keep Manus work isolated to `migration/react-vite`; redesign changes stay in this branch unless the user explicitly changes that division of work.

## Integration acceptance criteria
- Preserve current auth, space membership, realtime chat, storage/TUS uploads, media recording, calls, moments, gallery, profiles, settings, PWA, and service worker behavior.
- No call buttons on the main screen/header; calling remains inside the chat.
- No developer-contact button on the main screen.
- Verify iOS safe areas, Android gesture/navigation areas, keyboard behavior, reduced motion, and low-GPU fallbacks.
- A component is accepted only after build checks and an interaction test against the real existing service, not demo data.
