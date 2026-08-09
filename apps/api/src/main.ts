import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";

const config = loadConfig();
const app = buildApp({ config });
let shuttingDown = false;

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ signal }, "shutting down");
  await app.close();
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void shutdown(signal).catch((error: unknown) => {
      app.log.error({ error }, "graceful shutdown failed");
      process.exitCode = 1;
    });
  });
}

try {
  await app.listen({ host: config.HOST, port: config.PORT });
} catch (error: unknown) {
  app.log.error({ error }, "API startup failed");
  process.exitCode = 1;
}
