-- Favourite exercises follow the user across devices (ids of built-in, custom or library exercises).
alter table public.user_profiles add column if not exists favorite_exercises text[] not null default '{}'
  check (cardinality(favorite_exercises) <= 300);
