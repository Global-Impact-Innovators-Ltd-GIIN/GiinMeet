-- GiinMeet Live Interview Mode, interview documents bucket.
--
-- Run in the Supabase dashboard: SQL Editor, New query, paste, Run.
-- Idempotent: safe to run twice.
--
-- Interview question and rubric files (PDF, Word, Excel, PowerPoint)
-- live in this PRIVATE bucket under <interviewId>/questions/... and
-- <interviewId>/rubric/...
--
-- Access rule, enforced in app/api/interviews/documents/route.ts:
--   upload and delete: signed-in host (lead) only.
--   list and open: host or interviewer, by signed-in participant row
--     or verified interviewer invite token, through a signed URL
--     that lives 10 minutes.
--   candidate: always refused, signed in or by invite token. The
--     candidate never receives a file name, path or URL.
--
-- No storage policy is created for anon or authenticated roles, so
-- the public keys cannot read this bucket directly. Only the
-- service-role API route can. The route also creates this bucket on
-- first upload if this SQL has not run yet, so running it is the
-- tidy path, not a blocker.

insert into storage.buckets (id, name, public, file_size_limit)
values ('interview-documents', 'interview-documents', false, 26214400)
on conflict (id) do update set public = false, file_size_limit = 26214400;

drop policy if exists "interview-documents public read" on storage.objects;
drop policy if exists "interview-documents authenticated read" on storage.objects;
drop policy if exists "interview-documents service write" on storage.objects;
