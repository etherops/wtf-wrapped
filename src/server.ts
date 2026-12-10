import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';

const compress = promisify(gzip);
const host = '127.0.0.1';
const defaultPort = 4327;
type Story = object;
type State = { message: string; error?: boolean; data?: { body: string; compressed: Buffer } };

export async function startWebApp(port: number | undefined, demoOnly: boolean, makeDemo: () => Story) {
  const assets = new Map([
    ['/', ['text/html; charset=utf-8', 'shell.html']],
    ['/demo', ['text/html; charset=utf-8', 'shell.html']],
    ['/style.css', ['text/css; charset=utf-8', 'style.css']],
    ['/app.js', ['text/javascript; charset=utf-8', 'browser.ts']],
    ['/print.js', ['text/javascript; charset=utf-8', 'print.js']],
  ]);
  let state: State = { message: 'Preparing your story…' };
  let demoData: string | undefined;
  const server = createServer(async (req, res) => {
    const headers = {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src blob: data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    };
    const address = server.address();
    const authority = address && typeof address !== 'string' ? host + ':' + address.port : '';
    const send = (status: number, type: string, body: string | Buffer, encoding?: string) => {
      res.writeHead(status, {
        ...headers,
        'Content-Type': type,
        'Content-Length': typeof body === 'string' ? Buffer.byteLength(body) : body.length,
        ...(encoding ? { 'Content-Encoding': encoding, 'Vary': 'Accept-Encoding' } : {}),
      });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    if (req.headers.host !== authority || req.headers['sec-fetch-site'] === 'cross-site' ||
        (req.headers.origin && req.headers.origin !== 'http://' + authority)) {
      send(403, 'text/plain', 'Open WTF Wrapped at http://' + authority + '.');
      return;
    }
    if (!['GET', 'HEAD'].includes(req.method ?? '')) {
      res.setHeader('Allow', 'GET, HEAD');
      send(405, 'text/plain', 'Method not allowed');
      return;
    }
    const path = (req.url ?? '').split('?', 1)[0];
    const json = 'application/json; charset=utf-8';
    if (path === '/api/story' || path === '/api/demo') {
      if (path === '/api/demo' || demoOnly) {
        demoData ??= JSON.stringify(makeDemo());
        send(200, json, demoData);
      } else if (state.data) {
        const supportsGzip = (req.headers['accept-encoding'] ?? '').split(',').some(token => /^\s*gzip\s*(?:;\s*q=(?:1(?:\.0+)?|0\.\d*[1-9]\d*))?\s*$/i.test(token));
        send(200, json, supportsGzip ? state.data.compressed : state.data.body, supportsGzip ? 'gzip' : undefined);
      } else {
        send(state.error ? 500 : 202, json, JSON.stringify({ message: state.message }));
      }
      return;
    }
    const asset = assets.get(path);
    if (!asset) { send(404, 'text/plain', 'Not found'); return; }
    try {
      const [type, file] = asset;
      const source = await readFile(new URL(file, import.meta.url), 'utf8');
      send(200, type, file === 'browser.ts' ? stripTypeScriptTypes(source, { mode: 'strip' }) : source);
    } catch {
      send(500, 'text/plain', 'Could not load the app asset. Refresh to retry.');
    }
  });

  function listen(requestedPort: number) {
    return new Promise<void>((resolve, reject) => {
      const fail = (error: Error) => { server.off('listening', ready); reject(error); };
      const ready = () => { server.off('error', fail); resolve(); };
      server.once('error', fail);
      server.once('listening', ready);
      server.listen(requestedPort, host);
    });
  }
  try { await listen(port ?? defaultPort); }
  catch (error: any) {
    if (error.code !== 'EADDRINUSE') throw error;
    throw new Error('Port ' + (port ?? defaultPort) + ' is already in use. Stop the existing server before restarting.');
  }

  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Could not get the local web address.');
  return {
    url: 'http://' + host + ':' + address.port + '/',
    progress(message: string) { state = { message }; },
    fail(message: string) { state = { message, error: true }; },
    async publish(story: Story) {
      const body = JSON.stringify(story);
      state = { message: '', data: { body, compressed: await compress(body, { level: 3 }) } };
    },
    close: () => new Promise<void>((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
      server.closeAllConnections();
    }),
  };
}
