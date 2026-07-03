# Subprocessors

A subprocessor is a third party that processes customer data on your behalf.

## Self-hosted OpenValue

**None.** When you run OpenValue on your own infrastructure with the default configuration, no
customer data leaves your environment. The offline demo makes no outbound network calls at all.

## If you enable optional integrations

The following become relevant only when *you* turn them on, and the relationship is between *you*
and that provider — OpenValue is the software, not a party to it. Maintain this table for your own
customers as you enable services:

| Service | Purpose | Data shared | Status in MVP |
|---|---|---|---|
| Anthropic (Claude API) | AI value engineer, when `ANTHROPIC_API_KEY` is set | The prompt context you send for a generation | Optional; **off by default** (mock provider) |
| CRM (Salesforce / HubSpot) | Account + opportunity sync | Whatever the connector reads/writes | Mock connectors only in MVP |
| Warehouse (Snowflake / BigQuery) | Metric ingest for realization | The metric rows you map | Mock connectors only in MVP |
| _(your addition)_ | | | |

Keep this list current as part of your operational hygiene.
