-- Hot parts: an optional brand for each part number ("Dell", "Cisco"), shown on the Hot parts tab.
-- Paste this whole file into Supabase > SQL Editor and click Run (after 0012).
-- Row Level Security on ebay_part_numbers (from 0009) already covers the new column.

alter table public.ebay_part_numbers
  add column if not exists brand text check (char_length(brand) between 1 and 60);
