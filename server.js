const os = require("os");
const WebSocket = require("ws");
const http = require("http");

// ===== Fungsi ambil IP LAN =====
function getLocalIP() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === "IPv4" && !net.internal) {
        return net.address;
      }
    }
  }
  return "localhost";
}

const ip = getLocalIP();

// ===== HTTP server kecil untuk menampilkan IP =====
const httpServer = http.createServer((req, res) => {
  if (req.url === "/ip") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ip }));
  } else {
    res.writeHead(404);
    res.end();
  }
});

httpServer.listen(3002, () => {
  console.log(`HTTP server for IP info running at http://${ip}:3002/ip`);
});

// ===== WebSocket Signaling Server =====
const wss = new WebSocket.Server({ port:3001 });
console.log(`Signaling Server running on ws://${ip}:3001`);

let rooms = {}; // { roomPin:{offer, candidates:[] } }

wss.on("connection", ws => {
  ws.roomPin = null;

  ws.on("message", msg => {
    let data;
    try { data = JSON.parse(msg); } catch(e) { return; }
    const { type, roomPin, payload } = data;

    if (type === "join") { 
      ws.roomPin = roomPin;
      const room = rooms[roomPin];
      if (room && room.offer) {
        ws.send(JSON.stringify({ type:"offer", payload: room.offer }));
        room.candidates.forEach(cand => ws.send(JSON.stringify({ type:"ice", payload:cand })));
      }
      return;
    }

    if (type === "offer") { 
      ws.roomPin = roomPin;
      rooms[roomPin] = { offer: payload, candidates: [] };
      broadcast(ws, roomPin, { type, payload });
    }
    if (type === "answer") broadcast(ws, roomPin, { type, payload });
    if (type === "ice") { 
      if (rooms[roomPin]) rooms[roomPin].candidates.push(payload);
      broadcast(ws, roomPin, { type, payload });
    }
  });
});

function broadcast(sender, roomPin, data){
  wss.clients.forEach(c => {
    if (c !== sender && c.readyState === WebSocket.OPEN && c.roomPin === roomPin) {
      c.send(JSON.stringify(data));
    }
  });
}
