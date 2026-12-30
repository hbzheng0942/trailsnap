-- Retain users' existing data and policies. No tier-based eviction on insert.
alter table public.saved_activities disable trigger before_activity_insert;
