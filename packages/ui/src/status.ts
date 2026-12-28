export type BadgeVariant = 'success' | 'warning' | 'danger' | 'neutral';

const SUCCESS_STATUSES = new Set([
  'active',
  'paid',
  'confirmed',
  'completed',
  'fulfilled',
  'shipped',
  'delivered',
  'succeeded',
  'live',
  'published',
  'approved',
  'restock',
  'validated',
]);

const WARNING_STATUSES = new Set([
  'pending',
  'draft',
  'retrying',
  'processing',
  'unfulfilled',
  'partially_fulfilled',
  'partially_refunded',
  'requested',
  'received',
  'inspected',
  'in_progress',
  'submitted',
  'paused',
  'authorized',
]);

const DANGER_STATUSES = new Set([
  'failed',
  'cancelled',
  'canceled',
  'revoked',
  'disabled',
  'dead_lettered',
  'rejected',
  'damaged',
  'scrap',
  'quarantine',
  'anonymized',
  'voided',
  'expired',
  'archived',
]);

export function statusVariant(status: string | null | undefined): BadgeVariant {
  const normalized = (status ?? '').trim().toLowerCase();
  if (SUCCESS_STATUSES.has(normalized)) return 'success';
  if (WARNING_STATUSES.has(normalized)) return 'warning';
  if (DANGER_STATUSES.has(normalized)) return 'danger';
  return 'neutral';
}

export function formatStatusLabel(status: string | null | undefined): string {
  const raw = (status ?? 'unknown').trim();
  return raw.length > 0 ? raw.replace(/_/g, ' ') : 'unknown';
}
