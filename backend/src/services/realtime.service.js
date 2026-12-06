const { EventEmitter } = require('node:events');
const logger = require('../utils/logger');

/**
 * Live updates over Server-Sent Events.
 *
 * Every change that other screens must see (bed counts, booking and emergency status, new
 * notifications) is published here after it is saved. Each open app connection listens on:
 *   user:<id>         its own bookings, emergencies and notifications
 *   hospital:<id>     (staff only) requests and admissions at their hospital
 *   beds              bed availability at every hospital (small payloads, shown in lists)
 *
 * The bus is in-process, so run a single API instance, or put a shared broker
 * (Redis pub/sub, Supabase Realtime) behind publish() when scaling out.
 */
const bus = new EventEmitter();
bus.setMaxListeners(0);

const HEARTBEAT_MS = 25_000;
let connections = 0;

function publish(channel, type, data) {
  bus.emit(channel, { type, data, at: new Date().toISOString() });
}

const toUser = (userId, type, data) => publish(`user:${userId}`, type, data);
const toHospital = (hospitalId, type, data) => publish(`hospital:${hospitalId}`, type, data);
const toEveryone = (type, data) => publish('beds', type, data);

/** GET /events - keeps the response open and writes events as they happen. */
function stream(req, res, channels) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    // Stops nginx-style proxies from buffering the stream
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 5000\n\n');

  const send = (event) => {
    res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  };
  for (const channel of channels) bus.on(channel, send);
  send({ type: 'ready', data: { channels: channels.map((c) => c.split(':')[0]) }, at: new Date().toISOString() });

  const heartbeat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_MS);
  connections += 1;

  req.on('close', () => {
    clearInterval(heartbeat);
    for (const channel of channels) bus.off(channel, send);
    connections -= 1;
  });
}

function stats() {
  return { connections };
}

bus.on('error', (err) => logger.error('Realtime bus error', { error: err.message }));

module.exports = { publish, toUser, toHospital, toEveryone, stream, stats };
