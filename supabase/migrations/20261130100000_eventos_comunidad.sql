-- Meetings can belong to one community. null = "Todas" (every community),
-- which is what every existing meeting keeps, so nothing changes until an
-- admin picks a community. notify-meeting-start only alerts the phones of
-- that community (chosen in the app, or inferred from the phone's time zone).
--
-- Rollback: supabase/rollbacks/20261130100000_eventos_comunidad.down.sql

alter table public.eventos
  add column if not exists comunidad text
  check (comunidad is null or comunidad in ('Europa', 'Estados Unidos', 'República Dominicana'));

comment on column public.eventos.comunidad is 'Community the meeting is for; null = all communities.';
