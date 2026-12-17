-- 009_voice_search.sql
--
-- Smart voice mode: people describe the work they want in Icibemba or English
-- and the app turns that into errand filters. Two pieces live in the database:
--
--   1. voice_search_events — a usage log the voice-search Edge Function uses to
--      rate-limit each account (every request costs money). It holds metadata
--      only; what people said is never stored.
--   2. voice_match_errands — ranks open errands against the filters the voice
--      request produced: category, keywords (English and Icibemba), area,
--      budget and urgency. nearby_errands is a plain substring search that caps
--      at 50 rows, so this is a separate function rather than a wrapper.
--
-- Safe to run more than once. Run it in the Supabase SQL editor after 001–008.

/* -------------------------------------------------------------------------- */
/* Usage log (Edge Function only)                                              */
/* -------------------------------------------------------------------------- */

create table if not exists public.voice_search_events (
  id bigserial primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  source text not null check (source in ('voice', 'text')),
  language text,
  created_at timestamptz not null default now()
);

create index if not exists voice_search_events_user_time_idx
  on public.voice_search_events (user_id, created_at desc);

alter table public.voice_search_events enable row level security;

-- No policies on purpose: only the service role (the Edge Function) touches it.
revoke all on public.voice_search_events from anon, authenticated;

/* -------------------------------------------------------------------------- */
/* Ranked matching                                                             */
/* -------------------------------------------------------------------------- */

drop function if exists public.voice_match_errands(
  double precision, double precision, double precision, uuid[], text[], text,
  numeric, numeric, boolean, integer, integer
);

create or replace function public.voice_match_errands(
  p_lat double precision default null,
  p_lng double precision default null,
  p_radius_km double precision default 50,
  p_category_ids uuid[] default null,
  p_keywords text[] default null,
  p_area text default null,
  p_min_budget numeric default null,
  p_max_budget numeric default null,
  p_urgent_only boolean default false,
  p_limit integer default 20,
  p_offset integer default 0
) returns table (
  id uuid,
  client_id uuid,
  category_id uuid,
  title text,
  description text,
  status job_status,
  budget_amount numeric,
  currency char(3),
  address_label text,
  city text,
  latitude double precision,
  longitude double precision,
  is_urgent boolean,
  applications_count integer,
  deadline timestamptz,
  published_at timestamptz,
  distance_km double precision,
  client_name text,
  client_avatar text,
  client_rating numeric,
  client_rating_count integer,
  category_slug text,
  category_name text,
  cover_image text,
  match_score integer
)
language sql
stable
security definer
set search_path = public
as $$
  with terms as (
    -- LIKE wildcards are stripped so a keyword can only ever match literally.
    select distinct lower(btrim(regexp_replace(k, '[%_\\]', '', 'g'))) as term
    from unnest(coalesce(p_keywords, '{}'::text[])) as k
  ),
  usable_terms as (
    select term from terms where length(term) >= 3 limit 12
  ),
  area as (
    select nullif(btrim(regexp_replace(coalesce(p_area, ''), '[%_\\]', '', 'g')), '') as name
  ),
  candidates as (
    select
      e.*,
      public.distance_km(p_lat, p_lng, e.latitude, e.longitude) as dist,
      c.slug as c_slug,
      c.name as c_name
    from public.errands e
    left join public.categories c on c.id = e.category_id
    where e.status in ('posted', 'applications')
      and (not coalesce(p_urgent_only, false) or e.is_urgent)
      and (p_min_budget is null or coalesce(e.budget_amount, e.budget_max, 0) >= p_min_budget)
      and (p_max_budget is null or coalesce(e.budget_amount, e.budget_min, 0) <= p_max_budget)
      and (
        p_lat is null or p_lng is null or e.latitude is null or e.longitude is null
        or public.distance_km(p_lat, p_lng, e.latitude, e.longitude) <= p_radius_km
      )
  ),
  scored as (
    select
      x.*,
      (
        case when p_category_ids is not null and x.category_id = any (p_category_ids) then 6 else 0 end
        + coalesce((select count(*)::int * 3 from usable_terms t where x.title ilike '%' || t.term || '%'), 0)
        + coalesce((select count(*)::int from usable_terms t where x.description ilike '%' || t.term || '%'), 0)
        + coalesce((select count(*)::int from usable_terms t where x.c_name ilike '%' || t.term || '%'), 0)
        + case
            when (select name from area) is not null
              and (x.city ilike '%' || (select name from area) || '%'
                   or x.address_label ilike '%' || (select name from area) || '%')
            then 2 else 0
          end
      ) as score
    from candidates x
  )
  select
    s.id,
    s.client_id,
    s.category_id,
    s.title,
    s.description,
    s.status,
    s.budget_amount,
    s.currency,
    s.address_label,
    s.city,
    s.latitude,
    s.longitude,
    s.is_urgent,
    s.applications_count,
    s.deadline,
    s.published_at,
    s.dist as distance_km,
    p.full_name as client_name,
    p.avatar_url as client_avatar,
    p.rating_avg as client_rating,
    p.rating_count as client_rating_count,
    s.c_slug as category_slug,
    s.c_name as category_name,
    (
      select img.public_url from public.errand_images img
      where img.errand_id = s.id order by img.position limit 1
    ) as cover_image,
    s.score as match_score
  from scored s
  join public.profiles p on p.id = s.client_id
  where
    -- With nothing to match on, this is just "open errands near me". With
    -- something to match on, an errand has to match at least part of it.
    (
      coalesce(cardinality(p_category_ids), 0) = 0
      and not exists (select 1 from usable_terms)
      and (select name from area) is null
    )
    or s.score > 0
  order by
    s.score desc,
    s.is_urgent desc,
    s.dist nulls last,
    s.published_at desc
  limit greatest(1, least(coalesce(p_limit, 20), 50))
  offset greatest(0, coalesce(p_offset, 0));
$$;

revoke all on function public.voice_match_errands(
  double precision, double precision, double precision, uuid[], text[], text,
  numeric, numeric, boolean, integer, integer
) from public, anon;

grant execute on function public.voice_match_errands(
  double precision, double precision, double precision, uuid[], text[], text,
  numeric, numeric, boolean, integer, integer
) to authenticated;

/* -------------------------------------------------------------------------- */
/* Admin switch                                                                */
/* -------------------------------------------------------------------------- */

-- Adds "Smart voice search" to the admin console's feature controls when patch
-- 006 is installed. Without 006 there is nothing to switch, and voice search
-- simply stays on.
do $$
begin
  if to_regclass('public.app_features') is not null then
    insert into public.app_features (key, label, description, category, enabled, value)
    values (
      'voice_search',
      'Smart voice search',
      'Members can describe the work they want by voice or text, in Icibemba or English, and see matching errands.',
      'platform',
      true,
      '{}'::jsonb
    )
    on conflict (key) do nothing;
  end if;
end;
$$;
