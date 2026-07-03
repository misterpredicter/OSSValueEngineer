# Trust and data handling

This directory documents how a self-hosted OpenValue deployment handles customer data. OpenValue is
open source and **runs entirely within your own infrastructure** — there is no OpenValue-operated
cloud service in this MVP, and the offline demo makes no outbound network calls.

These notes describe the shape of the controls the platform implements today. They are engineering
documentation, not a legal agreement, and are written to be adapted into your own customer-facing
terms.

- [`data-processing.md`](data-processing.md) — the data-processing shape (roles, categories,
 security controls, retention, deletion).
- [`subprocessors.md`](subprocessors.md) — subprocessor list (empty for self-hosted; a placeholder
 to maintain).
- [`no-training.md`](no-training.md) — the no-training statement for AI features.
