// A stand-in for the speech service, for trying voice notes on the emulator without a graphics card.
//   node fake-speech.mjs <port>
// Answers every transcription request, after a short pause, with a fixed sentence.
import { createServer } from "node:http";

const port = Number(process.argv[2] ?? 8794);
let count = 0;

createServer((req, res) => {
  req.resume();
  req.on("end", () => {
    if (req.method === "POST" && req.url === "/v1/audio/transcriptions") {
      count += 1;
      const text = `Test transcript number ${count}. Dinner at Joe's with Grandma.`;
      setTimeout(() => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ text })), 4000);
      return;
    }
    res.writeHead(404).end();
  });
}).listen(port, "127.0.0.1", () => console.log(`fake speech service on http://127.0.0.1:${port}`));
