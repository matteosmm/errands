-- ============================================================================
-- ERRANDS — patch 008: Smart Market chat
--
-- Run in the Supabase SQL editor after 007_smart_market.sql. Safe to run more
-- than once.
--
-- What it adds
--   • conversations about a product, an order or a store — so a buyer can
--     message a seller before buying, and both sides can talk about an order
--   • get_or_create_market_conversation(), which only opens a chat where there
--     is a real reason to (the seller of that item, the parties to that order,
--     the owner of that store) — not a way to message anyone at all
--   • notifications for new messages, in every chat: one per unread burst, so
--     a conversation pings once until it is read rather than once per line
--   • the inbox titles market chats with the item or store they are about
-- ============================================================================

/* -------------------------------------------------------------------------- */
/* 0. Prerequisites                                                            */
/* -------------------------------------------------------------------------- */

do $$
begin
  if to_regclass('public.products') is null
     or to_regclass('public.orders') is null
     or to_regclass('public.market_stores') is null
  then
    raise exception using
      message = 'Smart Market chat needs the Smart Market tables first.',
      hint = 'Run supabase/patches/007_smart_market.sql in the SQL editor, then run this file again.';
  end if;
end $$;

/* -------------------------------------------------------------------------- */
/* 1. What a conversation is about                                             */
/* -------------------------------------------------------------------------- */

alter table public.conversations
  add column if not exists product_id uuid references public.products(id) on delete set null,
  add column if not exists order_id uuid references public.orders(id) on delete set null,
  add column if not exists store_id uuid references public.market_stores(id) on delete set null;

create index if not exists conversations_product_idx on public.conversations (product_id) where product_id is not null;
create index if not exists conversations_order_idx on public.conversations (order_id) where order_id is not null;
create index if not exists conversations_store_idx on public.conversations (store_id) where store_id is not null;

/* -------------------------------------------------------------------------- */
/* 2. Opening a chat                                                           */
/* -------------------------------------------------------------------------- */

/**
 * Returns the conversation between the caller and another member about a
 * product, an order or a store, creating it on first use.
 *
 * Each context only allows the people it concerns:
 *   order    — the buyer, the seller, and the store's owner or staff
 *   product  — anyone may message the listing's seller (or its store owner)
 *   store    — anyone may message the store's owner
 *
 * An order chat is reused for the whole order; a product or store chat is
 * reused per pair of people, so asking about three items from one shop stays
 * one thread.
 */
create or replace function public.get_or_create_market_conversation(
  p_other_user_id uuid,
  p_product_id uuid default null,
  p_order_id uuid default null,
  p_store_id uuid default null
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  conv_id uuid;
  o public.orders;
  item public.products;
  shop public.market_stores;
  ctx_product uuid := p_product_id;
  ctx_store uuid := p_store_id;
begin
  if me is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_other_user_id is null or p_other_user_id = me then
    raise exception 'Choose someone else to message.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles where id = p_other_user_id) then
    raise exception 'That account no longer exists.' using errcode = 'P0002';
  end if;
  if p_product_id is null and p_order_id is null and p_store_id is null then
    raise exception 'Open a chat from an item, a store or an order.' using errcode = '22023';
  end if;

  if p_order_id is not null then
    select * into o from public.orders where id = p_order_id;
    if not found then
      raise exception 'Order not found' using errcode = 'P0002';
    end if;
    -- Both people must belong to the order: buyer on one side, seller or the
    -- store's team on the other.
    if not (
      (me = o.buyer_id and (p_other_user_id = o.seller_id or public.can_manage_store(o.store_id, p_other_user_id)))
      or (p_other_user_id = o.buyer_id and (me = o.seller_id or public.can_manage_store(o.store_id, me)))
    ) then
      raise exception 'Only the buyer and the seller can chat about this order.' using errcode = '42501';
    end if;
    ctx_product := coalesce(ctx_product, o.product_id);
    ctx_store := coalesce(ctx_store, o.store_id);

    select c.id into conv_id
    from public.conversations c
    join public.conversation_members m1 on m1.conversation_id = c.id and m1.user_id = me
    join public.conversation_members m2 on m2.conversation_id = c.id and m2.user_id = p_other_user_id
    where c.order_id = p_order_id
    limit 1;

  elsif p_product_id is not null then
    select * into item from public.products where id = p_product_id;
    if not found then
      raise exception 'That listing no longer exists.' using errcode = 'P0002';
    end if;
    if p_other_user_id <> item.seller_id and not public.can_manage_store(item.store_id, p_other_user_id) then
      raise exception 'You can only message the seller of this item.' using errcode = '42501';
    end if;
    ctx_store := coalesce(ctx_store, item.store_id);

    -- One thread per pair per store (or per item for personal listings).
    select c.id into conv_id
    from public.conversations c
    join public.conversation_members m1 on m1.conversation_id = c.id and m1.user_id = me
    join public.conversation_members m2 on m2.conversation_id = c.id and m2.user_id = p_other_user_id
    where c.order_id is null
      and c.errand_id is null
      and (
        (ctx_store is not null and c.store_id = ctx_store)
        or (ctx_store is null and c.product_id = p_product_id)
      )
    order by c.last_message_at desc
    limit 1;

  else
    select * into shop from public.market_stores where id = p_store_id;
    if not found then
      raise exception 'Store not found' using errcode = 'P0002';
    end if;
    if p_other_user_id <> shop.owner_id and not public.can_manage_store(shop.id, p_other_user_id) then
      raise exception 'You can only message this store''s team.' using errcode = '42501';
    end if;

    select c.id into conv_id
    from public.conversations c
    join public.conversation_members m1 on m1.conversation_id = c.id and m1.user_id = me
    join public.conversation_members m2 on m2.conversation_id = c.id and m2.user_id = p_other_user_id
    where c.order_id is null and c.errand_id is null and c.store_id = p_store_id
    order by c.last_message_at desc
    limit 1;
  end if;

  if conv_id is not null then
    -- Keep the thread pointing at what was asked about most recently.
    if p_product_id is not null and p_order_id is null then
      update public.conversations set product_id = p_product_id where id = conv_id;
    end if;
    return conv_id;
  end if;

  insert into public.conversations (created_by, product_id, order_id, store_id)
  values (me, ctx_product, p_order_id, ctx_store)
  returning id into conv_id;

  insert into public.conversation_members (conversation_id, user_id)
  values (conv_id, me), (conv_id, p_other_user_id)
  on conflict do nothing;

  return conv_id;
end;
$$;

/* -------------------------------------------------------------------------- */
/* 3. New-message notifications                                                */
/* -------------------------------------------------------------------------- */

/**
 * Tells the other member(s) a message arrived. Only the first unread message
 * of a burst notifies: if they already have something unread from this
 * sender in this conversation, they have been told.
 */
create or replace function public.notify_new_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  member record;
  sender_name text;
  context_title text;
begin
  if new.type = 'system' then
    return new;
  end if;

  select full_name into sender_name from public.profiles where id = new.sender_id;
  select coalesce(e.title, p.title, s.name) into context_title
  from public.conversations c
  left join public.errands e on e.id = c.errand_id
  left join public.products p on p.id = c.product_id
  left join public.market_stores s on s.id = c.store_id
  where c.id = new.conversation_id;

  for member in
    select m.user_id, m.last_read_at
    from public.conversation_members m
    where m.conversation_id = new.conversation_id and m.user_id <> new.sender_id
  loop
    if not exists (
      select 1 from public.messages earlier
      where earlier.conversation_id = new.conversation_id
        and earlier.sender_id = new.sender_id
        and earlier.id <> new.id
        and earlier.created_at > member.last_read_at
    ) then
      perform public.push_notification(
        member.user_id,
        'message_received',
        coalesce(nullif(sender_name, ''), 'New message') || coalesce(' · ' || context_title, ''),
        case when new.type = 'image' then 'Sent a photo' else left(coalesce(new.body, ''), 140) end,
        jsonb_build_object('conversation_id', new.conversation_id)
      );
    end if;
  end loop;

  return new;
end;
$$;

drop trigger if exists messages_notify_recipients on public.messages;
create trigger messages_notify_recipients
  after insert on public.messages
  for each row execute function public.notify_new_message();

/* -------------------------------------------------------------------------- */
/* 4. Inbox titles                                                             */
/* -------------------------------------------------------------------------- */

-- Same columns as patch 006's version; `errand_title` now falls back to the
-- item or store a market chat is about, so the inbox can label it.
create or replace function public.my_inbox()
returns table (
  id uuid,
  errand_id uuid,
  job_id uuid,
  created_by uuid,
  last_message_at timestamptz,
  last_message_preview text,
  created_at timestamptz,
  errand_title text,
  other_user jsonb,
  other_last_read_at timestamptz,
  unread_count bigint
)
language sql
stable
security definer
set search_path = public
as $$
  select
    c.id, c.errand_id, c.job_id, c.created_by, c.last_message_at, c.last_message_preview,
    c.created_at,
    coalesce(e.title, pr.title, st.name),
    case when p.id is null then null else jsonb_build_object(
      'id', p.id, 'full_name', p.full_name, 'avatar_url', p.avatar_url, 'city', p.city,
      'bio', p.bio, 'rating_avg', p.rating_avg, 'rating_count', p.rating_count,
      'jobs_completed', p.jobs_completed, 'errands_posted', p.errands_posted,
      'verification_status', p.verification_status, 'created_at', p.created_at
    ) end,
    o.last_read_at,
    (select count(*) from public.messages m
     where m.conversation_id = c.id
       and m.sender_id <> me.user_id
       and m.created_at > me.last_read_at
       and m.deleted_at is null)
  from public.conversation_members me
  join public.conversations c on c.id = me.conversation_id
  left join public.errands e on e.id = c.errand_id
  left join public.products pr on pr.id = c.product_id
  left join public.market_stores st on st.id = c.store_id
  left join lateral (
    select om.user_id, om.last_read_at
    from public.conversation_members om
    where om.conversation_id = c.id and om.user_id <> me.user_id
    limit 1
  ) o on true
  left join public.profiles p on p.id = o.user_id
  where me.user_id = auth.uid()
  order by c.last_message_at desc;
$$;
