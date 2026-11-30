# Embed client app — working notes

The Expo app lives in `app/` (see `app/AGENTS.md` for Expo rules). Its Supabase
schema is `app/supabase/migrations/`.

## The admin portal also writes to this app's data
The studio admin portal at embed.design/admin (repo `embedstudios/embed-design-site`,
branch `main`) manages this app's Supabase project server-side with the secret
(service-role) key. It is the studio's side of the app: briefs, quotes, approvals,
deliverables, files, team, chat replies, client access and invoices.

- Portal code: `api/clientapp.mjs` (the `/api/clientapp/*` routes; every table and
  column it reads or writes) and `clientapp.jsx` (the Client app screens). Its
  `CLAUDE.md` section "Admin portal is shared with the client app" is the other
  half of this note.
- Before changing anything below, read `api/clientapp.mjs` on the portal's
  latest `main`, and change both sides together. A rename here breaks the portal
  silently: PostgREST just returns an error the portal shows as a 424.

### Contract with the portal
- **Tables and columns** the portal reads and writes: `projects`, `phases`,
  `deliverables`, `project_files`, `team_members`, `approvals`, `scope_requests`,
  `quote_lines`, `invoices`, `activity`, `messages`, and for retainers `todos`,
  `todo_comments`, `time_entries`, `projects.engagement` /
  `retainer_hours`. Includes
  `projects.external_ref` (= the portal's `studio_engagements.id`), and
  `invoices.zoho_invoice_id`, `currency`, `amount`, `request_id`, `payment_url`.
- **Keys the portal upserts on:** `projects.external_ref`,
  `invoices.zoho_invoice_id`, the `phases` primary key `(project_id, key)`
  and the `audits` primary key `(project_id, token)`.
- **Audits:** `audits` (written only by the portal's `syncAppAudits()`;
  members read) and `projects.website` (set in the admin). Status values
  `collecting` / `first_look` / `auditing` / `ready` / `delayed`; kind
  `url` / `app` / `screens` / `figma`; `report_url` is the private
  embed.design report link. The web portal's Audits tab reads them; the Expo
  app doesn't yet.
- **Enum and status values:** phase keys `research`, `strategy`, `ideation`,
  `design`, `handover`; project status `proposal` / `active` / `complete`;
  deliverable `done` / `review` / `progress` / `upcoming`; approval
  `pending` / `approved` / `changes`; scope request
  `reviewing` / `quoted` / `accepted` / `declined`; invoice
  `scheduled` / `due` / `paid`.
- **Retainer values:** engagement `project` / `retainer` / `both`; to-do status
  `open` / `progress` / `review` / `done`, priority `normal` / `urgent`; refs
  `TD-n`. Client RPCs `add_todo`, `todo_action(approve|reopen|withdraw)`; the
  pg_net trigger posts `{todo}` or `{comment}` to `/api/clientapp/hooks/todo`.
  The Expo app doesn't show to-dos or the timesheet yet; the web portal does.
- **Files on to-do comments:** `todo_comments.attachments` is a list of
  `{path, name, mime, size}` (8 at most; a comment may be files alone). The
  files sit in the private Storage bucket `todo-files` at
  `<project_id>/<todo_id>/<random>-<name>`, 15 MB each, images, PDF, Office
  files, CSV and text. Members add and read them under RLS (the first folder
  is the project id); the admin signs links and upload links with the secret
  key and only for paths under the comment's own project. The web portal
  shrinks photos in the browser before upload (`shrinkImage`, 2000px WebP).
- **Project files (Files page, web portal):** `/files` is the project's file
  repository. It lists three things together: files added straight to the
  project (`project_uploads`: `path`, `name`, `mime`, `size`, `author_name`,
  `from_client`; bytes in the same `todo-files` bucket at
  `<project_id>/files/<random>-<name>`), every attachment on the project's
  to-do comments (each links back to its to-do), and the links the studio
  shares (`project_files`). Members read all and add as themselves; a person
  can remove only a file they added (row and Storage object). The admin's
  Files tab on a project reads and writes the same table with the secret key
  (`from_client` false). Migration 20261130000000.
- **Files page: grid, previews, tags:** opens as a grid (Grid / List switch,
  remembered in localStorage). A card's picture comes from the file itself
  (`lib/filepreview.ts`): image, PDF first page (pdfjs-dist; the worker is the
  copy in `web/public/pdf.worker.min.mjs`, re-copy it when the package
  changes), Word from its top (docx-preview), the thumbnail inside a
  PowerPoint or Excel file (jszip), first lines of text or CSV. Never a drawn
  stand-in. `project_uploads.tags` (migration 20261201000000) is set only by
  the studio through the admin; each tag in use is a tab here, before
  "From to-dos" and "Links". No automatic "From Embed" or "From your team"
  tabs.
- **To-dos page:** opens on "All"; tabs All, Active, Ready for you and Done
  always show their counts, and a Sort picker orders the list (newest, oldest,
  recently updated, due date, urgent first).
- **Overview (the dashboard), Dec 2026:** greeting as the headline with one
  plain sentence on where things stand and quick actions; tiles that each lead
  somewhere (Waiting on you, To-dos by status, Hours this month, Paid to
  date); two bar charts for retainers (time logged a day for 30 days, to-dos
  finished a week for 8 weeks; pointing at a bar names it in the line above);
  Needs you; Latest updates as a timeline; team; latest files. The to-do
  status colours (`.s-review` amber, `.s-active` blue, `.s-done` green, in
  that order) were checked for colour-blind separation; keep the order and
  the text legend if they change. No `<tag>` mono labels on this page.
- **Opening a file:** "Open" links go through `openUrl()` (lib/data.ts) to
  `https://embed.design/file/<name>?p=<path>&t=<token>`, which the admin
  server passes through from Storage, so people never see the storage
  address. Previews and thumbnails still use the signed link directly.
- **Who the client sees on the studio's side:** "Embed" for anything added
  from the admin, and the person's own name for anything added from the team
  portal (the studio's rule, Dec 2026). The admin now stores the name
  "Embed" on what it adds and the team portal stores the member's name, so
  the portal just shows the stored name through `studioName()`
  (lib/retainer.ts), which also reads older admin rows written under the
  project lead's name as "Embed". Messages keep the name picked in the
  admin's "Reply as", and the timesheet keeps the person.
- **Overview, Latest updates:** not the raw activity log. One line per to-do
  saying where it stands, with its real dates ("Started 27 Nov | Done 28
  Nov", from `created_at` and `done_at`, so a backdated to-do reads right),
  linking to it; plus the activity rows that aren't a to-do step (a note the
  studio posted, an approval, a quote). The to-do steps in `activity`
  (started, reopened, done, signed off, sent back, added) are hidden from the
  client here; the admin still has them.
- **Contract value:** `projects.contract_amount` + `contract_currency`
  (migration 20261202000000), set by the studio from the admin project's
  value. The portal shows it in its own currency and converts (marked ≈) only
  when the person's display currency is different (`amountIn`). `contract_inr`
  is legacy: the amount for an INR contract, null otherwise; the Expo app
  still reads it.
- **Voice comments (web portal):** the browser's speech recognition turns
  speech into text live (`lib/dictation.ts`); after a pause the portal posts
  the words to the admin server's `POST /api/portal/tidy` with the user's
  Supabase access token, and offers the tidied text to accept or ignore.
  Firefox has no speech recognition, so the microphone button is hidden there.
- **Functions** (service role only): `studio_project_access(project)`,
  `studio_grant_access(project, email, full_name, title, role)`,
  `studio_revoke_access(project, email)`.
- **Behaviour the portal relies on:** a new project brief is a `projects` row
  with status `proposal` whose only member is the person who sent it; a thread is
  waiting on the studio when its newest `messages` row has `from_client = true`;
  an accepted quote's `scheduled` placeholder invoice carries `request_id`, and
  the portal deletes it once a real Zoho invoice covers that quote; granting
  access creates a confirmed auth user, and the sign-up trigger turns the
  pending invite into a membership.

### Working on both
- Both projects now change the same portal. Fetch the portal's latest `main`
  before editing it, and fetch this branch before pushing here.
- Schema changes go in a new migration here first, are applied to Supabase, and
  only then does the portal start using them, so the live portal never queries
  a column that isn't there yet.
