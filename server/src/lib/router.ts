import { Router, type NextFunction, type Request, type RequestHandler, type Response } from 'express';

const wrap =
  (h: RequestHandler): RequestHandler =>
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const out = h(req, res, next) as unknown;
      if (out && typeof (out as Promise<unknown>).catch === 'function') (out as Promise<unknown>).catch(next);
    } catch (e) {
      next(e);
    }
  };

/** Router Express 4 yang meneruskan error dari handler async ke error middleware. */
export function createRouter(): Router {
  const r = Router();
  for (const m of ['get', 'post', 'put', 'patch', 'delete'] as const) {
    const orig = r[m].bind(r) as (path: string, ...h: RequestHandler[]) => Router;
    (r as unknown as Record<string, unknown>)[m] = (path: string, ...handlers: RequestHandler[]) => orig(path, ...handlers.map(wrap));
  }
  return r;
}
