// NDJSON client socket handler for the headless API.

import type net from 'net';
import type { HeadlessRequest } from './headless-routes.js';

export interface HeadlessReply {
  readonly id: unknown;
  readonly ok: boolean;
  readonly error?: string;
  readonly result?: unknown;
}

export const headlessReply = (
  id: unknown,
  result: unknown,
  error: string | null = null,
): HeadlessReply => ({
  id: id ?? null,
  ok: !error,
  ...(error ? { error } : { result }),
});

const MAX_PENDING = 64 * 1024;

function writeReply(socket: net.Socket, payload: HeadlessReply): void {
  if (!socket.destroyed) socket.write(`${JSON.stringify(payload)}\n`);
}

function handleLine(
  line: string,
  socket: net.Socket,
  handle: (request: HeadlessRequest) => Promise<unknown>,
): void {
  let request: HeadlessRequest;
  try {
    request = JSON.parse(line) as HeadlessRequest;
  } catch {
    writeReply(socket, headlessReply(null, null, 'Invalid JSON'));
    return;
  }
  handle(request)
    .then(result => writeReply(socket, headlessReply(request.id, result)))
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      writeReply(socket, headlessReply(request.id, null, message));
    });
}

export function attachHeadlessClient(
  socket: net.Socket,
  handle: (request: HeadlessRequest) => Promise<unknown>,
): void {
  socket.setEncoding('utf8');
  socket.on('error', () => socket.destroy());
  let pending = '';
  socket.on('data', (data: string) => {
    pending += data;
    if (pending.length > MAX_PENDING) {
      writeReply(socket, headlessReply(null, null, 'Request too large'));
      pending = '';
      socket.destroy();
      return;
    }
    const lines = pending.split('\n');
    pending = lines.pop() ?? '';
    for (const line of lines.slice(0, 32)) {
      handleLine(line, socket, handle);
    }
  });
}
