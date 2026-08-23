# Contracts

`@ai-tutor/contracts` is the single runtime source for API requests, responses, structured AI outputs, events, and their TypeScript types. Zod schemas validate both incoming and outgoing data so clients, the API, providers, tests, and generated documentation share one definition.

## Contents

- `src/schemas.ts` defines the provider-neutral schemas and inferred types.
- `src/openapi.ts` registers HTTP paths and responses.
- `scripts/openapi.ts` generates or checks `openapi.json`.
- `test/` verifies schema boundaries and endpoint coverage.

## Change workflow

1. Change the Zod schema, preserving compatibility or explicitly versioning the change.
2. Update the OpenAPI route registry when an endpoint changes.
3. Update API, mobile, provider, and contract tests as required.
4. Run:

```powershell
npm run test --workspace=@ai-tutor/contracts
npm run generate:openapi
npm run validate:openapi
```

Do not hand-edit `openapi.json`; it is generated. Contracts describe transport and structured output, not learning-policy implementation.
