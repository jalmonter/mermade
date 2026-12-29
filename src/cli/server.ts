import { readdir, readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, join, relative, sep } from 'node:path';
import type { SaveRequest } from '../repository/api';
import { RequestError, type Repository } from '../repository/repository';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};
const MAX_BODY = 10_000_000;

/** Serves the editor and its data. It can write files, so it only answers its own page. */
export async function startServer(repository: Repository, uiFolder: string, port: number): Promise<Server> {
  const entries = await readdir(uiFolder, { recursive: true, withFileTypes: true });
  const files = new Map(
    entries
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name))
      .map((path) => [`/${relative(uiFolder, path).split(sep).join('/')}`, path]),
  );

  const answer = async (request: IncomingMessage, response: ServerResponse) => {
    const { port: actual } = server.address() as { port: number };
    const hosts = [`127.0.0.1:${actual}`, `localhost:${actual}`];
    const { host = '', origin } = request.headers;
    // Stops other websites from reaching this server through the reader's browser.
    if (!hosts.includes(host) || (origin && origin !== `http://${host}`)) return send(response, 403, { error: 'Not allowed' });

    const { pathname, searchParams } = new URL(request.url ?? '/', `http://${host}`);
    const route = `${request.method} ${pathname}`;
    if (route === 'GET /api/diagrams') return send(response, 200, await repository.list());
    if (route === 'GET /api/diagram') {
      const ref = { file: searchParams.get('file') ?? '', index: Number(searchParams.get('index')) };
      return send(response, 200, await repository.open(ref));
    }
    if (route === 'POST /api/diagram') {
      if (request.headers['content-type'] !== 'application/json') return send(response, 415, { error: 'Expected JSON' });
      return send(response, 200, await repository.save(readSaveRequest(await readBody(request))));
    }
    const path = request.method === 'GET' ? files.get(pathname === '/' ? '/cli.html' : pathname) : undefined;
    if (!path) return send(response, 404, { error: 'Not found' });
    response.writeHead(200, { 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream', ...HEADERS });
    response.end(await readFile(path));
  };

  const server = createServer((request, response) => {
    answer(request, response).catch((error: unknown) => {
      const isExpected = error instanceof RequestError;
      if (!isExpected) console.error(error);
      send(response, isExpected ? 409 : 500, { error: error instanceof Error ? error.message : String(error) });
    });
  });
  await listen(server, port).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'EADDRINUSE') throw error;
    return listen(server, 0);
  });
  return server;
}

const HEADERS = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY' };

function send(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { 'Content-Type': 'application/json', ...HEADERS });
  response.end(JSON.stringify(body));
}

function listen(server: Server, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
}

async function readBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY) throw new RequestError('This diagram is too large.');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new RequestError('Expected JSON');
  }
}

function readSaveRequest(value: unknown): SaveRequest {
  const body = value as SaveRequest | null;
  const isValid =
    typeof body?.file === 'string' &&
    typeof body.index === 'number' &&
    typeof body.source === 'string' &&
    typeof body.layout === 'string' &&
    (body.styles === undefined || typeof body.styles === 'string') &&
    typeof body.base?.source === 'string';
  if (!isValid) throw new RequestError('Incomplete request');
  return body;
}
