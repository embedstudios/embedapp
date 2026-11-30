-- A file repository for every project (the portal's Files page and the admin's
-- Files tab). `project_uploads` is one row per file somebody added to the
-- project itself, from the client side or the studio side. The bytes sit in
-- the private `todo-files` bucket beside the to-do attachments, at
-- <project_id>/files/<random>-<name>, so the bucket's existing policies (the
-- first folder is the project id) already cover reading and adding them.
-- Files attached to to-do comments are not copied here: the Files page lists
-- them straight from `todo_comments.attachments`, with the to-do they are on.
create table if not exists public.project_uploads (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  path text not null unique,
  name text not null check (length(trim(name)) > 0),
  mime text not null default '',
  size bigint not null default 0 check (size >= 0),
  author_id uuid references auth.users(id) on delete set null,
  author_name text not null default '',
  from_client boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists project_uploads_project on public.project_uploads (project_id, created_at desc);
create index if not exists project_uploads_author on public.project_uploads (author_id);

alter table public.project_uploads enable row level security;
grant select, insert, delete on public.project_uploads to authenticated;
grant all on public.project_uploads to service_role;

drop policy if exists "members read" on public.project_uploads;
create policy "members read" on public.project_uploads for select to authenticated
  using (public.is_member(project_id));
-- A member records a file as themselves, and only a file under their project's
-- own files folder.
drop policy if exists "members add as themselves" on public.project_uploads;
create policy "members add as themselves" on public.project_uploads for insert to authenticated
  with check (public.is_member(project_id) and author_id = (select auth.uid())
    and path like project_id::text || '/files/%' and position('..' in path) = 0);
-- People remove what they added themselves; the studio removes anything through the admin.
drop policy if exists "members remove their own" on public.project_uploads;
create policy "members remove their own" on public.project_uploads for delete to authenticated
  using (public.is_member(project_id) and author_id = (select auth.uid()));

-- author_name and from_client come from the database, as for chat and comments.
drop trigger if exists stamp_project_upload on public.project_uploads;
create trigger stamp_project_upload before insert on public.project_uploads
  for each row execute function public.stamp_message();

-- Removing your own upload also removes its bytes.
drop policy if exists "members remove their own todo files" on storage.objects;
create policy "members remove their own todo files" on storage.objects for delete to authenticated
  using (bucket_id = 'todo-files' and owner_id = (select auth.uid())::text
    and public.is_member(public.todo_file_project(name)));

alter publication supabase_realtime add table public.project_uploads;
