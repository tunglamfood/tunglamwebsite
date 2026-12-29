-- Social posts: Facebook + Instagram posts made from published recipes, products and guides,
-- sent through Post Bridge (src/lib/social). Controlled in /admin/social.

create table public.social_settings (
  id         int primary key default 1 check (id = 1),
  -- Off until the Post Bridge key and accounts are in place and someone switches it on.
  enabled    boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into public.social_settings (id) values (1) on conflict (id) do nothing;
create trigger social_settings_updated before update on public.social_settings for each row execute function public.set_updated_at();
alter table public.social_settings enable row level security;

create table public.social_posts (
  id             uuid primary key default gen_random_uuid(),
  kind           text not null check (kind in ('recipe', 'product', 'guide')),
  ref_slug       text not null,                      -- the recipe / product / guide it was made from
  title          text not null,                      -- English title, for the admin list
  captions       jsonb not null,                     -- { facebook: text, instagram: text }
  image_path     text not null,                      -- JPEG in the media bucket (social/…); Instagram takes JPEG only
  ai_image       boolean not null default true,      -- the photo is AI-generated: sets the platforms' AI label
  status         text not null default 'sending' check (status in ('sending', 'sent', 'posted', 'failed', 'skipped')),
  bridge_post_id text,                               -- Post Bridge post id
  results        jsonb not null default '[]'::jsonb, -- [{ account_id, platform, username, success (null = waiting), url, error }]
  error          text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  posted_at      timestamptz,
  -- Each recipe, product or guide is posted once ('skipped' = never post it). Delete the row to allow it again.
  unique (kind, ref_slug)
);
create index social_posts_status_idx on public.social_posts (status);
create trigger social_posts_updated before update on public.social_posts for each row execute function public.set_updated_at();
-- No policies: only the server (service role) reads or writes these.
alter table public.social_posts enable row level security;
