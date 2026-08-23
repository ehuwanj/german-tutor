# Applications

This directory contains the runnable products in the monorepo. Applications compose the reusable packages under `packages/`; reusable business logic should not be implemented here when it belongs in a package.

| Application | Purpose |
| --- | --- |
| [`api`](./api/) | Fastify HTTP API, authentication boundary, background-task handlers, and Cloud Run entry point. |
| [`mobile`](./mobile/) | Expo/React Native learner application and voice-session user experience. |

The normal request path is:

```text
mobile -> API contracts -> API -> application use cases -> domain rules
                                      |                    |
                                      +-> data adapter ----+
                                      +-> AI provider adapter
```

Run either application from the repository root with `npm run dev:api` or `npm run dev:mobile`. See each application's README for configuration and workflow details.
