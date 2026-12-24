import { handle, runDaily, type Env } from './app.ts';

/**
 * The Worker. Everything it does is in app.ts, which takes the time as an
 * argument so the tests can choose it.
 */
export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handle(request, env, new Date());
  },
  async scheduled(_controller: ScheduledController, env: Env): Promise<void> {
    await runDaily(env, new Date());
  },
} satisfies ExportedHandler<Env>;
