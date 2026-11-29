# Unified Support workspace

Support now contains four sections: Inbox, AI conversations, Knowledge base and
AI settings. There is one sidebar destination. Existing AI conversations, staff
takeover/reply controls, linked escalation tickets, article management, model/key
configuration, usage/budget controls, ticket assignment, bulk actions, attachments
and read state remain on their existing authenticated APIs.

The old `/admin/ai-support` page redirects to `/admin/support?view=ai`, preserving
conversation IDs and filters; legacy knowledge/settings query destinations are
mapped to the matching section. Linked AI chats inside tickets point directly
into the new Support workspace. The existing AI reply badge is attached to the
Support sidebar destination.

The inbox is a contained responsive panel rather than a full-viewport surface
with negative margins. Empty queues do not show a second empty ticket pane.
When all 20 existing tickets are resolved, Open offers “View resolved tickets”
instead of a “Show open” button that repeats the same empty result. Search/filter
empty states offer an appropriate reset or all-history action.

Inbox and AI overview failures now show retry/error UI. AI search discards stale
responses; conversation selection clears the previous transcript and ignores late
responses. Opening a different chat with an unsent reply requires confirmation.
Workspace section navigation uses normal links so the inbox's existing unload
guard and the AI panel's new unsaved-reply/config/article guard can protect drafts.
No staff reply, AI generation, key/config save or deletion was executed during
implementation. This is UI consolidation, not a data merge or migration.

Validation: 349 unit tests pass, including eight new navigation/empty-state tests;
TypeScript and new route/helper lint checks pass. The moved inbox/AI panels retain
their existing one/three hook lint errors, with no added errors; shared detail and
shell baselines are also unchanged. Existing admin API auth checks pass 81 routes.
Authenticated browser acceptance remains a rollout check; no production deployment
or support data change was performed. No new dependencies, env variables, database
migrations or schedulers are needed.

The production build compiled, completed its TypeScript pass and generated pages
using dummy database credentials. Final exit was blocked by the installed
Next.js security-upgrade advisory (`SecurityFatalError`). Address the framework
advisory before deployment; no unrelated dependency upgrade was made here.
