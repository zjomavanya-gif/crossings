/** Протокол обмена двух телефонов. Транспорт передаётся снаружи, поэтому его можно тестировать на компьютере. */
export interface Sock {
  on(event: string, cb: (arg?: any) => void): unknown;
  write(data: string, encoding?: any, cb?: (err?: unknown) => void): unknown;
  destroy(): unknown;
}
export interface Tcp {
  createServer(cb: (s: Sock) => void): { listen(o: { port: number; host: string }): unknown; close(): unknown; on(e: string, cb: (a?: any) => void): unknown };
  createConnection(o: { host: string; port: number }, cb: () => void): Sock;
}

export const LIMIT = 30e6;
export const LAN = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)\d{1,3}\.[\d.]+$/;

/** Читает одну строку. fail вызывается при ошибке, слишком большом сообщении или обрыве до конца строки. */
function readLine(socket: Sock, handle: (line: string) => void, fail: () => void) {
  let parts: string[] = [];
  let size = 0;
  let complete = false;
  socket.on('data', (chunk: any) => {
    if (complete) return;
    const text: string = chunk.toString('utf8');
    size += text.length;
    if (size > LIMIT) { complete = true; socket.destroy(); fail(); return; }
    const end = text.indexOf('\n');
    if (end < 0) { parts.push(text); return; }
    complete = true;
    handle(parts.join('') + text.slice(0, end));
    parts = [];
  });
  const lost = () => { if (!complete) { complete = true; fail(); } };
  socket.on('error', lost);
  socket.on('close', lost);
}

export interface Session<T> {
  decode: (line: string) => T; // бросает исключение при неверном ключе
  message: () => string;
  done: (theirs: T) => void;
  fail: (reason: 'network' | 'declined') => void;
}

/** Сторона с QR-кодом. Возвращает функцию остановки. */
export function hostExchange<T>(tcp: Tcp, port: number, s: Session<T> & { confirm: () => Promise<boolean> }): () => void {
  let taken = false;
  let finished = false;
  const sockets = new Set<Sock>();
  const stop = () => {
    if (finished) return;
    finished = true;
    for (const x of sockets) x.destroy();
    server.close();
  };
  const server = tcp.createServer((socket) => {
    sockets.add(socket);
    let authorised = false;
    let gone = false;
    socket.on('close', () => { gone = true; });
    readLine(socket, async (line) => {
      if (finished || taken) return socket.destroy();
      let theirs: T;
      try { theirs = s.decode(line); } catch { return socket.destroy(); }
      taken = authorised = true;
      const agreed = await s.confirm();
      if (finished) return;
      if (!agreed) { stop(); return s.fail('declined'); }
      if (gone) { stop(); return s.fail('network'); }
      socket.write(s.message(), 'utf8', (err) => {
        if (err) { stop(); return s.fail('network'); }
        s.done(theirs);
        setTimeout(stop, 1500); // даём данным уйти до закрытия
      });
    }, () => { if (authorised && !finished) { stop(); s.fail('network'); } });
  });
  server.on('error', () => { if (!finished) { stop(); s.fail('network'); } });
  server.listen({ port, host: '0.0.0.0' });
  return stop;
}

/** Сторона, сканирующая QR. */
export function joinExchange<T>(tcp: Tcp, host: string, port: number, s: Session<T>, timeoutMs = 90000): () => void {
  let finished = false;
  const stop = () => {
    finished = true;
    clearTimeout(timer);
    socket.destroy();
  };
  const fail = () => { if (!finished) { stop(); s.fail('network'); } };
  const timer = setTimeout(fail, timeoutMs);
  const socket = tcp.createConnection({ host, port }, () => { if (!finished) socket.write(s.message()); });
  readLine(socket, (line) => {
    if (finished) return;
    let theirs: T;
    try { theirs = s.decode(line); } catch { return fail(); }
    stop();
    s.done(theirs);
  }, fail);
  return stop;
}
