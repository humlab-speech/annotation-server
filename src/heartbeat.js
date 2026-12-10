/**
 * WebSocket keepalive.
 *
 * Artic sends nothing while a user annotates, and the EMU-webApp protocol has
 * no keepalive of its own, so a connection can be silent for many minutes.
 * Proxies and load balancers in front of VISP (host nginx, a university load
 * balancer) drop connections that are silent for longer than their idle
 * timeout, often 60 s, and Artic then loses its connection mid-work.
 *
 * Every interval this sends a ping to each client. Browsers answer pings with
 * a pong on their own (no client code involved), so the connection carries
 * traffic in both directions and stays open through any idle timeout longer
 * than the interval. A client that has not answered the previous ping by the
 * next one is gone (network change, laptop asleep, proxy dropped it without
 * telling us) and is terminated, which frees its socket.
 */

export const HEARTBEAT_INTERVAL_MS = 25 * 1000;

/**
 * Starts pinging every client of `wss`. Returns a function that stops it.
 *
 * @param wss a ws WebSocketServer
 * @param options.intervalMs how often to ping (tests)
 * @param options.onTerminate called with each client terminated for not answering
 */
export function startHeartbeat(wss, { intervalMs = HEARTBEAT_INTERVAL_MS, onTerminate = () => {} } = {}) {
  const markAlive = function () { this.isAlive = true; };

  const onConnection = (ws) => {
    ws.isAlive = true;
    ws.on('pong', markAlive);
  };
  wss.on('connection', onConnection);

  const timer = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.isAlive === false) {
        onTerminate(ws);
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      try {
        ws.ping();
      } catch {
        //the socket is closing; its 'close' removes it from wss.clients
      }
    }
  }, intervalMs);
  //never the reason the process stays up
  timer.unref();

  const stop = () => {
    clearInterval(timer);
    wss.off('connection', onConnection);
  };
  wss.on('close', stop);
  return stop;
}
