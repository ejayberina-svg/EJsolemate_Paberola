
-- Demo catalog and sample inventory copied from the supplied EJJJJ.html prototype.
-- These are illustrative prototype values, not verified physical stock counts.
insert into public.products(id,org_id,name,category,brand,gender,description,cost_price,retail_price,status)
values
('FTW-P-0001','ORG-002','Solemate Kayano-X Chrome','Running','Solemate','unisex','Metallic Mesh & Gel Pod',2250,3899,'active'),
('FTW-P-0002','ORG-002','Nimbus Tokyo Suede','Sneakers','Nimbus','unisex','Pigskin Suede & Gum Sole',1650,2799,'active'),
('FTW-P-0003','ORG-002','Terra XT-Ridge Kevlar','Boots','Terra','men','Kevlar Mesh & Contagrip',2600,4399,'active'),
('FTW-P-0004','ORG-002','Oakline Dolce Slip-Loafer','Formal','Oakline','unisex','Box Calfskin & Air Sole',2350,3999,'active'),
('FTW-P-0005','ORG-002','Stride Aero-Wave Slide','Sandals','Stride','unisex','Sculpted EVA Foam',550,1099,'active'),
('FTW-P-0006','ORG-002','Nimbus Junior Velocity','Sneakers','Nimbus','kids','Breathable Knit & Suede',850,1499,'inactive'),
('FTW-P-0007','ORG-002','Solemate Vapor-Carbon Pro','Running','Solemate','unisex','AtomKnit & Carbon Plate',2950,4999,'active'),
('FTW-P-0008','ORG-002','Solemate Speed-GT Low','Sneakers','Solemate','men','Motorsport Suede & Carbon',2150,3699,'active'),
('FTW-P-0009','ORG-002','Terra Alpine Cordura Mid','Boots','Terra','unisex','Nubuck & Vibram Lug',2900,4799,'active'),
('FTW-P-0010','ORG-002','Oakline Hybrid Moc-Runner','Formal','Oakline','men','Full-Grain Leather & Gel',2450,4199,'active'),
('FTW-P-0011','ORG-002','Nimbus Suede Clog','Sandals','Nimbus','unisex','Velour Suede & Cork Bed',1150,2199,'active'),
('FTW-P-0012','ORG-002','Stride 1906 Tech-Silver','Running','Stride','women','Open Chrome Mesh',2100,3599,'active'),
('FTW-P-0013','ORG-002','Nimbus Jane Strap Trainer','Sneakers','Nimbus','women','Tumbled Leather & Velcro',1750,2999,'active'),
('FTW-P-0014','ORG-002','Oakline Lug-Sole Chelsea','Boots','Oakline','men','Polished Calf & Commando',2800,4699,'inactive'),
('FTW-P-0015','ORG-002','Oakline Mary-Jane Oxford','Formal','Oakline','women','Patent Leather & Air Pod',2050,3499,'active'),
('FTW-P-0016','ORG-002','Terra Canyon Hydro-Cage','Sandals','Terra','unisex','Quick-Dry Webbing & EVA',950,1799,'active'),
('FTW-P-0017','ORG-002','Stride Pulse-90 Y2K','Running','Stride','kids','Silver Synthetic & Mesh',1100,1999,'active'),
('FTW-P-0018','ORG-002','Solemate EJ1 Carbon High','Sneakers','Solemate','unisex','Full-Grain Leather & TPU',2650,4499,'active')
on conflict(id) do nothing;

insert into public.product_sizes(product_id,size_label,sort_order)
select v.product_id,v.size_label, row_number() over(partition by v.product_id order by v.size_label)
from (values
('FTW-P-0001','US 8'),('FTW-P-0001','US 9'),
('FTW-P-0002','US 7'),('FTW-P-0002','US 10'),
('FTW-P-0004','US 9'),('FTW-P-0005','US 6'),
('FTW-P-0007','US 9'),('FTW-P-0007','US 10'),
('FTW-P-0008','US 9'),('FTW-P-0008','US 11'),
('FTW-P-0009','US 8'),('FTW-P-0010','US 9'),
('FTW-P-0011','US 7'),('FTW-P-0012','US 7'),
('FTW-P-0013','US 6'),('FTW-P-0015','US 7'),
('FTW-P-0016','US 8'),('FTW-P-0017','US 6')
) as v(product_id,size_label)
on conflict(product_id,size_label) do nothing;

insert into public.product_colorways(product_id,color_name)
select v.product_id,v.color_name from (values
('FTW-P-0001','Cobalt/Black'),('FTW-P-0001','Triple White'),
('FTW-P-0002','Cloud White'),('FTW-P-0002','Sandstone'),
('FTW-P-0004','Espresso Brown'),('FTW-P-0005','Graphite Grey'),
('FTW-P-0007','Crimson Volt'),('FTW-P-0007','Cobalt/Black'),
('FTW-P-0008','Stealth Carbon'),('FTW-P-0008','Electric Ice'),
('FTW-P-0009','Dark Earth'),('FTW-P-0010','Obsidian Black'),
('FTW-P-0011','Sandstone'),('FTW-P-0012','Arctic Silver'),
('FTW-P-0013','Cloud White'),('FTW-P-0015','Oxblood'),
('FTW-P-0016','Olive Drab'),('FTW-P-0017','Electric Blue')
) as v(product_id,color_name)
on conflict(product_id,color_name) do nothing;

insert into public.inventory(branch_id,product_id,colorway_id,size_id,quantity,reorder_level)
select v.branch_id,v.product_id,c.id,s.id,v.quantity,v.reorder_level
from (values
('FTW-P-0001','US 8','Cobalt/Black','BRN-004',14,5),
('FTW-P-0001','US 9','Triple White','BRN-004',3,5),
('FTW-P-0002','US 7','Cloud White','BRN-004',22,6),
('FTW-P-0002','US 10','Sandstone','BRN-005',2,6),
('FTW-P-0004','US 9','Espresso Brown','BRN-005',9,4),
('FTW-P-0005','US 6','Graphite Grey','BRN-004',30,8),
('FTW-P-0007','US 9','Crimson Volt','BRN-004',18,6),
('FTW-P-0007','US 10','Cobalt/Black','BRN-005',4,6),
('FTW-P-0008','US 9','Stealth Carbon','BRN-004',11,4),
('FTW-P-0008','US 11','Electric Ice','BRN-005',2,4),
('FTW-P-0009','US 8','Dark Earth','BRN-005',12,5),
('FTW-P-0010','US 9','Obsidian Black','BRN-004',7,4),
('FTW-P-0011','US 7','Sandstone','BRN-004',25,8),
('FTW-P-0012','US 7','Arctic Silver','BRN-004',15,5),
('FTW-P-0013','US 6','Cloud White','BRN-005',19,6),
('FTW-P-0015','US 7','Oxblood','BRN-004',3,4),
('FTW-P-0016','US 8','Olive Drab','BRN-005',16,5),
('FTW-P-0017','US 6','Electric Blue','BRN-004',21,7)
) as v(product_id,size_label,color_name,branch_id,quantity,reorder_level)
join public.product_sizes s on s.product_id=v.product_id and s.size_label=v.size_label
join public.product_colorways c on c.product_id=v.product_id and c.color_name=v.color_name
on conflict(branch_id,product_id,colorway_id,size_id) do nothing;
