/**
 * Next.js instrumentation hook — runs once when the server process starts. We use it to register
 * DomainEvent handlers and start the background loops (outbox dispatch, webhook delivery,
 * integration sync). Guarded to the Node.js runtime so it never runs in the edge/browser bundle.
 */

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { bootstrapApp } = await import("./server/bootstrap");
    bootstrapApp();
  }
}
