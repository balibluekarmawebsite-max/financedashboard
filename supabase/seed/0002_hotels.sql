-- Seed the three Blue Karma properties.
-- Room counts confirmed from the real P&L consolidation ("Room Count / Total Rooms"):
-- BKS = 18 (Sep-2026 + Jan-2025), BKU = 20, BKV = 15 (Jan-2025 files).
insert into hotels (code, name, brand, location, rooms, currency) values
  ('BKS', 'Blue Karma Seminyak', 'Blue Karma', 'Seminyak, Bali', 18, 'IDR'),
  ('BKU', 'Blue Karma Ubud',     'Blue Karma', 'Ubud, Bali',     20, 'IDR'),
  ('BKV', 'Blue Karma Village',  'Blue Karma', 'Umalas, Bali',   15, 'IDR')
on conflict (code) do update
  set name = excluded.name, location = excluded.location, rooms = excluded.rooms;
