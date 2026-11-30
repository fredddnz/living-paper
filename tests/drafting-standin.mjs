// Loopback-only Messages API stand-in shared by the HTTP and browser acceptance tests.
import http from 'node:http';

export function createDraftStandIn(answer, received) {
  return http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { res.writeHead(400); res.end(); return; }
    received({ url: req.url, headers: req.headers, body });
    const reply = answer();
    if (reply.status) {
      res.writeHead(reply.status, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid test credential' } }));
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const send = (type, event) => res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...event }) + '\n\n');
    send('message_start', { message: { id: 'msg_fixture', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 4321, output_tokens: 0 } } });
    send('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
    for (let i = 0; i < reply.text.length; i += 900) {
      send('content_block_delta', { index: 0, delta: { type: 'text_delta', text: reply.text.slice(i, i + 900) } });
    }
    send('content_block_stop', { index: 0 });
    send('message_delta', { delta: { stop_reason: reply.stop, stop_sequence: null }, usage: { output_tokens: 987 } });
    send('message_stop', {});
    res.end();
  });
}
