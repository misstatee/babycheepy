begin;

insert into storage.buckets (id, name, public)
values ('babycheepy-private', 'babycheepy-private', false)
on conflict (id) do nothing;

create table public.hub_media (
  id uuid primary key,
  object_path text unique not null,
  file_type text not null check (file_type in ('image/jpeg','image/png','image/webp')),
  title text not null check (length(btrim(title)) between 1 and 200),
  description text not null default '',
  tags text[] not null default '{}',
  sku text check (length(sku) <= 100),
  category text not null check (category in ('Brand Assets','Product Photos','Factory & Production','Fabric & Materials',
    'Quality Control','Stock & Warehouse','OEM Portfolio','AI Creative')),
  origin text not null check (origin in ('real','ai')),
  rights text not null check (rights in ('internal','publishable')),
  uploaded_at timestamptz not null default now(),
  uploaded_by uuid not null
);
create index hub_media_sku_idx on public.hub_media(sku);

create table public.hub_marketing_queue (
  id uuid primary key default gen_random_uuid(),
  media_id uuid references public.hub_media(id),
  caption text not null check (length(btrim(caption)) between 1 and 5000),
  scheduled_at timestamptz not null unique check ((scheduled_at at time zone 'Asia/Bangkok')::time = time '19:00'),
  owner_id uuid not null,
  status text not null default 'review' check (status in ('review','approved','blocked','handoff','verified')),
  reason text,
  provider_post_id text unique,
  verified_at timestamptz,
  token_hash text unique,
  token_expires_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.hub_marketing_audit (
  id bigint generated always as identity primary key,
  queue_id uuid references public.hub_marketing_queue(id),
  media_id uuid references public.hub_media(id),
  actor uuid not null,
  event text not null,
  detail text,
  created_at timestamptz not null default now()
);

alter table public.hub_media enable row level security;
alter table public.hub_marketing_queue enable row level security;
alter table public.hub_marketing_audit enable row level security;
revoke all on public.hub_media, public.hub_marketing_queue, public.hub_marketing_audit
  from public, anon, authenticated;
grant select, insert, update on public.hub_media, public.hub_marketing_queue to service_role;
grant select, insert on public.hub_marketing_audit to service_role;

create function public.hub_transition_marketing(entry uuid, action text, actor uuid, digest text, problem text)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  post public.hub_marketing_queue;
  image_rights text;
  next_status text;
begin
  select * into strict post from public.hub_marketing_queue where id = entry for update;
  select rights into image_rights from public.hub_media where id = post.media_id for share;
  if action = 'approve' and post.status in ('review','blocked') then
    next_status := 'approved';
  elsif action = 'handoff' and post.status in ('approved','handoff') and digest is not null then
    next_status := 'handoff';
  elsif action = 'block' and post.status in ('review','approved','handoff','blocked') then
    next_status := 'blocked';
  else
    raise exception 'Invalid marketing transition' using errcode = '23514';
  end if;

  if next_status <> 'blocked' and (image_rights is distinct from 'publishable' or post.scheduled_at <= now()) then
    next_status := 'blocked';
    problem := 'ภาพยังไม่ได้รับสิทธิ์เผยแพร่ ไม่มีภาพ หรือเลยเวลาที่ตั้งไว้';
  end if;

  update public.hub_marketing_queue set status = next_status,
    token_hash = case when next_status = 'handoff' then digest end,
    token_expires_at = case when next_status = 'handoff' then scheduled_at + interval '24 hours' end,
    reason = case when next_status = 'blocked' then problem end
  where id = entry returning * into post;
  insert into public.hub_marketing_audit (queue_id, media_id, actor, event, detail)
  values (entry, post.media_id, actor, next_status, post.reason);
  return to_jsonb(post) - 'token_hash';
end;
$$;

create function public.hub_queue_change(entry uuid, image uuid, copy text, slot timestamptz, actor uuid)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  post public.hub_marketing_queue;
begin
  if entry is null then
    insert into public.hub_marketing_queue (media_id, caption, scheduled_at, owner_id)
    values (image, copy, slot, actor) returning * into post;
  else
    update public.hub_marketing_queue set media_id = image, caption = copy, scheduled_at = slot,
      status = 'review', reason = null, token_hash = null, token_expires_at = null
    where id = entry and status in ('review','blocked') returning * into strict post;
  end if;
  insert into public.hub_marketing_audit (queue_id, media_id, actor, event)
  values (post.id, post.media_id, actor, case when entry is null then 'submitted' else 'resubmitted' end);
  return to_jsonb(post) - 'token_hash';
end;
$$;

revoke all on function public.hub_queue_change(uuid,uuid,text,timestamptz,uuid) from public, anon, authenticated;
grant execute on function public.hub_queue_change(uuid,uuid,text,timestamptz,uuid) to service_role;

create function public.hub_verify_marketing(entry uuid, actor uuid, provider_id text)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  post public.hub_marketing_queue;
begin
  update public.hub_marketing_queue set status = 'verified', provider_post_id = provider_id,
    verified_at = now(), token_hash = null, token_expires_at = null, reason = null
  where id = entry and status = 'handoff' and scheduled_at <= now() returning * into strict post;
  insert into public.hub_marketing_audit (queue_id, media_id, actor, event, detail)
  values (entry, post.media_id, actor, 'facebook_verified', provider_id);
  return to_jsonb(post) - 'token_hash';
end;
$$;

revoke all on function public.hub_verify_marketing(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.hub_verify_marketing(uuid,uuid,text) to service_role;

revoke all on function public.hub_transition_marketing(uuid,text,uuid,text,text) from public, anon, authenticated;
grant execute on function public.hub_transition_marketing(uuid,text,uuid,text,text) to service_role;

commit;
