-- Jalankan seluruh file ini di Supabase SQL Editor.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
grant usage on schema public to anon, authenticated;
do $$
begin
  if exists (
    select 1 from pg_extension ext
    join pg_namespace ns on ns.oid = ext.extnamespace
    where ext.extname = 'pgcrypto' and ns.nspname <> 'extensions'
  ) then
    execute 'alter extension pgcrypto set schema extensions';
  end if;
end;
$$;

create table if not exists public.sellers (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) between 2 and 80),
  created_at timestamptz not null default now()
);

create table if not exists public.categories (
  id text primary key,
  name text not null unique
);
insert into public.categories (id, name) values
  ('food', 'Makanan'),
  ('drink', 'Minuman')
on conflict (id) do update set name = excluded.name;

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.sellers(id) on delete cascade,
  category_id text not null references public.categories(id),
  name text not null check (length(trim(name)) between 1 and 100),
  description text not null default '' check (length(description) <= 500),
  price integer not null check (price >= 0),
  available boolean not null default true,
  active boolean not null default true,
  variants jsonb not null default '[]'::jsonb check (jsonb_typeof(variants) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (seller_id, name)
);
create index if not exists products_seller_active_idx on public.products (seller_id, active);
create index if not exists products_category_idx on public.products (category_id);

create table if not exists public.tables (
  id uuid primary key default gen_random_uuid(),
  number integer not null unique check (number between 1 and 9999),
  code text not null unique default gen_random_uuid()::text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.sellers(id) on delete restrict,
  table_id uuid not null references public.tables(id) on delete restrict,
  table_number integer not null,
  buyer_name text not null default '' check (length(buyer_name) <= 80),
  status text not null default 'pending'
    check (status in ('pending', 'confirmed', 'processing', 'ready', 'completed', 'rejected')),
  payment_method text not null check (payment_method in ('cash', 'qris')),
  total integer not null default 0 check (total >= 0),
  public_token_hash text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists orders_seller_created_idx on public.orders (seller_id, created_at desc);
create index if not exists orders_seller_status_idx on public.orders (seller_id, status);
alter table public.orders replica identity full;

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  product_name text not null,
  variant text not null default '',
  quantity integer not null check (quantity between 1 and 99),
  unit_price integer not null check (unit_price >= 0),
  note text not null default '' check (length(note) <= 200),
  created_at timestamptz not null default now()
);
create index if not exists order_items_order_idx on public.order_items (order_id);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders(id) on delete cascade,
  method text not null check (method in ('cash', 'qris')),
  amount integer not null check (amount >= 0),
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed')),
  created_at timestamptz not null default now()
);

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
drop trigger if exists products_touch_updated_at on public.products;
create trigger products_touch_updated_at before update on public.products
for each row execute function public.touch_updated_at();
drop trigger if exists orders_touch_updated_at on public.orders;
create trigger orders_touch_updated_at before update on public.orders
for each row execute function public.touch_updated_at();

create or replace function public.handle_new_seller()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_seller_name text;
begin
  v_seller_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'seller_name'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'Penjual'
  );
  insert into public.sellers (id, name) values (new.id, left(v_seller_name, 80))
  on conflict (id) do nothing;

  insert into public.products (seller_id, category_id, name, description, price, variants)
  values
    (new.id, 'food', 'Nasi Rice Bowl', 'Menu contoh, harga dapat diubah.', 13000,
      '[{"label":"Ayam Barbeque","price":13000},{"label":"Ayam Hot Spicy","price":13000},{"label":"Ayam Saus Keju","price":13000}]'),
    (new.id, 'food', 'Nasi Ayam Chicken Stick', 'Menu contoh.', 13000, '[]'),
    (new.id, 'food', 'Nasi Goreng Ayam', 'Menu contoh.', 13000,
      '[{"label":"Ayam Crispy","price":13000},{"label":"Ayam Saus Keju","price":13000},{"label":"Ayam Bakar","price":13000},{"label":"Ayam Geprek","price":13000},{"label":"Ayam Penyet","price":13000},{"label":"Ayam Lalapan","price":13000}]'),
    (new.id, 'food', 'Nasi Goreng', 'Menu contoh.', 10000,
      '[{"label":"Ayam Katsu","price":12000},{"label":"Spesial","price":10000},{"label":"Merah","price":10000},{"label":"Sosis Crispy","price":10000},{"label":"Nugget","price":10000}]'),
    (new.id, 'food', 'Gado-gado', 'Menu contoh.', 10000, '[]'),
    (new.id, 'food', 'Mie Goreng', 'Menu contoh.', 10000,
      '[{"label":"Mie Titi","price":10000},{"label":"Mie Kering","price":10000},{"label":"Mie Goreng Spesial","price":10000},{"label":"Mie Goreng Aceh Komplit","price":10000},{"label":"Mie Goreng Indomie Komplit","price":10000},{"label":"Mie Jebew","price":10000},{"label":"Mie Goreng Jawa","price":10000}]'),
    (new.id, 'food', 'Mie Pangsit Bakso', 'Menu contoh.', 10000,
      '[{"label":"Biasa","price":10000},{"label":"Boom","price":13000},{"label":"Tenes","price":13000},{"label":"Urat","price":13000},{"label":"Keju","price":13000}]'),
    (new.id, 'food', 'Bakso Goreng / Bakar', 'Menu contoh.', 10000,
      '[{"label":"Goreng","price":10000},{"label":"Bakar","price":10000}]'),
    (new.id, 'food', 'Batagor', 'Menu contoh.', 10000, '[]'),
    (new.id, 'food', 'Siomay', 'Menu contoh.', 10000, '[]'),
    (new.id, 'drink', 'Es Teh Jumbo', 'Menu contoh.', 5000, '[]'),
    (new.id, 'drink', 'Es Teh / Es Jeruk', 'Menu contoh.', 3000,
      '[{"label":"Es Teh","price":3000},{"label":"Es Jeruk","price":3000}]'),
    (new.id, 'drink', 'Nutrisari', 'Menu contoh.', 5000, '[]'),
    (new.id, 'drink', 'Milo', 'Menu contoh.', 6000,
      '[{"label":"Panas","price":6000},{"label":"Dingin","price":6000}]'),
    (new.id, 'drink', 'Thai Tea', 'Menu contoh.', 5000, '[]'),
    (new.id, 'drink', 'Green Tea', 'Menu contoh.', 5000, '[]'),
    (new.id, 'drink', 'Kopi Hitam', 'Menu contoh.', 5000, '[]'),
    (new.id, 'drink', 'Kopi Susu', 'Menu contoh.', 6000, '[]'),
    (new.id, 'drink', 'Teh Panas', 'Menu contoh.', 5000, '[]'),
    (new.id, 'drink', 'Air Botol', 'Menu contoh.', 4000, '[]')
  on conflict (seller_id, name) do nothing;
  return new;
end;
$$;
drop trigger if exists on_auth_user_created_seller on auth.users;
create trigger on_auth_user_created_seller
after insert on auth.users
for each row execute function public.handle_new_seller();

alter table public.sellers enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.tables enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.payments enable row level security;

drop policy if exists sellers_public_read on public.sellers;
create policy sellers_public_read on public.sellers
for select to anon, authenticated using (true);
drop policy if exists sellers_update_own on public.sellers;
create policy sellers_update_own on public.sellers
for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists categories_public_read on public.categories;
create policy categories_public_read on public.categories
for select to anon, authenticated using (true);

drop policy if exists products_public_read on public.products;
create policy products_public_read on public.products
for select to anon using (active = true);
drop policy if exists products_seller_manage on public.products;
create policy products_seller_manage on public.products
for all to authenticated
using (seller_id = auth.uid())
with check (seller_id = auth.uid());

drop policy if exists tables_public_read on public.tables;
create policy tables_public_read on public.tables
for select to anon, authenticated using (active = true);
drop policy if exists tables_seller_insert on public.tables;
create policy tables_seller_insert on public.tables
for insert to authenticated with check (true);

drop policy if exists orders_seller_read on public.orders;
create policy orders_seller_read on public.orders
for select to authenticated using (seller_id = auth.uid());

drop policy if exists order_items_seller_read on public.order_items;
create policy order_items_seller_read on public.order_items
for select to authenticated using (
  exists (select 1 from public.orders o where o.id = order_id and o.seller_id = auth.uid())
);

drop policy if exists payments_seller_read on public.payments;
create policy payments_seller_read on public.payments
for select to authenticated using (
  exists (select 1 from public.orders o where o.id = order_id and o.seller_id = auth.uid())
);

grant select on public.sellers, public.categories, public.products, public.tables to anon, authenticated;
grant update on public.sellers to authenticated;
grant select, insert, update, delete on public.products to authenticated;
grant insert on public.tables to authenticated;
grant select on public.orders, public.order_items, public.payments to authenticated;

create or replace function public.place_orders(
  p_table_code text,
  p_items jsonb,
  p_payment_method text,
  p_buyer_name text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_table public.tables%rowtype;
  v_item jsonb;
  v_product public.products%rowtype;
  v_choice jsonb;
  v_seller uuid;
  v_order_id uuid;
  v_token text;
  v_variant text;
  v_note text;
  v_quantity integer;
  v_unit_price integer;
  v_total integer;
  v_result jsonb := '[]'::jsonb;
begin
  if p_items is null or jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Daftar pesanan tidak valid.';
  end if;
  if jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 60 then
    raise exception 'Daftar pesanan tidak valid.';
  end if;
  if p_payment_method is null or p_payment_method not in ('cash', 'qris') then
    raise exception 'Metode pembayaran tidak valid.';
  end if;
  if length(coalesce(p_buyer_name, '')) > 80 then
    raise exception 'Nama pemesan terlalu panjang.';
  end if;

  select * into v_table from public.tables
  where active and code = p_table_code
  limit 1;
  if not found then
    raise exception 'Nomor meja tidak terdaftar.';
  end if;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    if coalesce(v_item ->> 'product_id', '') = '' then
      raise exception 'Menu pesanan tidak valid.';
    end if;
    select * into v_product from public.products
    where id = (v_item ->> 'product_id')::uuid and active and available;
    if not found then
      raise exception 'Salah satu menu sudah tidak tersedia.';
    end if;
    v_quantity := nullif(v_item ->> 'quantity', '')::integer;
    if v_quantity is null or v_quantity < 1 or v_quantity > 99 then
      raise exception 'Jumlah menu tidak valid.';
    end if;
    v_note := coalesce(v_item ->> 'note', '');
    if length(v_note) > 200 then
      raise exception 'Catatan pesanan terlalu panjang.';
    end if;
    v_variant := coalesce(v_item ->> 'variant', '');
    if jsonb_array_length(v_product.variants) > 0 then
      select value into v_choice
      from jsonb_array_elements(v_product.variants)
      where value ->> 'label' = v_variant
      limit 1;
      if not found then
        raise exception 'Pilihan varian menu tidak valid.';
      end if;
      if (v_choice ->> 'price') is null or (v_choice ->> 'price')::integer < 0 then
        raise exception 'Harga varian tidak valid.';
      end if;
      v_unit_price := (v_choice ->> 'price')::integer;
    elsif v_variant <> '' then
      raise exception 'Menu ini tidak memiliki varian.';
    else
      v_unit_price := v_product.price;
    end if;
    if coalesce(v_item ->> 'expected_price', '') = ''
      or (v_item ->> 'expected_price')::integer <> v_unit_price then
      raise exception 'Harga menu berubah. Muat ulang menu sebelum memesan.';
    end if;
  end loop;

  for v_seller in
    select distinct p.seller_id
    from jsonb_array_elements(p_items) item
    join public.products p on p.id = (item.value ->> 'product_id')::uuid
    order by p.seller_id
  loop
    v_token := gen_random_uuid()::text;
    insert into public.orders (
      seller_id, table_id, table_number, buyer_name, payment_method, public_token_hash
    ) values (
      v_seller, v_table.id, v_table.number, left(coalesce(p_buyer_name, ''), 80),
      p_payment_method, encode(extensions.digest(v_token, 'sha256'), 'hex')
    ) returning id into v_order_id;
    v_total := 0;

    for v_item in
      select requested.value from jsonb_array_elements(p_items) as requested(value)
      where exists (
        select 1 from public.products p
        where p.id = (requested.value ->> 'product_id')::uuid and p.seller_id = v_seller
      )
    loop
      select * into v_product from public.products
      where id = (v_item ->> 'product_id')::uuid
        and seller_id = v_seller and active and available
      for share;
      if not found then
        raise exception 'Salah satu menu sudah tidak tersedia.';
      end if;
      v_quantity := (v_item ->> 'quantity')::integer;
      v_variant := coalesce(v_item ->> 'variant', '');
      v_note := coalesce(v_item ->> 'note', '');
      v_unit_price := v_product.price;

      if jsonb_array_length(v_product.variants) > 0 then
        select value into v_choice
        from jsonb_array_elements(v_product.variants)
        where value ->> 'label' = v_variant
        limit 1;
        if not found then
          raise exception 'Pilihan varian menu tidak valid.';
        end if;
        v_unit_price := (v_choice ->> 'price')::integer;
      end if;

      insert into public.order_items (
        order_id, product_id, product_name, variant, quantity, unit_price, note
      ) values (
        v_order_id, v_product.id, v_product.name, v_variant, v_quantity,
        v_unit_price, left(v_note, 200)
      );
      v_total := v_total + (v_unit_price * v_quantity);
    end loop;

    update public.orders set total = v_total where id = v_order_id;
    insert into public.payments (order_id, method, amount)
    values (v_order_id, p_payment_method, v_total);

    v_result := v_result || jsonb_build_array(jsonb_build_object(
      'order_id', v_order_id,
      'token', v_token,
      'seller_name', (select name from public.sellers where id = v_seller),
      'table_number', v_table.number,
      'total', v_total,
      'status', 'pending'
    ));
  end loop;
  return v_result;
end;
$$;

create or replace function public.get_order_status(p_order_id uuid, p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
begin
  select * into v_order from public.orders
  where id = p_order_id
    and public_token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex');
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'id', v_order.id,
    'table_number', v_order.table_number,
    'seller_name', (select name from public.sellers where id = v_order.seller_id),
    'status', v_order.status,
    'payment_method', v_order.payment_method,
    'total', v_order.total,
    'created_at', v_order.created_at,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', i.product_name, 'variant', i.variant,
        'quantity', i.quantity, 'price', i.unit_price, 'note', i.note
      ) order by i.created_at)
      from public.order_items i where i.order_id = v_order.id
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.seller_set_order_status(p_order_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current text;
  v_next text;
begin
  if auth.uid() is null then
    raise exception 'Penjual harus login.';
  end if;
  select status into v_current from public.orders
  where id = p_order_id and seller_id = auth.uid()
  for update;
  if not found then
    raise exception 'Pesanan tidak ditemukan.';
  end if;
  v_next := case v_current
    when 'pending' then case when p_status in ('confirmed', 'rejected') then p_status end
    when 'confirmed' then case when p_status in ('processing', 'rejected') then p_status end
    when 'processing' then case when p_status = 'ready' then p_status end
    when 'ready' then case when p_status = 'completed' then p_status end
    else null
  end;
  if v_next is null then
    raise exception 'Perubahan status pesanan tidak diizinkan.';
  end if;
  update public.orders set status = v_next where id = p_order_id;
  if v_next = 'completed' then
    update public.payments set status = 'paid' where order_id = p_order_id;
  elsif v_next = 'rejected' then
    update public.payments set status = 'failed' where order_id = p_order_id;
  end if;
end;
$$;

revoke all on function public.place_orders(text, jsonb, text, text) from public;
revoke all on function public.get_order_status(uuid, text) from public;
revoke all on function public.seller_set_order_status(uuid, text) from public;
grant execute on function public.place_orders(text, jsonb, text, text) to anon, authenticated;
grant execute on function public.get_order_status(uuid, text) to anon, authenticated;
grant execute on function public.seller_set_order_status(uuid, text) to authenticated;

do $$
begin
  begin
    alter publication supabase_realtime add table public.orders;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.products;
  exception when duplicate_object then null;
  end;
end;
$$;
