# No-training statement

**OpenValue does not train any model on your data.**

- The project ships no model training or fine-tuning pipeline. There is nothing in the codebase that
 collects, aggregates, or exports your data to improve a model.
- In the default configuration the AI value engineer runs a fully **offline, deterministic mock
 provider**. It makes no network calls and produces its output as a pure function of the request
 you give it.
- If you opt in to a hosted model by setting `ANTHROPIC_API_KEY`, prompts are sent to that provider
 to fulfill your request. Anthropic's API terms state that data submitted through the API is not
 used to train its models. That relationship is between you and the provider; review their terms
 for the guarantee that applies to your account.
- No telemetry or usage data is sent to the OpenValue project. There is no phone-home.

In short: your value-intelligence data stays in your database and is used only to render your own
application.
