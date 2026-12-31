import { CrmApiError } from './errors';

const DEFAULT_MAX_BODY_BYTES = 64 * 1024; // 64 KB cap for CRM JSON mutations

function extractHost(value: string | null): string | null {
  if (!value) return null;
  try {
    return new URL(value).host.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Defense-in-depth CSRF check for cookie-authenticated mutating routes.
 * When a browser sends an `Origin` (or `Referer`) header, require its host to
 * match the request's host (`X-Forwarded-Host` / `Host`) or `NEXT_PUBLIC_SITE_URL`.
 */
export function assertSameOrigin(request: Request): void {
  const originHeader = request.headers.get('origin');
  if (!originHeader) return;

  const originHost = extractHost(originHeader);
  if (!originHost) {
    throw new CrmApiError('forbidden', 'Invalid request origin', 403);
  }

  const allowedHosts = new Set<string>();
  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim().toLowerCase();
  const host = request.headers.get('host')?.trim().toLowerCase();
  const siteHost = extractHost(process.env.NEXT_PUBLIC_SITE_URL ?? null);

  if (forwardedHost) allowedHosts.add(forwardedHost);
  if (host) allowedHosts.add(host);
  if (siteHost) allowedHosts.add(siteHost);

  if (allowedHosts.size > 0 && !allowedHosts.has(originHost)) {
    throw new CrmApiError('forbidden', 'Cross-origin request rejected', 403);
  }
}

/**
 * Parse JSON request body with a hard byte limit so oversized payloads are
 * rejected with HTTP 413/400 before parsing.
 */
export async function readBoundedJson(
  request: Request,
  maxBytes = DEFAULT_MAX_BODY_BYTES,
): Promise<Record<string, unknown>> {
  const contentLength = request.headers.get('content-length');
  if (contentLength) {
    const declared = Number(contentLength);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new CrmApiError('bad_request', 'Request payload too large', 413);
    }
  }

  let raw: string;
  try {
    raw = await request.text();
  } catch {
    throw new CrmApiError('bad_request', 'Unable to read request body', 400);
  }

  if (Buffer.byteLength(raw, 'utf8') > maxBytes) {
    throw new CrmApiError('bad_request', 'Request payload too large', 413);
  }

  if (!raw.trim()) {
    throw new CrmApiError('bad_request', 'Request body is required', 400);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new CrmApiError('bad_request', 'Invalid JSON body', 400);
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new CrmApiError('bad_request', 'JSON body must be an object', 400);
  }

  return parsed as Record<string, unknown>;
}
