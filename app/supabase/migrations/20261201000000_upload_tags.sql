-- Tags on project files (the Files page). The studio tags a file in the admin
-- or the team portal; each tag in use becomes a tab on the client's Files
-- page. Members only read them: there is no update policy on project_uploads,
-- so a tag can be set only with the server's secret key.
alter table public.project_uploads add column if not exists tags text[] not null default '{}';
