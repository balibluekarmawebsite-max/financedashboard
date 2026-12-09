-- Seed the three Blue Karma properties.
-- Room counts confirmed from the real P&L consolidation ("Room Count / Total Rooms"):
-- BKDS = 18 (Sep-2026 + Jan-2025), BKDU = 20, BKV = 15 (Jan-2025 files).
insert into hotels (code, name, brand, location, rooms, currency) values
  ('BKDS', 'Blue Karma Dijiwa Seminyak', 'Blue Karma', 'Seminyak, Bali', 18, 'IDR'),
  ('BKDU', 'Blue Karma Dijiwa Ubud',     'Blue Karma', 'Ubud, Bali',     20, 'IDR'),
  ('BKV',  'Blue Karma Villas',          'Blue Karma', 'Bali',           15, 'IDR')
on conflict (code) do update
  set name = excluded.name, location = excluded.location, rooms = excluded.rooms;
