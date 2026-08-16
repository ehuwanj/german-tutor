import type { TaskPort } from "./ports.js";

export type TaskHandler = (
  payload: unknown,
  idempotencyKey: string,
) => Promise<void>;

/** Local adapter with Cloud Tasks-style stable names and at-least-once delivery safety. */
export class InProcessTaskPort implements TaskPort {
  private readonly completed = new Set<string>();
  private readonly running = new Map<string, Promise<void>>();
  constructor(
    private readonly handlers: Readonly<Record<string, TaskHandler>>,
  ) {}

  async enqueue(task: {
    name: string;
    payload: unknown;
    idempotencyKey: string;
    runAfter?: string;
  }): Promise<void> {
    const identity = `${task.name}:${task.idempotencyKey}`;
    if (this.completed.has(identity)) return;
    const existing = this.running.get(identity);
    if (existing) return existing;
    const handler = this.handlers[task.name];
    if (!handler)
      throw new Error(`No handler registered for task ${task.name}`);
    const work = handler(task.payload, task.idempotencyKey)
      .then(() => {
        this.completed.add(identity);
      })
      .finally(() => {
        this.running.delete(identity);
      });
    this.running.set(identity, work);
    return work;
  }
}

export async function enqueueSessionAnalysis(
  tasks: TaskPort,
  payload: { scenarioSessionId: string; analysisVersion: string } & Record<
    string,
    unknown
  >,
): Promise<void> {
  await tasks.enqueue({
    name: "session-analysis",
    payload,
    idempotencyKey: `${payload.scenarioSessionId}:${payload.analysisVersion}`,
  });
}
