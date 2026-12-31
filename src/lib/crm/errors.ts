import { NextResponse } from 'next/server';
import { ForbiddenError, UnauthorizedError } from '@/lib/auth/account';

export type CrmErrorCode =
  | 'bad_request'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'unprocessable'
  | 'rate_limited'
  | 'internal';

export class CrmApiError extends Error {
  readonly code: CrmErrorCode;
  readonly status: number;

  constructor(code: CrmErrorCode, message: string, status: number) {
    super(message);
    this.name = 'CrmApiError';
    this.code = code;
    this.status = status;
  }
}

interface PgErrorLike {
  code?: string;
  message?: string;
}

/**
 * Translate PostgreSQL / PostgREST error codes into safe, client-facing
 * `CrmApiError` instances without ever exposing SQL statements, table names,
 * or stack traces.
 */
export function mapPostgresError(
  err: unknown,
  fallbackMessage = 'Operation failed',
): CrmApiError {
  const pg = err as PgErrorLike | null;
  const code = pg?.code;
  const msg = typeof pg?.message === 'string' ? pg.message : '';

  if (code === '42501') {
    if (msg.includes('record_lead_conversion')) {
      return new CrmApiError(
        'unprocessable',
        'Leads can only be marked converted via the conversion endpoint',
        422,
      );
    }
    if (msg.includes('contact_id is immutable')) {
      return new CrmApiError(
        'bad_request',
        'Lead contact cannot be changed after creation',
        400,
      );
    }
    if (msg.includes('transfer_lead_branch')) {
      return new CrmApiError(
        'bad_request',
        'Use the branch transfer endpoint to move a lead with tasks, appointments, or conversions',
        400,
      );
    }
    return new CrmApiError('forbidden', 'Insufficient permissions for this action', 403);
  }

  if (code === '23505') {
    if (msg.includes('Idempotency-Key') || msg.includes('Idempotency key')) {
      return new CrmApiError(
        'conflict',
        'Idempotency key has already been used with a different payload',
        409,
      );
    }
    if (msg.includes('registration') || msg.includes('VIN')) {
      return new CrmApiError(
        'conflict',
        'Vehicle registration number or VIN already belongs to another customer',
        409,
      );
    }
    return new CrmApiError('conflict', 'A conflicting record already exists', 409);
  }

  if (code === '23503') {
    return new CrmApiError(
      'bad_request',
      'Referenced customer, vehicle, branch, category, or conversation was not found in scope',
      400,
    );
  }

  if (code === '22023' || code === '23514' || code === '22P02') {
    if (msg.includes('Invalid lead status transition')) {
      return new CrmApiError('unprocessable', 'Invalid lead status transition', 422);
    }
    if (msg.includes('reason is required')) {
      return new CrmApiError(
        'bad_request',
        'A non-empty reason is required for this status or transfer action',
        400,
      );
    }
    if (msg.includes('cannot be converted directly')) {
      return new CrmApiError(
        'unprocessable',
        'Lead is not in an eligible stage for conversion',
        422,
      );
    }
    if (msg.includes('Invalid lead status')) {
      return new CrmApiError('bad_request', 'Invalid lead status', 400);
    }
    return new CrmApiError('bad_request', 'Invalid request values', 400);
  }

  if (code === 'PGRST116') {
    return new CrmApiError('not_found', 'Requested resource was not found', 404);
  }

  console.error('[crm-api] unmapped database error:', { code, message: msg });
  return new CrmApiError('internal', fallbackMessage, 500);
}

export function crmErrorResponse(err: unknown): NextResponse {
  if (err instanceof CrmApiError) {
    return NextResponse.json(
      { error: { code: err.code, message: err.message } },
      { status: err.status },
    );
  }
  if (err instanceof UnauthorizedError) {
    return NextResponse.json(
      { error: { code: 'unauthorized', message: err.message } },
      { status: 401 },
    );
  }
  if (err instanceof ForbiddenError) {
    return NextResponse.json(
      { error: { code: 'forbidden', message: err.message } },
      { status: 403 },
    );
  }
  console.error('[crm-api] unhandled error:', err);
  return NextResponse.json(
    { error: { code: 'internal', message: 'Internal server error' } },
    { status: 500 },
  );
}
