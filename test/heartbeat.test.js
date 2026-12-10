/**
 * The keepalive in src/heartbeat.js: a client that answers pings (as every
 * browser does) stays connected through silence, and one that stops answering
 * is terminated.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { WebSocketServer, WebSocket } from "ws";

import { startHeartbeat } from "../src/heartbeat.js";

const INTERVAL_MS = 50;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withServer(fn) {
  const wss = new WebSocketServer({ port: 0, host: "127.0.0.1" });
  await new Promise((resolve) => wss.once("listening", resolve));
  const terminated = [];
  const stop = startHeartbeat(wss, { intervalMs: INTERVAL_MS, onTerminate: (ws) => terminated.push(ws) });
  try {
    await fn({ wss, url: "ws://127.0.0.1:" + wss.address().port, terminated });
  } finally {
    stop();
    for (const ws of wss.clients) ws.terminate();
    await new Promise((resolve) => wss.close(resolve));
  }
}

function connect(url, options) {
  const ws = new WebSocket(url, options);
  return new Promise((resolve, reject) => {
    ws.once("open", () => resolve(ws));
    ws.once("error", reject);
  });
}

test("a client that answers pings stays connected and is pinged repeatedly", async () => {
  await withServer(async ({ url, terminated }) => {
    const client = await connect(url);
    let pings = 0;
    client.on("ping", () => pings++);
    await sleep(INTERVAL_MS * 6);
    assert.equal(client.readyState, WebSocket.OPEN);
    assert.ok(pings >= 3, "expected at least 3 pings, got " + pings);
    assert.equal(terminated.length, 0);
    client.close();
  });
});

test("a client that stops answering pings is terminated", async () => {
  await withServer(async ({ url, terminated }) => {
    const client = await connect(url, { autoPong: false });
    const closed = new Promise((resolve) => client.once("close", (code) => resolve(code)));
    const code = await Promise.race([closed, sleep(INTERVAL_MS * 10).then(() => "still open")]);
    assert.equal(code, 1006, "terminate() closes without a close frame");
    assert.equal(terminated.length, 1);
  });
});

test("stopping the heartbeat stops the pings", async () => {
  const wss = new WebSocketServer({ port: 0, host: "127.0.0.1" });
  await new Promise((resolve) => wss.once("listening", resolve));
  const stop = startHeartbeat(wss, { intervalMs: INTERVAL_MS });
  const client = await connect("ws://127.0.0.1:" + wss.address().port);
  stop();
  let pings = 0;
  client.on("ping", () => pings++);
  await sleep(INTERVAL_MS * 4);
  assert.equal(pings, 0);
  client.terminate();
  await new Promise((resolve) => wss.close(resolve));
});
