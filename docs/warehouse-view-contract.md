# Warehouse view contract (OpenValue realized-value ingestion)

OpenValue reads realized metrics from a **single source view** you expose in your warehouse. One
row per `(account, metric, period)`. OpenValue pulls incrementally by a monotonic `cursor` and
writes each accepted row as a `Measurement (source='warehouse')` against the realization input you
mapped the metric to. Your revenue data never leaves your infrastructure beyond this view.

This contract is honored by the mock Snowflake/BigQuery connectors (fixtures under
`fixtures/warehouse/*.csv`) and by the real adapters (EE). A self-hoster can back the same view
with Postgres, DuckDB, or a CSV.

## Row contract

| Column | Type | Required | Meaning |
|---|---|---|---|
| `account` | STRING | yes | Stable account id, aligned to an OpenValue Account (e.g. CRM external id). |
| `metric_id` | STRING | yes | Stable per-metric routing key. Maps to one realization input via `WarehouseMetricMapping`. |
| `value` | **FLOAT64** | yes | The measured value. **Must be FLOAT64** — NUMERIC/DECIMAL and non-numeric text are **rejected** as wrong-type. |
| `measured_at` | TIMESTAMP | yes | When the measurement applies. |
| `cursor` | TIMESTAMP | yes | **Strictly monotonic per `(account, metric_id)`.** OpenValue reads rows with `cursor > last_cursor`. |
| `period` | STRING `YYYY-MM` | yes | Monthly alignment label; becomes the `Measurement.month`. |

### Rejection rules (surfaced per-row in the SyncRun)

- **wrong-type** — `value` does not parse as a finite FLOAT64.
- **unmapped-metric** — no `WarehouseMetricMapping` exists for this `metric_id` on the target scenario.
- **non-monotonic cursor** — a row's `cursor` is not strictly greater than the last accepted cursor
 for the same `(account, metric_id)`.

Accepted rows increment `rowsApplied`; rejected rows increment `rowsRejected` with a reason. The
source cursor advances to the maximum cursor seen in the batch.

## CSV shape (mock + self-hoster)

```csv
account,metricId,value,measuredAt,cursor,period
CONTOSO,minutes_saved_per_ticket,5.0,2026-01-31T00:00:00Z,2026-01-31T00:00:00Z,2026-01
CONTOSO,minutes_saved_per_ticket,6.5,2026-02-28T00:00:00Z,2026-02-28T00:00:00Z,2026-02
```

The mock connectors use the `metricId`/`measuredAt` camelCase header; a warehouse SQL view uses
`snake_case`. Both map to the same contract fields.

## Example dbt model (Snowflake/BigQuery/Postgres)

`models/openvalue_metrics.sql` — a thin view over your metrics mart that emits the contract exactly.

```sql
-- Emits one row per (account, metric, period) for OpenValue realized-value ingestion.
-- cursor MUST be strictly monotonic per (account, metric_id); value MUST be FLOAT64.
{{ config(materialized = 'view') }}

with metrics as (
 select
 a.crm_external_id as account,
 m.metric_key as metric_id,
 cast(m.value as float) as value, -- FLOAT64 (NUMERIC rejected)
 m.measured_at as measured_at,
 m.updated_at as cursor, -- monotonic watermark
 to_char(m.measured_at, 'YYYY-MM') as period
 from {{ ref('fct_customer_metrics') }} m
 join {{ ref('dim_account') }} a on a.account_id = m.account_id
 where m.is_current -- only settled rows
)

select account, metric_id, value, measured_at, cursor, period
from metrics
```

Grant OpenValue read-only access to this view only. Configure a warehouse Integration
(`connectorId = snowflake | bigquery | postgres | duckdb | csv`), map each `metric_id` to a
realization input, and OpenValue pulls on the integration's `cadenceSeconds`.
