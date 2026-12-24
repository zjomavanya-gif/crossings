import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { hostExchange, joinExchange, Tcp } from '../src/core/exchange';
import { open, seal } from '../src/core/payload';
import { Point } from '../src/core/types';
import { randomBytes } from 'node:crypto';

// настоящие TCP-сокеты компьютера вместо телефонных
const tcp = net as unknown as Tcp;
let port = 47900;
const points = (n: number): Point[] => Array.from({ length: n }, (_, i) => ({
  lat: Math.random() * 80, lon: Math.random() * 100, t0: 17e11 + i, t1: 17e11 + i, acc: 30, src: 'photo' }));

function run(opts: { agree?: boolean; wrongKey?: boolean; size?: number }) {
  const key = new Uint8Array(randomBytes(32));
  const other = opts.wrongKey ? new Uint8Array(randomBytes(32)) : key;
  const mine = points(opts.size ?? 10), theirs = points(opts.size ?? 20);
  port++;
  return new Promise<{ host: any; guest: any }>((resolve) => {
    const result: any = {};
    const end = (side: string, v: any) => {
      result[side] = v;
      if ('guest' in result && ('host' in result || opts.wrongKey)) { stop(); resolve(result); }
    };
    const session = (side: string, k: Uint8Array, data: Point[]) => ({
      decode: (l: string) => open(l, k), message: () => seal(data, k, new Uint8Array(randomBytes(24))) + '\n',
      done: (p: Point[]) => end(side, p.length), fail: (r: string) => end(side, r),
    });
    const stop = hostExchange(tcp, port, { ...session('host', key, mine), confirm: async () => opts.agree ?? true });
    setTimeout(() => joinExchange(tcp, '127.0.0.1', port, session('guest', other, theirs), 4000), 50);
  });
}

test('обмен: обе стороны получают точки', async () => assert.deepEqual(await run({}), { host: 20, guest: 10 }));
test('обмен: 100 000 точек', async () => assert.deepEqual(await run({ size: 100000 }), { host: 100000, guest: 100000 }));
test('обмен: отказ не подвешивает гостя', async () => assert.deepEqual(await run({ agree: false }), { host: 'declined', guest: 'network' }));
test('обмен: чужой ключ не получает ничего', async () => assert.deepEqual(await run({ wrongKey: true }), { guest: 'network' }));
