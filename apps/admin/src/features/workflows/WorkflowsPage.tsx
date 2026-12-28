import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { WorkflowRunView } from '@ferqora/sdk';
import { useAuth } from '../auth/AuthContext';
import { useAdminI18n } from '../i18n/AdminI18nContext';
import { extractApiError, type FormattedApiError } from '../../lib/sdk';
import { formatDateTime } from '../../lib/money';
import {
  Badge,
  ErrorBanner,
  LoadingSkeleton,
  PageHeader,
  ResponsiveTable,
  StatusBadge,
} from '../../components/ui';

export const WorkflowsPage: React.FC = () => {
  const { client } = useAuth();
  const { t, locale } = useAdminI18n();
  const [runs, setRuns] = useState<readonly WorkflowRunView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<FormattedApiError | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await client.adminListWorkflowRuns(50);
      setRuns(res.items);
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="stack-lg">
      <PageHeader
        title={t('wf.title')}
        subtitle={t('wf.subtitle')}
        actions={
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>
            <RefreshCw size={14} aria-hidden="true" />
            {locale === 'vi-VN' ? 'Tải lại' : 'Refresh'}
          </button>
        }
      />

      <ErrorBanner error={error} onRetry={() => void load()} />

      <div className="card card-flush">
        {loading ? (
          <div style={{ padding: 16 }}>
            <LoadingSkeleton rows={4} />
          </div>
        ) : (
          <ResponsiveTable
            rows={runs}
            rowKey={(r) => r.id}
            emptyTitle={t('wf.emptyTitle')}
            emptyDescription={t('wf.emptyDesc')}
            columns={[
              {
                key: 'name',
                header: locale === 'vi-VN' ? 'Quy trình' : 'Workflow',
                render: (r) => (
                  <div>
                    <strong className="mono">{r.workflow_name}</strong>
                    <div className="mono" style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                      {r.id}
                    </div>
                  </div>
                ),
              },
              {
                key: 'status',
                header: locale === 'vi-VN' ? 'Trạng thái' : 'Status',
                render: (r) => <StatusBadge status={r.status} />,
              },
              {
                key: 'steps',
                header: locale === 'vi-VN' ? 'Các bước đã chạy' : 'Executed Steps',
                render: (r) => (
                  <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                    {r.steps.map((s) => (
                      <Badge key={s.id} variant={s.status === 'completed' ? 'success' : 'warning'}>
                        {s.step_order}. {s.step_name}
                      </Badge>
                    ))}
                  </div>
                ),
              },
              {
                key: 'started',
                header: locale === 'vi-VN' ? 'Thời gian' : 'Started At',
                align: 'right',
                render: (r) => <span style={{ fontSize: '0.8rem' }}>{formatDateTime(r.started_at)}</span>,
              },
            ]}
          />
        )}
      </div>
    </div>
  );
};
