-- The original one-shot SQL assumed a renewals table and could not run on the legacy schema.
-- Use the idempotent, local-only migration runner instead:
--   php database/migrations/20261212_gym_erp_workflows.php
-- The runner creates missing workflow tables, adds only missing columns/indexes,
-- backfills cash/online legacy balances with NULL transaction_date, and records
-- completion in schema_migrations. Back up the local database before running it.

