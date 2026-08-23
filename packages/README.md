# Reusable packages

Packages contain implementation that is shared by applications and kept behind explicit boundaries.

| Package | Role |
| --- | --- |
| [`domain`](./domain/) | Pure learning types, rules, scoring, state transitions, and versioned configuration. |
| [`contracts`](./contracts/) | Runtime schemas and generated OpenAPI wire contracts. |
| [`application`](./application/) | Learning Orchestrator use cases and ports. |
| [`data-supabase`](./data-supabase/) | PostgreSQL/Supabase persistence adapters. |
| [`providers-openai`](./providers-openai/) | OpenAI realtime and analysis adapters. |
| [`observability`](./observability/) | Privacy-allowlisted telemetry helpers. |

Preferred dependency direction:

```text
contracts   domain
    \        /
     application
      /      \
data-supabase providers-openai
       \      /
          API
```

Domain code remains pure and vendor-neutral. Application code depends on ports, while outer adapters implement those ports. Avoid importing an application or infrastructure package into `domain`.
