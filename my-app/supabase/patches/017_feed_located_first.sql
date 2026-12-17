-- 017 — Errands with a map pin come first in the feed.
--
-- nearby_errands sorted on `(p_lat is not null and e.latitude is not null)`
-- ascending. In Postgres false sorts before true, so whenever the app passed
-- a location, errands WITHOUT a pin came first. The feed returns at most 20
-- rows a page, so enough unpinned errands pushed every pinned one off the
-- first page, and the map, which can only draw pinned errands, came up empty.
--
-- The distance key below already puts unpinned rows last (`nulls last`), so
-- the boolean key is simply dropped. This now matches nearby_errands_by_type
-- (patch 004). Nothing else changes: same arguments, same columns.
--
-- Safe to run more than once.

create or replace function public.nearby_errands(
  p_lat double precision default null,
  p_lng double precision default null,
  p_radius_km double precision default 50,
  p_category_ids uuid[] default null,
  p_search text default null,
  p_min_budget numeric default null,
  p_max_budget numeric default null,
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
  cover_image text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    e.id,
    e.client_id,
    e.category_id,
    e.title,
    e.description,
    e.status,
    e.budget_amount,
    e.currency,
    e.address_label,
    e.city,
    e.latitude,
    e.longitude,
    e.is_urgent,
    e.applications_count,
    e.deadline,
    e.published_at,
    public.distance_km(p_lat, p_lng, e.latitude, e.longitude) as distance_km,
    p.full_name as client_name,
    p.avatar_url as client_avatar,
    p.rating_avg as client_rating,
    p.rating_count as client_rating_count,
    c.slug as category_slug,
    c.name as category_name,
    (
      select img.public_url from public.errand_images img
      where img.errand_id = e.id order by img.position limit 1
    ) as cover_image
  from public.errands e
  join public.profiles p on p.id = e.client_id
  left join public.categories c on c.id = e.category_id
  where e.status in ('posted', 'applications')
    and (p_category_ids is null or e.category_id = any (p_category_ids))
    and (p_min_budget is null or coalesce(e.budget_amount, e.budget_max, 0) >= p_min_budget)
    and (p_max_budget is null or coalesce(e.budget_amount, e.budget_min, 0) <= p_max_budget)
    and (
      p_search is null or btrim(p_search) = ''
      or e.title ilike '%' || p_search || '%'
      or e.description ilike '%' || p_search || '%'
      or c.name ilike '%' || p_search || '%'
      or e.city ilike '%' || p_search || '%'
    )
    and (
      p_lat is null or p_lng is null or e.latitude is null or e.longitude is null
      or public.distance_km(p_lat, p_lng, e.latitude, e.longitude) <= p_radius_km
    )
  order by
    public.distance_km(p_lat, p_lng, e.latitude, e.longitude) nulls last,
    e.published_at desc
  limit greatest(1, least(coalesce(p_limit, 20), 50))
  offset greatest(0, coalesce(p_offset, 0));
$$;
