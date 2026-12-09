-- The parser/loader writes with the Secret (service_role) key. service_role
-- bypasses RLS but still needs table-level privileges, which the fresh schema
-- did not grant. Grant full write on the data tables the loader touches.
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
alter default privileges in schema public
  grant select, insert, update, delete on tables to service_role;
