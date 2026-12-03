import { afterEach, describe, expect, it, vi } from 'vitest';
import Fastify from 'fastify';
import { drainHttp, gracefulShutdown, installShutdownHandlers, type ShutdownDeps } from '../shutdown.js';

const silentLog = { info: vi.fn(), error: vi.fn() };
const budget = { serverMs: 200, poolMs: 200, telemetryMs: 200 };

function deps(over: Partial<ShutdownDeps> = {}, order: string[] = []): ShutdownDeps {
  return {
    closeServer: () => Promise.resolve(void order.push('server')),
    closePool: () => Promise.resolve(void order.push('pool')),
    flushTelemetry: () => Promise.resolve(void order.push('telemetry')),
    log: silentLog,
    ...over,
  };
}

const never = () => new Promise<void>(() => {});

describe('gracefulShutdown', () => {
  it('closes the server, then the pool, then flushes telemetry, and exits 0', async () => {
    const order: string[] = [];
    await expect(gracefulShutdown(deps({}, order), 'SIGTERM', budget)).resolves.toBe(0);
    expect(order).toEqual(['server', 'pool', 'telemetry']);
  });

  it('bounds a step that hangs, still runs the later steps, and exits 1', async () => {
    // Fake timers: the bound is the budget, not however busy the machine is.
    vi.useFakeTimers();
    try {
      const order: string[] = [];
      const done = gracefulShutdown(deps({ closeServer: never }, order), 'SIGTERM', budget);
      await vi.advanceTimersByTimeAsync(budget.serverMs - 1);
      expect(order).toEqual([]);
      await vi.advanceTimersByTimeAsync(1);
      await expect(done).resolves.toBe(1);
      expect(order).toEqual(['pool', 'telemetry']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a step that throws is logged, the rest still run, and it exits 1', async () => {
    const order: string[] = [];
    const failing = deps({ closePool: () => Promise.reject(new Error('boom')) }, order);
    await expect(gracefulShutdown(failing, 'SIGTERM', budget)).resolves.toBe(1);
    expect(order).toEqual(['server', 'telemetry']);
  });

  it('lets an in-flight request finish, and refuses new ones while draining', async () => {
    const app = Fastify();
    let release!: () => void;
    let entered!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const inHandler = new Promise<void>((r) => (entered = r));
    app.get('/slow', async () => {
      entered();
      await held;
      return { ok: true };
    });
    app.get('/fast', () => ({ ok: true }));
    const address = await app.listen({ port: 0, host: '127.0.0.1' });

    const inFlight = fetch(`${address}/slow`);
    await inHandler; // waited for, not slept for: a busy machine is slow to get here

    const shutdown = gracefulShutdown(deps({ closeServer: () => drainHttp(app) }), 'SIGTERM', {
      ...budget,
      serverMs: 2_000,
    });
    // Closing starts asynchronously: ask until it is refused (or answered 503).
    let late: number | string = 200;
    for (let i = 0; i < 100 && late === 200; i++) {
      late = await fetch(`${address}/fast`).then(
        (r) => r.status,
        () => 'refused',
      );
      if (late === 200) await new Promise((r) => setTimeout(r, 20));
    }
    expect([503, 'refused']).toContain(late);

    release();
    const res = await inFlight;
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    await expect(shutdown).resolves.toBe(0);
  });
});

describe('installShutdownHandlers', () => {
  let remove: (() => void) | undefined;
  afterEach(() => remove?.());

  it('runs the sequence once on SIGTERM and ignores a second signal while draining', async () => {
    const closeServer = vi.fn(() => Promise.resolve());
    const exit = vi.fn();
    remove = installShutdownHandlers(deps({ closeServer }), { exit, budget });

    process.emit('SIGTERM', 'SIGTERM');
    process.emit('SIGINT', 'SIGINT');
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0));
    expect(closeServer).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledTimes(1);
  });
});
