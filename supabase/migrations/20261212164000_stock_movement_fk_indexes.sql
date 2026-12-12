-- Cover stock_movements foreign keys used by lifecycle queries and FK maintenance.
create index if not exists stock_movements_org_idx on public.stock_movements(org_id);
create index if not exists stock_movements_product_idx on public.stock_movements(product_id);
create index if not exists stock_movements_colorway_idx on public.stock_movements(colorway_id);
create index if not exists stock_movements_size_idx on public.stock_movements(size_id);
create index if not exists stock_movements_performed_by_idx on public.stock_movements(performed_by);
