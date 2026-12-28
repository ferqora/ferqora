import React, { useCallback, useEffect, useState } from 'react';
import { PackageCheck, Plus, RefreshCw, Truck } from 'lucide-react';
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

interface FulfillmentLineRow {
  readonly id: string;
  readonly order_line_id: string;
  readonly quantity: number;
  readonly shipped_quantity?: number;
}

interface FulfillmentShipmentRow {
  readonly id: string;
  readonly carrier: string;
  readonly tracking_number: string;
  readonly status: string;
}

interface FulfillmentOrderRow {
  readonly id: string;
  readonly order_id: string;
  readonly location_id?: string | null;
  readonly status: string;
  readonly version?: number;
  readonly created_at: string;
  readonly lines?: readonly FulfillmentLineRow[];
  readonly shipments?: readonly FulfillmentShipmentRow[];
}

export const FulfillmentPage: React.FC = () => {
  const { client } = useAuth();
  const { pushToast } = useToast();
  const [items, setItems] = useState<readonly FulfillmentOrderRow[]>([]);
  const [orders, setOrders] = useState<readonly Order[]>([]);
  const [locations, setLocations] = useState<readonly { id: string; code: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<FormattedApiError | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [orderId, setOrderId] = useState('');
  const [selectedOrderDetail, setSelectedOrderDetail] = useState<Order | null>(null);
  const [lineQtyMap, setLineQtyMap] = useState<Record<string, number>>({});
  const [locationId, setLocationId] = useState('');

  const [shipTarget, setShipTarget] = useState<FulfillmentOrderRow | null>(null);
  const [shipLineQtyMap, setShipLineQtyMap] = useState<Record<string, number>>({});
  const [carrier, setCarrier] = useState('UPS');
  const [trackingNumber, setTrackingNumber] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [fRes, oRes, lRes] = await Promise.all([
        client.adminListFulfillments(),
        client.adminListOrders({ limit: 50 }),
        client.adminListInventoryLocations(),
      ]);
      setItems((fRes.items as FulfillmentOrderRow[] | undefined) ?? []);
      setOrders(oRes.items);
      const locs = (lRes.items as { id: string; code: string; name: string }[] | undefined) ?? [];
      setLocations(locs);
      if (locs[0]) setLocationId((prev) => prev || locs[0].id);
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const onSelectOrderForFulfillment = async (nextOrderId: string) => {
    setOrderId(nextOrderId);
    setSelectedOrderDetail(null);
    setLineQtyMap({});
    if (!nextOrderId) return;
    try {
      const detail = await client.adminGetOrder(nextOrderId);
      setSelectedOrderDetail(detail);
      const nextMap: Record<string, number> = {};
      for (const line of detail.lines ?? []) {
        nextMap[line.id] = line.quantity;
      }
      setLineQtyMap(nextMap);
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  const onCreateFulfillment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderId || !locationId) return;
    setError(null);
    try {
      const detail = selectedOrderDetail ?? (await client.adminGetOrder(orderId));
      const lines = (detail.lines ?? [])
        .map((l) => ({
          order_line_id: l.id,
          quantity: lineQtyMap[l.id] ?? l.quantity,
        }))
        .filter((l) => l.quantity > 0);
      if (lines.length === 0) {
        throw new Error('Select at least one line item with quantity > 0.');
      }
      await client.adminCreateFulfillmentOrder(
        {
          order_id: orderId,
          location_id: locationId,
          lines,
        },
        createIdempotencyKey('ful')
      );
      setCreateOpen(false);
      setOrderId('');
      setSelectedOrderDetail(null);
      setLineQtyMap({});
      pushToast('Fulfillment order created.', 'success');
      await load();
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  const openShipmentModal = async (f: FulfillmentOrderRow) => {
    setError(null);
    try {
      const detail = (await client.adminGetFulfillmentOrder(f.id)) as unknown as FulfillmentOrderRow;
      setShipTarget(detail);
      const qtyMap: Record<string, number> = {};
      for (const line of detail.lines ?? []) {
        const remaining = Math.max(0, line.quantity - (line.shipped_quantity ?? 0));
        qtyMap[line.id] = remaining > 0 ? remaining : line.quantity;
      }
      setShipLineQtyMap(qtyMap);
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  const onCreateShipment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shipTarget) return;
    setError(null);
    try {
      const lines = (shipTarget.lines ?? [])
        .map((l) => ({
          fulfillment_line_id: l.id,
          quantity: shipLineQtyMap[l.id] ?? l.quantity,
        }))
        .filter((l) => l.quantity > 0);
      if (lines.length === 0) {
        throw new Error('Select at least one fulfillment line item to ship.');
      }
      await client.adminCreateShipment(
        shipTarget.id,
        {
          carrier: carrier.trim(),
          tracking_number: trackingNumber.trim(),
          lines,
        },
        createIdempotencyKey('shp')
      );
      setShipTarget(null);
      setTrackingNumber('');
      setShipLineQtyMap({});
      pushToast('Shipment recorded and inventory deducted idempotently.', 'success');
      await load();
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  const orderLabelById = (id: string) => {
    const found = orders.find((o) => o.id === id);
    return found ? found.order_number : id.slice(0, 8);
  };

  const locationLabelById = (id?: string | null) => {
    if (!id) return '-';
    const found = locations.find((l) => l.id === id);
    return found ? `${found.name} (${found.code})` : id.slice(0, 8);
  };

  return (
    <div className="stack-lg">
      <PageHeader
        title="Fulfillment & Shipments"
        subtitle="Pick, pack, allocate locations, and dispatch partial or full shipments with idempotent inventory deduction."
        actions={
          <div className="row">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>
              <RefreshCw size={14} aria-hidden="true" />
              Refresh
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setCreateOpen(true)}>
              <Plus size={14} aria-hidden="true" />
              Create Fulfillment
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
            rowKey={(f) => f.id}
            emptyTitle="No fulfillment orders"
            emptyDescription="Create a fulfillment order from any paid, unfulfilled order."
            columns={[
              { key: 'id', header: 'Fulfillment', render: (f) => <span className="mono">{f.id.slice(0, 8)}</span> },
              { key: 'order', header: 'Order', render: (f) => <span className="mono">{orderLabelById(f.order_id)}</span> },
              { key: 'loc', header: 'Location', render: (f) => <span>{locationLabelById(f.location_id)}</span> },
              { key: 'status', header: 'Status', render: (f) => <StatusBadge status={f.status} /> },
              { key: 'at', header: 'Created', render: (f) => <span className="num">{formatDateTime(f.created_at)}</span> },
              {
                key: 'act',
                header: 'Actions',
                align: 'right',
                render: (f) => (
                  <div className="row" style={{ justifyContent: 'flex-end' }}>
                    {f.status === 'pending' && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={async () => {
                          try {
                            await client.adminUpdateFulfillmentOrder(f.id, {
                              status: 'packed',
                              expected_version: f.version ?? 1,
                            });
                            pushToast('Fulfillment marked packed.', 'success');
                            await load();
                          } catch (err) {
                            setError(extractApiError(err));
                          }
                        }}
                      >
                        <PackageCheck size={14} aria-hidden="true" />
                        Mark Packed
                      </button>
                    )}
                    {f.status !== 'cancelled' && f.status !== 'delivered' && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => void openShipmentModal(f)}
                      >
                        <Truck size={14} aria-hidden="true" />
                        Record Shipment
                      </button>
                    )}
                  </div>
                ),
              },
            ]}
          />
        )}
      </div>

      <Modal open={createOpen} title="Create Fulfillment Order" onClose={() => setCreateOpen(false)} size="lg">
        <form className="stack-md" onSubmit={onCreateFulfillment}>
          <div className="field">
            <label className="field-label" htmlFor="ful-order">
              Order
            </label>
            <select
              id="ful-order"
              className="select"
              value={orderId}
              onChange={(e) => void onSelectOrderForFulfillment(e.target.value)}
              required
            >
              <option value="">Select order...</option>
              {orders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.order_number} ({o.payment_status} / {o.fulfillment_status})
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label className="field-label" htmlFor="ful-loc">
              Fulfillment Location
            </label>
            <select
              id="ful-loc"
              className="select"
              value={locationId}
              onChange={(e) => setLocationId(e.target.value)}
              required
            >
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name} ({l.code})
                </option>
              ))}
            </select>
          </div>
          {selectedOrderDetail && selectedOrderDetail.lines.length > 0 && (
            <div className="stack-xs">
              <div className="field-label">Select Line Quantities (supports partial fulfillment)</div>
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
                    value={lineQtyMap[line.id] ?? line.quantity}
                    onChange={(e) =>
                      setLineQtyMap((prev) => ({
                        ...prev,
                        [line.id]: Math.max(0, Math.min(line.quantity, Number(e.target.value) || 0)),
                      }))
                    }
                  />
                </div>
              ))}
            </div>
          )}
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={!orderId || !locationId}>
              Create Fulfillment
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(shipTarget)} title="Record Shipment" onClose={() => setShipTarget(null)} size="lg">
        <form className="stack-md" onSubmit={onCreateShipment}>
          <div className="grid-2">
            <div className="field">
              <label className="field-label" htmlFor="shp-carrier">
                Carrier
              </label>
              <input
                id="shp-carrier"
                className="input"
                value={carrier}
                onChange={(e) => setCarrier(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="shp-track">
                Tracking Number
              </label>
              <input
                id="shp-track"
                className="input mono"
                value={trackingNumber}
                onChange={(e) => setTrackingNumber(e.target.value)}
                placeholder="1Z999AA10123456784"
                required
              />
            </div>
          </div>

          {shipTarget?.lines && shipTarget.lines.length > 0 && (
            <div className="stack-xs">
              <div className="field-label">Fulfillment Lines Included in Shipment</div>
              {shipTarget.lines.map((line) => (
                <div key={line.id} className="row" style={{ justifyContent: 'space-between', gap: 12 }}>
                  <span className="mono">
                    Line {line.id.slice(0, 8)} (allocated: {line.quantity})
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={line.quantity}
                    className="input num"
                    style={{ width: 90 }}
                    value={shipLineQtyMap[line.id] ?? line.quantity}
                    onChange={(e) =>
                      setShipLineQtyMap((prev) => ({
                        ...prev,
                        [line.id]: Math.max(0, Math.min(line.quantity, Number(e.target.value) || 0)),
                      }))
                    }
                  />
                </div>
              ))}
            </div>
          )}

          {shipTarget?.shipments && shipTarget.shipments.length > 0 && (
            <div className="stack-xs">
              <div className="field-label">Existing Shipments</div>
              {shipTarget.shipments.map((s) => (
                <div key={s.id} className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
                  <span className="mono">
                    {s.carrier}: {s.tracking_number} ({s.status})
                  </span>
                  {s.status !== 'delivered' && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={async () => {
                        try {
                          await client.adminUpdateShipment(shipTarget.id, s.id, { status: 'delivered' });
                          pushToast('Shipment marked delivered.', 'success');
                          setShipTarget(null);
                          await load();
                        } catch (err) {
                          setError(extractApiError(err));
                        }
                      }}
                    >
                      Mark Delivered
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-secondary" onClick={() => setShipTarget(null)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary">
              Dispatch Shipment
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
