// Sits between the emulator and the test server so a test can cut a connection
// at the worst moment: after the server has saved, before the phone hears back.
//
//   node proxy.mjs <listen port> <server port>
//   curl -X POST 'http://127.0.0.1:<listen port>/__fault/drop-next?path=/api/media'
//       the next non-GET request whose path starts with that prefix reaches the
//       server and is fully handled, but its answer is thrown away
//   curl 'http://127.0.0.1:<listen port>/__fault/status'
import http from "node:http";

const [listenPort, serverPort] = process.argv.slice(2).map(Number);
let dropNext = null;
const dropped = [];

http
  .createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://proxy");
    if (url.pathname === "/__fault/drop-next") {
      dropNext = url.searchParams.get("path");
      res.end(`armed for ${dropNext}\n`);
      return;
    }
    if (url.pathname === "/__fault/status") {
      res.setHeader("content-type", "application/json");
      res.end(`${JSON.stringify({ armedFor: dropNext, dropped })}\n`);
      return;
    }

    const drop = dropNext !== null && req.method !== "GET" && url.pathname.startsWith(dropNext);
    if (drop) dropNext = null;

    const upstream = http.request(
      { host: "127.0.0.1", port: serverPort, method: req.method, path: req.url, headers: req.headers },
      (answer) => {
        if (!drop) {
          res.writeHead(answer.statusCode ?? 502, answer.headers);
          answer.pipe(res);
          return;
        }
        answer.resume();
        answer.on("end", () => {
          dropped.push(`${req.method} ${url.pathname} (server answered ${answer.statusCode})`);
          req.socket.destroy();
        });
      },
    );
    upstream.on("error", () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    req.pipe(upstream);
  })
  .listen(listenPort, "127.0.0.1", () => console.log(`fault proxy on :${listenPort} -> :${serverPort}`));
