import { createServer } from 'node:http';

/** Stands in for Ollama at its usual address. Keeps what it was asked. null: something else uses the port. */
export async function startFakeOllama() {
  const asked = [];
  const server = createServer((req, res) => {
    if (req.url === '/api/version') return res.end(JSON.stringify({ version: '0.32.0' }));
    if (req.url === '/api/tags')
      return res.end(
        JSON.stringify({ models: [{ name: 'test-model:latest', size: 3e9 }, { name: 'nomic-embed-text', size: 1e8 }] }),
      );
    let text = '';
    req.on('data', (d) => (text += d));
    req.on('end', async () => {
      const body = JSON.parse(text);
      asked.push(body);
      const words = body.format ? ['{"', 'n":', '1}'] : ['Hello ', 'from ', 'your ', 'laptop. ', 'नमस्ते'];
      for (const content of words) {
        res.write(`${JSON.stringify({ model: body.model, message: { role: 'assistant', content }, done: false })}\n`);
        await new Promise((ok) => setTimeout(ok, 300));
      }
      res.end(
        `${JSON.stringify({ model: body.model, message: { content: '' }, done: true, done_reason: 'stop', prompt_eval_count: 9, eval_count: 5 })}\n`,
      );
    });
  });
  const ok = await new Promise((done) => {
    server.once('error', () => done(false));
    server.listen(11434, '127.0.0.1', () => done(true));
  });
  return ok ? { asked, close: () => new Promise((done) => server.close(done)) } : null;
}
