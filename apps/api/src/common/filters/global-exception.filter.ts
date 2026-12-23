import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import type { Request, Response } from 'express';

/** Serialize BigInt values safely in JSON responses as strings or numbers. */
export function serializeSafeJson<T>(data: T): T {
  return JSON.parse(
    JSON.stringify(data, (_key, val) => (typeof val === 'bigint' ? Number(val) : val)),
  ) as T;
}

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let body: Record<string, unknown> = {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected server error occurred',
    };

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const response = exception.getResponse();
      if (typeof response === 'string') {
        body = { code: HttpStatus[status] ?? 'HTTP_ERROR', message: response };
      } else if (typeof response === 'object' && response !== null) {
        body = { ...(response as Record<string, unknown>) };
      }
    } else if (exception instanceof Error) {
      // Never leak internal stack traces or SQL messages to external callers
      console.error(
        JSON.stringify({
          timestamp: new Date().toISOString(),
          level: 'error',
          path: req.url,
          method: req.method,
          errorName: exception.name,
          errorMessage: exception.message,
        }),
      );
    }

    res.status(status).json({
      ...body,
      statusCode: status,
      timestamp: new Date().toISOString(),
      path: req.url,
    });
  }
}
