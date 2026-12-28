import React, { useState } from 'react';
import { Bot, Send, Sparkles, X } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { useAdminI18n } from '../i18n/AdminI18nContext';
import { formatMoney } from '../../lib/money';
import { extractApiError } from '../../lib/sdk';

interface AssistantMessage {
  readonly id: string;
  readonly role: 'user' | 'assistant';
  readonly text: string;
}

export const AdminAiAssistantDrawer: React.FC<{
  readonly open: boolean;
  readonly onClose: () => void;
}> = ({ open, onClose }) => {
  const { client, user } = useAuth();
  const { locale } = useAdminI18n();
  const isVi = locale === 'vi-VN';

  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<readonly AssistantMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: isVi
        ? 'Xin chào! Tôi là Trợ lý AI FERQORA kết nối trực tiếp dữ liệu cửa hàng (tuân thủ RBAC). Bạn có thể hỏi: "Đơn COD chưa đối soát", "Kiểm tra rủi ro bom hàng email@domain.com", "Doanh thu 30 ngày", "Sản phẩm đang bán", "Kênh sàn Shopee/TikTok", hoặc "Viết mô tả SEO".'
        : 'Hello! I am the FERQORA AI Assistant connected to your live store data (RBAC-enforced). Try: "Unreconciled COD orders", "Check COD risk email@domain.com", "30d revenue", "List products", "Marketplace channels", or "Generate SEO copy".',
    },
  ]);

  if (!open) return null;

  const runLiveCommand = async (rawPrompt: string) => {
    const prompt = rawPrompt.trim();
    if (!prompt || busy) return;
    const lower = prompt.toLowerCase();
    const userMsg: AssistantMessage = { id: `u-${Date.now()}`, role: 'user', text: prompt };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setBusy(true);

    try {
      let reply = '';
      const emailMatch = prompt.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);

      if ((lower.includes('risk') || lower.includes('bom') || lower.includes('rủi ro')) && emailMatch) {
        const risk = await client.adminEvaluateCodRisk(emailMatch[0]);
        reply = isVi
          ? `Kết quả kiểm tra rủi ro COD cho ${risk.customer_email}: Mức ${risk.risk_level.toUpperCase()} (${risk.cancelled_or_returned_orders}/${risk.total_orders} đơn hủy/hoàn, ngưỡng ${risk.threshold}). ${
              risk.recommend_prepay_vietqr
                ? 'Khuyến nghị yêu cầu cọc VietQR trước khi giao!'
                : 'Khách hàng an toàn để giao COD.'
            }`
          : `COD risk check for ${risk.customer_email}: ${risk.risk_level.toUpperCase()} (${risk.cancelled_or_returned_orders}/${risk.total_orders} cancelled/returned, threshold ${risk.threshold}). ${
              risk.recommend_prepay_vietqr
                ? 'Recommend VietQR prepayment.'
                : 'Safe for COD fulfillment.'
            }`;
      } else if (lower.includes('cod') || lower.includes('đối soát')) {
        const res = await client.adminListCodReconciliations(50);
        const pending = res.items.filter((r) => r.status !== 'reconciled');
        if (pending.length === 0) {
          reply = isVi
            ? `Tuyệt vời! Tất cả ${res.items.length} hồ sơ COD đều đã đối soát xong.`
            : `All ${res.items.length} COD records are reconciled.`;
        } else {
          const lines = pending
            .slice(0, 5)
            .map(
              (r) =>
                `• ${r.order_number} (${r.carrier_code}) — ${formatMoney(r.expected_cod_minor, r.currency)} [${r.status}]`
            )
            .join('\n');
          reply = isVi
            ? `Có ${pending.length} đơn COD chưa đối soát:\n${lines}`
            : `Found ${pending.length} unreconciled COD orders:\n${lines}`;
        }
      } else if (
        lower.includes('shopee') ||
        lower.includes('tiktok') ||
        lower.includes('lazada') ||
        lower.includes('sàn') ||
        lower.includes('marketplace')
      ) {
        const res = await client.adminListMarketplaceChannels();
        reply =
          res.items.length === 0
            ? isVi
              ? 'Chưa kết nối sàn TMĐT nào. Vào mục "Bán hàng VN & ĐNA" → tab "Sàn TMĐT" để kết nối Shopee/TikTok Shop.'
              : 'No marketplace channels connected yet. Open VN & SEA Commerce → Marketplaces to connect Shopee/TikTok Shop.'
            : (isVi ? 'Các kênh sàn TMĐT đang kết nối:\n' : 'Connected marketplace channels:\n') +
              res.items
                .map((c) => `• ${c.channel} (Shop ${c.shop_id}) — ${c.enabled ? 'ON' : 'OFF'}`)
                .join('\n');
      } else if (lower.includes('seo') || lower.includes('mô tả')) {
        const prods = await client.adminListProducts({ limit: 5 });
        if (prods.items.length === 0) {
          reply = isVi
            ? 'Cửa hàng chưa có sản phẩm nào trong cơ sở dữ liệu.'
            : 'No products found in the store catalog yet.';
        } else {
          reply =
            (isVi ? 'Danh sách sản phẩm thật cần kiểm tra tiêu đề & SKU:\n' : 'Live catalog products (title, handle, SKU, price):\n') +
            prods.items
              .map((p) => {
                const priceStr = formatMoney(
                  p.variants[0]?.price.amount_minor ?? 0,
                  p.variants[0]?.price.currency ?? user?.store_currency ?? 'VND'
                );
                return `• ${p.title} (/${p.handle}, SKU ${p.variants[0]?.sku ?? 'N/A'}, ${priceStr}, status: ${p.status})`;
              })
              .join('\n');
        }
      } else if (
        lower.includes('revenue') ||
        lower.includes('doanh thu') ||
        lower.includes('báo cáo') ||
        lower.includes('overview')
      ) {
        const ov = await client.adminGetAnalyticsOverview({ range: '30d' });
        reply = isVi
          ? `Báo cáo 30 ngày gần nhất (${ov.currency}): Doanh thu gộp ${formatMoney(ov.gross_revenue_minor, ov.currency)} từ ${ov.order_count} đơn hàng (Giá trị đơn TB: ${formatMoney(ov.average_order_value_minor, ov.currency)}).`
          : `Last 30 days (${ov.currency}): Gross revenue ${formatMoney(ov.gross_revenue_minor, ov.currency)} across ${ov.order_count} orders (AOV: ${formatMoney(ov.average_order_value_minor, ov.currency)}).`;
      } else {
        const [prods, wfs] = await Promise.all([
          client.adminListProducts({ limit: 5 }),
          client.adminListWorkflowRuns(5),
        ]);
        reply = isVi
          ? `Dữ liệu hiện tại của cửa hàng: ${prods.items.length} sản phẩm mẫu gần nhất, ${wfs.items.length} quy trình vận hành gần đây. Hãy thử hỏi cụ thể về "đơn COD", "doanh thu", "sàn Shopee/TikTok", "rủi ro bom hàng <email>", hoặc "viết mô tả SEO".`
          : `Live store snapshot: ${prods.items.length} recent products, ${wfs.items.length} recent workflow runs. Try asking about "COD orders", "revenue", "marketplace channels", "COD risk <email>", or "SEO copy".`;
      }

      setMessages((prev) => [
        ...prev,
        { id: `a-${Date.now()}`, role: 'assistant', text: reply },
      ]);
    } catch (err) {
      const fe = extractApiError(err);
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text: `${isVi ? 'Không thể thực thi yêu cầu' : 'Could not execute command'}: ${fe.message}`,
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const quickChips = isVi
    ? ['Đơn COD chưa đối soát', 'Doanh thu 30 ngày', 'Kênh sàn Shopee/TikTok', 'Viết mô tả SEO']
    : ['Unreconciled COD orders', '30d revenue', 'Marketplace channels', 'Generate SEO copy'];

  return (
    <div
      role="dialog"
      aria-label={isVi ? 'Trợ lý AI FERQORA' : 'FERQORA AI Assistant'}
      data-testid="admin-ai-assistant-drawer"
      style={{
        position: 'fixed',
        right: 16,
        bottom: 16,
        width: 'min(420px, calc(100vw - 32px))',
        maxHeight: '75vh',
        display: 'flex',
        flexDirection: 'column',
        background: 'var(--bg-surface)',
        border: '1px solid var(--border-strong)',
        borderRadius: 12,
        boxShadow: '0 16px 40px rgba(0,0,0,0.22)',
        zIndex: 60,
        overflow: 'hidden',
      }}
    >
      <div
        className="row-between"
        style={{
          padding: '12px 14px',
          background: '#111827',
          color: '#fff',
        }}
      >
        <div className="row" style={{ gap: 8 }}>
          <Bot size={16} aria-hidden="true" />
          <strong style={{ fontSize: '0.9rem' }}>
            {isVi ? 'Trợ lý AI Chủ Shop (Live RBAC)' : 'AI Merchant Assistant (Live RBAC)'}
          </strong>
        </div>
        <button
          type="button"
          className="topbar-icon-btn"
          aria-label="Close AI Assistant"
          onClick={onClose}
        >
          <X size={15} aria-hidden="true" />
        </button>
      </div>

      <div style={{ padding: 12, overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 10 }}>
        {messages.map((m) => (
          <div
            key={m.id}
            style={{
              alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
              background: m.role === 'user' ? 'var(--brand-primary)' : 'var(--bg-canvas)',
              color: m.role === 'user' ? '#fff' : 'var(--text-primary)',
              padding: '8px 11px',
              borderRadius: 10,
              fontSize: '0.84rem',
              whiteSpace: 'pre-wrap',
              maxWidth: '90%',
            }}
          >
            {m.text}
          </div>
        ))}
      </div>

      <div style={{ padding: '6px 12px', display: 'flex', flexWrap: 'wrap', gap: 6, borderTop: '1px solid var(--border-subtle)' }}>
        {quickChips.map((chip) => (
          <button
            key={chip}
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ fontSize: '0.73rem', padding: '4px 8px' }}
            disabled={busy}
            onClick={() => void runLiveCommand(chip)}
          >
            <Sparkles size={11} aria-hidden="true" />
            {chip}
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runLiveCommand(input);
        }}
        className="row"
        style={{ padding: 10, gap: 8, borderTop: '1px solid var(--border-subtle)' }}
      >
        <input
          className="input"
          placeholder={isVi ? 'Hỏi trợ lý AI...' : 'Ask AI assistant...'}
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !input.trim()}>
          <Send size={14} aria-hidden="true" />
        </button>
      </form>
    </div>
  );
};
