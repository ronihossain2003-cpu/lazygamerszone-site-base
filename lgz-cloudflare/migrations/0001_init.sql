create table if not exists categories(id integer primary key, name text unique not null, slug text unique not null);
create table if not exists products(
  id integer primary key, name text not null, category_id integer not null references categories(id),
  price integer not null check(price >= 0), old_price integer check(old_price is null or old_price >= 0),
  stock integer not null default 0 check(stock >= 0), warranty text, description text, image_url text,
  active integer not null default 1, created_at text not null default (datetime('now')));
create table if not exists users(
  id integer primary key, name text not null, email text unique not null, whatsapp text unique not null,
  password_hash text not null, email_verified integer not null default 0, whatsapp_verified integer not null default 0,
  created_at text not null default (datetime('now')));
create table if not exists admins(id integer primary key, email text unique not null, password_hash text not null, role text not null default 'owner',
  totp_secret text, totp_enabled integer not null default 0, totp_last integer not null default 0);
create table if not exists codes(
  id integer primary key, user_id integer not null references users(id), channel text not null, purpose text not null,
  code_hash text not null, expires_at integer not null, attempts integer not null default 0, used integer not null default 0,
  created_at integer not null);
create table if not exists orders(
  id integer primary key, number text unique not null, user_id integer references users(id),
  name text not null, phone text not null, address text not null, area text not null,
  subtotal integer not null, delivery_charge integer not null, total integer not null,
  payment_method text not null, payment_status text not null, payment_ref text,
  status text not null default 'pending', courier_tracking text, created_at text not null default (datetime('now')));
create table if not exists order_items(
  id integer primary key, order_id integer not null references orders(id), product_id integer not null references products(id),
  name text not null, unit_price integer not null, qty integer not null);
create table if not exists settings(key text primary key, value text not null);
create table if not exists activity_log(id integer primary key, admin_id integer, action text not null, detail text, created_at text not null default (datetime('now')));
create table if not exists rate_limits(key text primary key, reset_at integer not null, n integer not null);
create table if not exists images(id text primary key, mime text not null, data text not null, created_at text not null default (datetime('now')));
