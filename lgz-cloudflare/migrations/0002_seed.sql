-- Starter data. Replace with your real catalog from the admin API.
insert or ignore into categories(id,name,slug) values (1,'Gaming','gaming'),(2,'Audio','audio'),(3,'Gadgets','gadgets'),(4,'Mobile accessories','mobile');
insert into products(name,category_id,price,old_price,stock,warranty) values
 ('K8 Wireless Earbuds',2,400,530,50,'[period]'),('X8 Gaming Mouse',1,1950,2950,30,'[period]'),
 ('Starry Sky Projector',3,1650,2290,20,'[period]'),('XG88 Pro Smart Sunglasses',3,935,1170,15,'[period]'),('Hoco GA6 Cooler',4,1150,1650,25,'[period]');
insert or ignore into settings(key,value) values ('delivery_inside_dhaka','0'),('delivery_outside_dhaka','130');
