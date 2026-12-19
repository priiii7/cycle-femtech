import type { ErrorRequestHandler, RequestHandler } from "express";
import type { ZodType } from "zod";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const errors = {
  invalidCredentials: () => new HttpError(401, "invalid_credentials", "Email or passphrase is incorrect"),
  unauthenticated: () => new HttpError(401, "unauthenticated", "Sign in to continue"),
  emailTaken: () => new HttpError(409, "email_taken", "An account with this email already exists"),
  notFound: () => new HttpError(404, "not_found", "Not found"),
};

/** Parses req.body with a Zod schema. Error messages name the fields, never echo their values. */
export function parseBody<T>(schema: ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    const fields = [...new Set(result.error.issues.map((i) => i.path.join(".") || "(body)"))];
    throw new HttpError(400, "invalid_request", `Invalid fields: ${fields.join(", ")}`);
  }
  return result.data;
}

export const notFoundHandler: RequestHandler = (_req, _res, next) => next(errors.notFound());

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message } });
    return;
  }
  // express.json() parse failures
  if (err?.type === "entity.parse.failed") {
    res.status(400).json({ error: { code: "invalid_json", message: "Body is not valid JSON" } });
    return;
  }
  if (err?.type === "entity.too.large") {
    res.status(413).json({ error: { code: "too_large", message: "Body is too large" } });
    return;
  }
  req.log?.error({ err }, "unhandled error");
  res.status(500).json({ error: { code: "internal", message: "Something went wrong" } });
};
