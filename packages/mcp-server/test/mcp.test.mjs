import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { FerqoraClient } from '../../sdk-ts/dist/index.js';
import { FERQORA_MCP_TOOLS, handleJsonRpcRequest } from '../src/server.mjs';

test('MCP server handles initialize, tools/list, and live HTTP tools/call cleanly', async () => {
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push({ method: req.method, url: req.url, auth: req.headers.authorization });
    res.setHeader('Content-Type', 'application/json');
    if (req.url?.includes('/admin/cod/risk')) {
      res.end(
        JSON.stringify({
          customer_email: 'buyer@vn.shop',
          total_orders: 5,
          cancelled_or_returned_orders: 2,
          threshold: 2,
          risk_level: 'high',
          recommend_prepay_vietqr: true,
        })
      );
      return;
    }
    res.end(JSON.stringify({ items: [] }));
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const client = new FerqoraClient({
      baseUrl: `http://127.0.0.1:${port}/api/v1`,
      bearerToken: 'staff_tok_live',
    });

    const initRes = await handleJsonRpcRequest(client, { jsonrpc: '2.0', id: 1, method: 'initialize' });
    assert.equal(initRes.result.serverInfo.name, '@ferqora/mcp-server');

    const listRes = await handleJsonRpcRequest(client, { jsonrpc: '2.0', id: 2, method: 'tools/list' });
    assert.equal(listRes.result.tools.length, FERQORA_MCP_TOOLS.length);

    const callRes = await handleJsonRpcRequest(client, {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'check_cod_risk', arguments: { email: 'buyer@vn.shop' } },
    });
    assert.equal(callRes.result.isError, false);
    const parsed = JSON.parse(callRes.result.content[0].text);
    assert.equal(parsed.risk_level, 'high');
    assert.equal(parsed.recommend_prepay_vietqr, true);
    assert.equal(seen[0].auth, 'Bearer staff_tok_live');
  } finally {
    server.close();
  }
});
