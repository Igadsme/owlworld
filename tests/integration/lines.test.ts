import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { loadConfig } from '../../server/src/config';
import { createLineWriter } from '../../server/src/services/lines';
import type { Moment } from '../../shared/npc/character';

const moment: Moment = {
  temper: 'dry',
  title: 'Biology major',
  activity: 'relaxing',
  place: 'Campus Green',
  hour: 12,
  weather: 'clear',
  scripted: 'This is the best seat on campus.',
};
let server: http.Server;
let reply: (asked: http.IncomingMessage, body: string, response: http.ServerResponse) => void;
let url: string;
const failed = vi.fn();
const answer = (body: unknown, status = 200): void => {
  reply = (_asked, _body, response) => {
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(JSON.stringify(body));
  };
};

beforeEach(async () => {
  failed.mockClear();
  server = http.createServer((asked, response) => {
    let body = '';
    asked.on('data', (part: Buffer) => (body += part.toString()));
    asked.on('end', () => reply(asked, body, response));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/line`;
});
afterEach(() => {
  server.closeAllConnections();
  server.close();
});

it('sends the moment with the token, and takes a short plain line', async () => {
  const seen: unknown[] = [];
  reply = (asked, body, response) => {
    seen.push(asked.headers.authorization, JSON.parse(body));
    response.end(JSON.stringify({ line: '  My seat. Mine. ' }));
  };
  expect(await createLineWriter({ url, token: 'secret' }, failed)(moment)).toBe('My seat. Mine.');
  expect(seen).toEqual(['Bearer secret', moment]);
});

it('falls back to the script for anything else', async () => {
  const write = createLineWriter({ url, token: null }, failed);
  for (const line of ['Go to https://example.test', 'two\nlines', '<b>hi</b>']) {
    answer({ line });
    expect(await write(moment), line).toBeNull();
  }
  expect(failed).not.toHaveBeenCalled();
  for (const bad of [{ line: '' }, { line: 'x'.repeat(300) }, { text: 'hi' }, 'hi']) {
    answer(bad);
    expect(await write(moment)).toBeNull();
  }
  answer({ line: 'fine' }, 500);
  expect(await write(moment)).toBeNull();
  reply = () => undefined;
  const started = Date.now();
  expect(await write(moment)).toBeNull();
  expect(Date.now() - started).toBeLessThan(5000);
  expect(failed).toHaveBeenCalledTimes(6);
});

it('asks for only a few lines at once', async () => {
  let asked = 0;
  reply = (_asked, _body, response) => {
    asked += 1;
    setTimeout(() => response.end('{"line":"Hi."}'), 100);
  };
  const write = createLineWriter({ url, token: null }, failed);
  const lines = await Promise.all(Array.from({ length: 20 }, () => write(moment)));
  expect(asked).toBe(8);
  expect(lines.filter(Boolean)).toHaveLength(8);
});

it('is off by default, and must be encrypted in production', () => {
  expect(loadConfig({}).lines).toBeNull();
  expect(loadConfig({ NPC_LINES_URL: url }).lines).toEqual({ url, token: null });
  expect(() => loadConfig({ NPC_LINES_URL: 'ftp://x.test' })).toThrow(/NPC_LINES_URL/);
  expect(() => loadConfig({ NODE_ENV: 'production', NPC_LINES_URL: url })).toThrow(
    /must use https/,
  );
});
