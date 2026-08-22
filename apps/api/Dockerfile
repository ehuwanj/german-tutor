FROM node:24.18.0-bookworm-slim AS build
WORKDIR /workspace
COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/application/package.json packages/application/package.json
COPY packages/domain/package.json packages/domain/package.json
COPY packages/data-supabase/package.json packages/data-supabase/package.json
COPY packages/providers-openai/package.json packages/providers-openai/package.json
RUN npm ci --workspace=@ai-tutor/api --include-workspace-root
COPY apps/api apps/api
COPY packages/contracts packages/contracts
COPY packages/application packages/application
COPY packages/domain packages/domain
COPY packages/data-supabase packages/data-supabase
COPY packages/providers-openai packages/providers-openai
COPY content content
RUN npm run build --workspace=@ai-tutor/api

FROM node:24.18.0-bookworm-slim AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/application/package.json packages/application/package.json
COPY packages/domain/package.json packages/domain/package.json
COPY packages/data-supabase/package.json packages/data-supabase/package.json
COPY packages/providers-openai/package.json packages/providers-openai/package.json
RUN npm ci --omit=dev --workspace=@ai-tutor/api --include-workspace-root && npm cache clean --force
COPY --from=build /workspace/apps/api/dist apps/api/dist
COPY --from=build /workspace/packages/contracts/dist packages/contracts/dist
COPY --from=build /workspace/packages/application/dist packages/application/dist
COPY --from=build /workspace/packages/domain/dist packages/domain/dist
COPY --from=build /workspace/packages/data-supabase/dist packages/data-supabase/dist
COPY --from=build /workspace/packages/providers-openai/dist packages/providers-openai/dist
COPY --from=build /workspace/content content
COPY deploy/certs/prod-ca-2021.crt certs/prod-ca-2021.crt
USER node
EXPOSE 8080
CMD ["node", "apps/api/dist/main.js"]
