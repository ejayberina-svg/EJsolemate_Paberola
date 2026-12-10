-- Prototype-aligned demo colorways: every existing footwear model has four selectable colorways.
-- These are catalog options only; inventory quantities remain zero until a receiving or stock-in workflow records real stock.
with palette(product_id, colors) as (values
('FTW-P-0001', array['Cobalt/Black','Triple White','Graphite/Volt','Silver/Crimson']),
('FTW-P-0002', array['Cloud White','Sandstone','Midnight Navy','Forest Green']),
('FTW-P-0003', array['Dark Earth','Black/Orange','Stone Grey','Olive/Black']),
('FTW-P-0004', array['Espresso Brown','Obsidian Black','Cognac','Burgundy']),
('FTW-P-0005', array['Graphite Grey','Triple Black','Sage Green','Cloud White']),
('FTW-P-0006', array['Cloud White','Royal Blue','Coral Pink','Black/Lime']),
('FTW-P-0007', array['Crimson Volt','Cobalt/Black','Solar Yellow','Triple White']),
('FTW-P-0008', array['Stealth Carbon','Electric Ice','Racing Red','Matte Black']),
('FTW-P-0009', array['Dark Earth','Moss Green','Black/Tan','Slate Grey']),
('FTW-P-0010', array['Obsidian Black','Chestnut Brown','Stone/Tan','Navy Leather']),
('FTW-P-0011', array['Sandstone','Espresso','Bone White','Olive Suede']),
('FTW-P-0012', array['Arctic Silver','Rose Quartz','Midnight Black','Ice Blue']),
('FTW-P-0013', array['Cloud White','Blush Pink','Lavender','Black/White']),
('FTW-P-0015', array['Oxblood','Patent Black','Ivory','Dusty Rose']),
('FTW-P-0016', array['Olive Drab','Ocean Blue','Charcoal','Sand/Black']),
('FTW-P-0017', array['Electric Blue','Silver/Black','Neon Lime','White/Red'])
)
insert into public.product_colorways(product_id,color_name)
select p.product_id,c.color_name
from palette p
cross join lateral unnest(p.colors) as c(color_name)
join public.products prod on prod.id=p.product_id
on conflict(product_id,color_name) do nothing;
