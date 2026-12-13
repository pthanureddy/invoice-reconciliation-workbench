import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { ledger, Conflict, Invalid } from './ledger.js';

export function server(book: ReturnType<typeof ledger>) {
  return createServer(async (req, res) => {
    function json(code: number, body: unknown) {
      res.writeHead(code, {'Content-Type':'application/json','Cache-Control':'no-store'});
      res.end(JSON.stringify(body));
    }
    res.setHeader('Content-Security-Policy', "default-src 'self'");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      if (req.method === 'GET') {
        if (req.url === '/report') return json(200, book.report());
        const asset = new Map([['/', ['index.html','text/html']], ['/app.js',['app.js','text/javascript']],
          ['/style.css',['style.css','text/css']]]).get(req.url || '');
        if (asset) {
          res.setHeader('Content-Type', asset[1] + '; charset=utf-8');
          return res.end(readFileSync('web/' + asset[0]));
        }
      }
      if (req.method !== 'POST' || req.url !== '/import') return json(404, {error:'Unknown route'});
      if (req.headers['content-type']?.split(';')[0] !== 'application/json')
        return json(415, {error:'Send application/json'});
      let size = 0;
      const chunks = [];
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 512000) return json(413, {error:'Batch too large'});
        chunks.push(chunk);
      }
      const rows = book.importBatch(JSON.parse(Buffer.concat(chunks).toString()));
      console.info('Processed invoices:', rows.length);
      json(200, rows);
    } catch (error) {
      if (error instanceof SyntaxError) return json(400, {error:'Invalid JSON'});
      if (error instanceof Invalid || error instanceof Conflict)
        return json(error instanceof Invalid ? 422 : 409, {error:error.message});
      console.error('Import or read failed', error);
      json(500, {error:'Internal error'});
    }
  });
}

if (import.meta.main) {
  const port = Number(process.env.PORT || 3080);
  server(ledger(process.env.DB_PATH || 'ledger.db')).listen(port, '127.0.0.1',
    () => console.info('Open http://127.0.0.1:' + port));
}
