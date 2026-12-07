-- Which splitting rule a deck was first generated with (lib/chunk.ts). The deck page re-splits
-- source_md on every load and matches saved sections by index, so old decks must stay on version 1.
-- Existing rows, and any created by older code, get 1; the new code writes its own version.
-- Run this BEFORE deploying that code: it cannot create a deck without the column.
alter table public.decks add column if not exists splitter_version int not null default 1;
