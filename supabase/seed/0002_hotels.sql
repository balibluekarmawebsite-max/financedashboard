-- Seed the three Blue Karma properties.
-- Room counts: BKDS = 18 (confirmed from the real Sep-2026 file: Room Count 18,
-- Available Rooms 540/month). BKDU/BKV left NULL until their sample files confirm.
insert into hotels (code, name, brand, location, rooms, currency) values
  ('BKDS', 'Blue Karma Dijiwa Seminyak', 'Blue Karma', 'Seminyak, Bali', 18,  'IDR'),
  ('BKDU', 'Blue Karma Dijiwa Ubud',     'Blue Karma', 'Ubud, Bali',     null, 'IDR'),
  ('BKV',  'Blue Karma Villas',          'Blue Karma', 'Bali',           null, 'IDR')
on conflict (code) do update
  set name = excluded.name, location = excluded.location, rooms = excluded.rooms;
