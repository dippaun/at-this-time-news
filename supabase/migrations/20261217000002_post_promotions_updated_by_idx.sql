-- Advisor (unindexed_foreign_keys): cover post_promotions.updated_by.
create index if not exists post_promotions_updated_by_idx on public.post_promotions (updated_by);
