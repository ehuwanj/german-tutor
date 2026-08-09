FROM node:24.18.0-bookworm-slim AS build
WORKDIR /workspace
COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/package.json
RUN npm ci --workspace=@ai-tutor/api --include-workspace-root
COPY apps/api apps/api
RUN npm run build --workspace=@ai-tutor/api

FROM node:24.18.0-bookworm-slim AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
RUN npm ci --omit=dev --workspace=@ai-tutor/api --include-workspace-root && npm cache clean --force
COPY --from=build /workspace/apps/api/dist apps/api/dist
USER node
EXPOSE 8080
CMD ["node", "apps/api/dist/main.js"]
