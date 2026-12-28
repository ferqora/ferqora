import React, { useCallback, useEffect, useState } from 'react';
import { ClipboardCheck, DollarSign, Plus, RefreshCw } from 'lucide-react';
import type { Order } from '@ferqora/sdk';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../../components/ToastContext';
import { createIdempotencyKey, extractApiError, type FormattedApiError } from '../../lib/sdk';
import { formatDateTime } from '../../lib/money';
import {
  ErrorBanner,
  LoadingSkeleton,
  Modal,
  PageHeader,
  ResponsiveTable,
  StatusBadge,
} from '../../components/ui';

interface ReturnRow {
  readonly id: string;
  readonly order_id: string;
  readonly status: string;
  readonly version?: number;
  readonly reason?: string | null;
  readonly created_at: string;
  readonly lines?: readonly {
    readonly id: string;
    readonly order_line_id: string;
    readonly quantity: number;
    readonly disposition?: string | null;
  }[];
}

export const ReturnsPage: React.FC = () => {
  const { client, ensureStepUp } = useAuth();
  const { pushToast } = useToast();
  const [items, setItems] = useState<readonly ReturnRow[]>([]);
  const [orders, setOrders] = useState<readonly Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<FormattedApiError | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [orderId, setOrderId] = useState('');
  const [selectedOrderDetail, setSelectedOrderDetail] = useState<Order | null>(null);
  const [rmaQtyMap, setRmaQtyMap] = useState<Record<string, number>>({});
  const [reason, setReason] = useState('Size exchange / customer return');

  const [inspectTarget, setInspectTarget] = useState<ReturnRow | null>(null);
  const [inspectLineId, setInspectLineId] = useState('');
  const [condition, setCondition] = useState('unopened');
  const [disposition, setDisposition] = useState('restock');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [rRes, oRes] = await Promise.all([
        client.adminListReturns(),
        client.adminListOrders({ limit: 50 }),
      ]);
      setItems((rRes.items as ReturnRow[] | undefined) ?? []);
      setOrders(oRes.items);
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const onSelectOrderForReturn = async (nextOrderId: string) => {
    setOrderId(nextOrderId);
    setSelectedOrderDetail(null);
    setRmaQtyMap({});
    if (!nextOrderId) return;
    try {
      const detail = await client.adminGetOrder(nextOrderId);
      setSelectedOrderDetail(detail);
      const nextMap: Record<string, number> = {};
      detail.lines.forEach((line, idx) => {
        nextMap[line.id] = idx === 0 ? 1 : 0;
      });
      setRmaQtyMap(nextMap);
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  const onCreateReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderId) return;
    setError(null);
    try {
      const detail = selectedOrderDetail ?? (await client.adminGetOrder(orderId));
      const lines = detail.lines
        .map((l) => ({
          order_line_id: l.id,
          quantity: rmaQtyMap[l.id] ?? 0,
        }))
        .filter((l) => l.quantity > 0);
      if (lines.length === 0) throw new Error('Select at least one line item with quantity > 0.');
      await client.adminCreateReturnRequest(
        {
          order_id: orderId,
          reason: reason.trim(),
          lines,
        },
        createIdempotencyKey('rma')
      );
      setCreateOpen(false);
      setOrderId('');
      setSelectedOrderDetail(null);
      setRmaQtyMap({});
      pushToast('Return request created (awaiting approval & physical inspection).', 'success');
      await load();
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  const transitionReturn = async (r: ReturnRow, nextStatus: string) => {
    setError(null);
    try {
      await client.adminUpdateReturn(r.id, {
        status: nextStatus,
        expected_version: r.version ?? 1,
      });
      pushToast(`Return transitioned to "${nextStatus}".`, 'success');
      await load();
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  const onInspect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectTarget || !inspectLineId) return;
    setError(null);
    try {
      await client.adminInspectReturnLine(inspectTarget.id, {
        return_line_id: inspectLineId,
        item_condition: condition,
        disposition,
        execute_restock: disposition === 'restock',
      });
      setInspectTarget(null);
      pushToast(`Return line inspected (${disposition}).`, 'success');
      await load();
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  const onIssueReturnRefund = async (r: ReturnRow) => {
    setError(null);
    const ok = await ensureStepUp(`issuing refund for return ${r.id.slice(0, 8)}`);
    if (!ok) return;
    try {
      await client.adminRequestReturnRefund(
        r.id,
        { reason: r.reason ?? 'Approved return refund' },
        createIdempotencyKey('rmaref')
      );
      pushToast('Return refund triggered idempotently.', 'success');
      await load();
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  const orderLabelById = (id: string) => {
    const found = orders.find((o) => o.id === id);
    return found ? found.order_number : id.slice(0, 8);
  };

  return (
    <div className="stack-lg">
      <PageHeader
        title="Returns & Inspection (RMA)"
        subtitle="Enforces backend return state machine: items are never automatically restocked before receipt and inspection."
        actions={
          <div className="row">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>
              <RefreshCw size={14} aria-hidden="true" />
              Refresh
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setCreateOpen(true)}>
              <Plus size={14} aria-hidden="true" />
              New Return Request
            </button>
          </div>
        }
      />

      <ErrorBanner error={error} onRetry={() => void load()} />

      <div className="card">
        {loading ? (
          <LoadingSkeleton rows={4} />
        ) : (
          <ResponsiveTable
            rows={items}
            rowKey={(r) => r.id}
            emptyTitle="No return requests"
            emptyDescription="Create an RMA request to track customer returns, warehouse inspection, and restock disposition."
            columns={[
              { key: 'id', header: 'RMA ID', render: (r) => <span className="mono">{r.id.slice(0, 8)}</span> },
              { key: 'ord', header: 'Order', render: (r) => <span className="mono">{orderLabelById(r.order_id)}</span> },
              { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
              { key: 'reason', header: 'Reason', render: (r) => r.reason ?? '-' },
              { key: 'at', header: 'Created', render: (r) => <span className="num">{formatDateTime(r.created_at)}</span> },
              {
                key: 'act',
                header: 'Workflow',
                align: 'right',
                render: (r) => (
                  <div className="row" style={{ justifyContent: 'flex-end' }}>
                    {r.status === 'requested' && (
                      <>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => void transitionReturn(r, 'approved')}
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => void transitionReturn(r, 'rejected')}
                        >
                          Reject
                        </button>
                      </>
                    )}
                    {r.status === 'approved' && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => void transitionReturn(r, 'received')}
                      >
                        Mark Received
                      </button>
                    )}
                    {r.status === 'received' && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={async () => {
                          try {
                            const detail = (await client.adminGetReturn(r.id)) as unknown as ReturnRow;
                            setInspectTarget(detail);
                            setInspectLineId(detail.lines?.[0]?.id ?? '');
                          } catch (err) {
                            setError(extractApiError(err));
                          }
                        }}
                      >
                        <ClipboardCheck size={14} aria-hidden="true" />
                        Inspect
                      </button>
                    )}
                    {r.status === 'inspected' && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => void onIssueReturnRefund(r)}
                      >
                        <DollarSign size={14} aria-hidden="true" />
                        Issue Refund
                      </button>
                    )}
                  </div>
                ),
              },
            ]}
          />
        )}
      </div>

      <Modal open={createOpen} title="Create Return Request (RMA)" onClose={() => setCreateOpen(false)} size="lg">
        <form className="stack-md" onSubmit={onCreateReturn}>
          <div className="field">
            <label className="field-label" htmlFor="rma-order">
              Order
            </label>
            <select
              id="rma-order"
              className="select"
              value={orderId}
              onChange={(e) => void onSelectOrderForReturn(e.target.value)}
              required
            >
              <option value="">Select order...</option>
              {orders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.order_number} ({o.fulfillment_status})
                </option>
              ))}
            </select>
          </div>
          {selectedOrderDetail && selectedOrderDetail.lines.length > 0 && (
            <div className="stack-xs">
              <div className="field-label">Select Line Items &amp; Return Quantities</div>
              {selectedOrderDetail.lines.map((line) => (
                <div key={line.id} className="row" style={{ justifyContent: 'space-between', gap: 12 }}>
                  <span>
                    <strong>{line.name_snapshot}</strong> <code className="mono">{line.sku_snapshot}</code> (max {line.quantity})
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={line.quantity}
                    className="input num"
                    style={{ width: 90 }}
                    value={rmaQtyMap[line.id] ?? 0}
                    onChange={(e) =>
                      setRmaQtyMap((prev) => ({
                        ...prev,
                        [line.id]: Math.max(0, Math.min(line.quantity, Number(e.target.value) || 0)),
                      }))
                    }
                  />
                </div>
              ))}
            </div>
          )}
          <div className="field">
            <label className="field-label" htmlFor="rma-reason">
              Return Reason
            </label>
            <input
              id="rma-reason"
              className="input"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
            />
          </div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={!orderId}>
              Create RMA
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(inspectTarget)} title="Inspect Returned Item" onClose={() => setInspectTarget(null)}>
        <form className="stack-md" onSubmit={onInspect}>
          {inspectTarget?.lines && inspectTarget.lines.length > 1 && (
            <div className="field">
              <label className="field-label" htmlFor="ins-line">
                Return Line
              </label>
              <select
                id="ins-line"
                className="select"
                value={inspectLineId}
                onChange={(e) => setInspectLineId(e.target.value)}
              >
                {inspectTarget.lines.map((l) => (
                  <option key={l.id} value={l.id}>
                    Line {l.id.slice(0, 8)} (qty {l.quantity})
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="field">
            <label className="field-label" htmlFor="ins-cond">
              Item Condition
            </label>
            <select
              id="ins-cond"
              className="select"
              value={condition}
              onChange={(e) => setCondition(e.target.value)}
            >
              <option value="unopened">Unopened</option>
              <option value="like_new">Like New</option>
              <option value="opened">Opened</option>
              <option value="damaged">Damaged</option>
              <option value="defective">Defective</option>
            </select>
          </div>
          <div className="field">
            <label className="field-label" htmlFor="ins-disp">
              Inventory Disposition
            </label>
            <select
              id="ins-disp"
              className="select"
              value={disposition}
              onChange={(e) => setDisposition(e.target.value)}
            >
              <option value="restock">Restock (Credit Inventory)</option>
              <option value="quarantine">Quarantine</option>
              <option value="damaged">Damaged (No Restock)</option>
              <option value="scrap">Scrap</option>
            </select>
          </div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-secondary" onClick={() => setInspectTarget(null)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={!inspectLineId}>
              Record Inspection
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
