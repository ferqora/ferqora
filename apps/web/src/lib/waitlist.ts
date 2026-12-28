import { SITE_CONFIG, type WebLocale } from '../config/site';
import type { PlannedTierId } from '../config/pricing';

export interface WaitlistSubmissionPayload {
  readonly email: string;
  readonly company: string;
  readonly region: string;
  readonly tier: PlannedTierId;
  readonly locale: WebLocale;
  readonly website?: string; // honeypot field: must stay empty for real users
}

export interface WaitlistSubmissionResult {
  readonly status: 'created' | 'already_registered';
  readonly referenceId: string;
  readonly recordedAt: string;
}

export class WaitlistApiError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'WaitlistApiError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

/**
 * Submits a real Cloud Early Access waitlist registration to the configured HTTP endpoint
 * (`POST /api/waitlist` served by `apps/web/server.mjs` or an external `VITE_WAITLIST_ENDPOINT`).
 * Never simulates fake success when the backend is unavailable.
 */
export async function submitCloudWaitlist(
  payload: WaitlistSubmissionPayload
): Promise<WaitlistSubmissionResult> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 12_000) : null;
  let response: Response;
  try {
    response = await fetch(SITE_CONFIG.waitlistEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      ...(controller ? { signal: controller.signal } : {}),
    });
  } finally {
    if (timer !== null) clearTimeout(timer);
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await response.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  if (!response.ok) {
    throw new WaitlistApiError(
      response.status,
      typeof body.code === 'string' ? body.code : 'WAITLIST_REQUEST_FAILED',
      typeof body.message === 'string'
        ? body.message
        : `Waitlist service returned HTTP ${response.status}`
    );
  }

  return {
    status: body.status === 'already_registered' ? 'already_registered' : 'created',
    referenceId: typeof body.reference_id === 'string' ? body.reference_id : '',
    recordedAt: typeof body.recorded_at === 'string' ? body.recorded_at : new Date().toISOString(),
  };
}
