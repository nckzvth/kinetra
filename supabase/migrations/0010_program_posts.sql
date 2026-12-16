-- Posts can carry a shared program (a compact ?program= code plus a few display fields).
alter table public.shared_activities drop constraint if exists shared_post_shape;
alter table public.shared_activities add constraint shared_post_shape check (
  kind <> 'post' or (
    char_length(coalesce(summary->>'body', '')) <= 500
    and (summary->'gif' is null or jsonb_typeof(summary->'gif') = 'null' or summary->'gif'->>'url' ~ '^https://media[0-9]*\.giphy\.com/')
    and (summary->'photo' is null or jsonb_typeof(summary->'photo') = 'null' or summary->'photo'->>'path' like user_id::text || '/%')
    and (
      summary->'program' is null or jsonb_typeof(summary->'program') = 'null' or (
        jsonb_typeof(summary->'program') = 'object'
        and summary->'program'->>'code' ~ '^[A-Za-z0-9_-]+$'
        and char_length(summary->'program'->>'code') <= 16000
        and char_length(coalesce(summary->'program'->>'name', '')) between 1 and 60
      )
    )
    and (
      coalesce(summary->>'body', '') <> ''
      or summary->'gif'->>'url' is not null
      or summary->'photo'->>'path' is not null
      or summary->'program'->>'code' is not null
    )
  )
);
