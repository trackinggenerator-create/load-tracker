-- Hot parts: a heart to favorite a part number; favorites also show in their own section on the Hot parts tab.
-- Paste this whole file into Supabase > SQL Editor and click Run (after 0013).
-- Row Level Security on ebay_part_numbers (from 0009) already covers the new column.

alter table public.ebay_part_numbers
  add column if not exists favorite boolean not null default false;
