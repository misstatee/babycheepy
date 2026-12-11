begin;

create table public.hub_products (
  id uuid primary key,
  name text not null check (length(btrim(name)) between 1 and 200),
  seo text not null check (length(seo) <= 200),
  description text not null check (length(description) <= 10000),
  images text[] not null check (cardinality(images) <= 12),
  status text not null check (status in ('draft', 'review', 'approved')),
  revision integer not null check (revision > 0),
  updated_at timestamptz not null default now(),
  updated_by uuid not null,
  approved_at timestamptz,
  approved_by uuid
);

create table public.hub_skus (
  code text primary key check (length(code) between 1 and 100 and code = upper(btrim(code))),
  product_id uuid not null references public.hub_products(id) on delete cascade,
  color text not null check (length(color) <= 100),
  size text not null check (length(size) <= 100),
  price numeric(12,2) not null check (price >= 0),
  cost numeric(12,2) not null check (cost >= 0),
  stock integer not null check (stock >= 0)
);

create index hub_skus_product_idx on public.hub_skus(product_id);

create table public.hub_sales (
  id bigint generated always as identity primary key,
  channel text not null check (channel in ('Website', 'TikTok Shop', 'Shopee', 'Lazada')),
  reference text not null check (length(btrim(reference)) between 1 and 120),
  sku text not null,
  quantity integer not null check (quantity between 1 and 1000000),
  revenue numeric(14,2) not null check (revenue >= 0),
  fees numeric(14,2) not null check (fees >= 0),
  unit_cost numeric(12,2) not null check (unit_cost >= 0),
  created_at timestamptz not null default now(),
  unique (channel, reference, sku)
);

alter table public.hub_products enable row level security;
alter table public.hub_skus enable row level security;
alter table public.hub_sales enable row level security;
revoke all on public.hub_products, public.hub_skus, public.hub_sales from public, anon, authenticated;
grant select, insert, update on public.hub_products to service_role;
grant select, insert, delete on public.hub_skus to service_role;
grant select, insert on public.hub_sales to service_role;

create function public.hub_save_product(item jsonb, action text, actor uuid)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  saved public.hub_products;
  item_id uuid := (item->>'id')::uuid;
  item_revision integer := (item->>'revision')::integer;
  next_status text;
begin
  select * into saved from public.hub_products where id = item_id for update;
  if action is null or action not in ('save', 'review', 'approve', 'reopen') or
    (saved.id is null and (item_revision is distinct from 0 or action not in ('save', 'review'))) or
    (saved.id is not null and saved.revision is distinct from item_revision) or
    (action in ('save', 'review') and saved.id is not null and saved.status <> 'draft') or
    (action = 'approve' and saved.status is distinct from 'review') or
    (action = 'reopen' and (saved.id is null or saved.status not in ('review', 'approved'))) then
    raise exception 'Invalid product state' using errcode = '23514';
  end if;

  next_status := case action when 'review' then 'review' when 'approve' then 'approved' else 'draft' end;

  if action in ('save', 'review') then
    if jsonb_typeof(item->'skus') is distinct from 'array' or
      jsonb_array_length(item->'skus') not between 1 and 200 then
      raise exception 'Invalid SKU count' using errcode = '23514';
    end if;
    if saved.id is null then
      insert into public.hub_products (id, name, seo, description, images, status, revision, updated_by)
      values (item_id, btrim(item->>'name'), item->>'seo', item->>'description',
              array(select jsonb_array_elements_text(item->'images')), next_status, 1, actor)
      returning * into saved;
    else
      update public.hub_products set name = btrim(item->>'name'), seo = item->>'seo',
        description = item->>'description', images = array(select jsonb_array_elements_text(item->'images')),
        status = next_status, revision = revision + 1, updated_at = now(), updated_by = actor
      where id = item_id returning * into saved;
    end if;
    delete from public.hub_skus where product_id = item_id;
    insert into public.hub_skus (product_id, code, color, size, price, cost, stock)
    select item_id, upper(btrim(code)), color, size, price, cost, stock
    from jsonb_to_recordset(item->'skus') as sku(code text, color text, size text, price numeric, cost numeric, stock integer)
    order by upper(btrim(code));
  else
    update public.hub_products set status = next_status, revision = revision + 1,
      updated_at = now(), updated_by = actor,
      approved_at = case when action = 'approve' then now() end,
      approved_by = case when action = 'approve' then actor end
    where id = item_id returning * into saved;
  end if;

  return to_jsonb(saved) || jsonb_build_object('skus', (
    select jsonb_agg(to_jsonb(sku) - 'product_id' order by sku.code)
    from public.hub_skus sku where sku.product_id = item_id
  ));
end;
$$;

create function public.hub_record_sale(line jsonb)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  saved public.hub_sales;
  cost_snapshot numeric;
begin
  select cost into strict cost_snapshot from public.hub_skus where code = line->>'sku';
  insert into public.hub_sales (channel, reference, sku, quantity, revenue, fees, unit_cost)
  values (line->>'channel', btrim(line->>'reference'), line->>'sku', (line->>'quantity')::integer,
    (line->>'revenue')::numeric, (line->>'fees')::numeric, cost_snapshot)
  returning * into saved;
  return to_jsonb(saved) - 'unit_cost' || jsonb_build_object('unitCost', saved.unit_cost);
end;
$$;

revoke all on function public.hub_save_product(jsonb, text, uuid), public.hub_record_sale(jsonb) from public, anon, authenticated;
grant execute on function public.hub_save_product(jsonb, text, uuid), public.hub_record_sale(jsonb) to service_role;

commit;
