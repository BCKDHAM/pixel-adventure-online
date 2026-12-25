const http = require("http");
const fs = require("fs");
const path = require("path");
const WebSocket = require("ws");

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, "public");
const rooms = new Map();

const server = http.createServer((req, res) => {
  const urlPath = req.url === "/" ? "/index.html" : decodeURIComponent(req.url.split("?")[0]);
  const file = path.join(PUBLIC, urlPath);
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end("Forbidden"); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end("Not found"); }
    const ext = path.extname(file);
    const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css" };
    res.writeHead(200, { "Content-Type": types[ext] || "application/octet-stream" });
    res.end(data);
  });
});

const wss = new WebSocket.Server({ server });
const safe = (s, n) => String(s || "").replace(/[<>]/g, "").trim().slice(0, n);
function send(ws, data) { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data)); }
function broadcast(room, data, except) {
  for (const p of room.players.values()) if (p.ws !== except) send(p.ws, data);
}
function snapshot(room) {
  return [...room.players.values()].map(({ id, name, job, x, y }) => ({ id, name, job, x, y }));
}

wss.on("connection", ws => {
  ws.on("message", raw => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    if (msg.type === "join") {
      const code = safe(msg.code, 8).toUpperCase();
      const name = safe(msg.name, 12) || "冒険者";
      const job = ["warrior", "mage", "archer"].includes(msg.job) ? msg.job : "warrior";
      if (!/^[A-Z0-9]{4,8}$/.test(code)) return send(ws, { type: "error", message: "部屋コードは4〜8文字で入力してね。" });
      let room = rooms.get(code);
      if (!room) { room = { players: new Map() }; rooms.set(code, room); }
      if (room.players.size >= 12) return send(ws, { type: "error", message: "この部屋は満員だよ（最大12人）。" });
      const id = Math.random().toString(36).slice(2, 10);
      const player = { id, ws, name, job, x: 7 + Math.floor(Math.random()*3), y: 5 + Math.floor(Math.random()*3) };
      ws.player = { code, id };
      room.players.set(id, player);
      send(ws, { type: "joined", id, code, players: snapshot(room) });
      broadcast(room, { type: "players", players: snapshot(room) }, ws);
      broadcast(room, { type: "chat", name: "システム", text: `${name} が参加しました。` });
      return;
    }
    if (!ws.player) return;
    const { code, id } = ws.player;
    const room = rooms.get(code);
    const player = room && room.players.get(id);
    if (!player) return;
    if (msg.type === "move") {
      const dx = Math.max(-1, Math.min(1, Number(msg.dx) || 0));
      const dy = Math.max(-1, Math.min(1, Number(msg.dy) || 0));
      if (Math.abs(dx) + Math.abs(dy) !== 1) return;
      player.x = Math.max(1, Math.min(18, player.x + dx));
      player.y = Math.max(1, Math.min(10, player.y + dy));
      broadcast(room, { type: "players", players: snapshot(room) });
    } else if (msg.type === "chat") {
      const text = safe(msg.text, 100);
      if (text) broadcast(room, { type: "chat", name: player.name, text });
    }
  });
  ws.on("close", () => {
    if (!ws.player) return;
    const { code, id } = ws.player;
    const room = rooms.get(code);
    if (!room) return;
    const p = room.players.get(id);
    room.players.delete(id);
    if (p) broadcast(room, { type: "chat", name: "システム", text: `${p.name} が退出しました。` });
    broadcast(room, { type: "players", players: snapshot(room) });
    if (!room.players.size) rooms.delete(code);
  });
});

server.listen(PORT, () => console.log(`Pixel Adventure Online listening on ${PORT}`));
