let pc, dataChannel, ws, roomPin;
let receivedBuffers = [];
const rtcConfig = { iceServers: [] }; // FULL OFFLINE
const statusLabel = document.getElementById("status");
const logDiv = document.getElementById("log");

function log(msg) {
  const div = document.createElement("div");
  div.textContent = msg;
  logDiv.appendChild(div);
  logDiv.scrollTop = logDiv.scrollHeight;
}

// ===== TAMPILKAN IP LAPTOP OTOMATIS =====
fetch('http://' + window.location.hostname + ':3002/ip')
  .then(r => r.json())
  .then(d => {
    const div = document.createElement("div");
    div.style.padding = "8px";
    div.style.background = "#e3f2fd";
    div.style.fontWeight = "bold";
    div.textContent = `📡 Open on phone: https://${d.ip}:8080`;
    document.body.prepend(div);
  })
  .catch(e => console.warn("IP fetch failed", e));

// Gunakan IP LAN yang diakses browser
const WS_URL = `ws://${window.location.hostname}:3001`;

// ===== Fungsi koneksi Signaling =====
function connectSignaling(pin, isCreator) {
  roomPin = pin;
  ws = new WebSocket(WS_URL);

  ws.onopen = async () => {
    log(`Connected to Signaling Server at ${WS_URL}, Room: ${roomPin}`);

    if (isCreator) {
      setupPeerConnection(true);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      ws.send(JSON.stringify({ type:"offer", roomPin, payload:offer }));
      log("Waiting for guest to join...");
    } else {
      ws.send(JSON.stringify({ type:"join", roomPin }));
      log("Searching room...");
    }
  };

  ws.onmessage = async (e) => {
    const { type, payload } = JSON.parse(e.data);
    if (!pc) setupPeerConnection(false);

    if (type === "offer") {
      log("Received Offer");
      await pc.setRemoteDescription(payload);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      ws.send(JSON.stringify({ type:"answer", roomPin, payload: answer }));
      log("Answer sent");
    } else if (type === "answer") {
      log("Received Answer, connection established!");
      await pc.setRemoteDescription(payload);
    } else if (type === "ice") {
      try { await pc.addIceCandidate(payload); } catch(e){ console.warn(e); }
    }
  };
}

// ===== PeerConnection & DataChannel =====
function setupPeerConnection(isCreator) {
  pc = new RTCPeerConnection(rtcConfig);

  pc.onicecandidate = e => {
    if (e.candidate && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type:"ice", roomPin, payload:e.candidate }));
    }
  };

  pc.onconnectionstatechange = () => {
    statusLabel.textContent = pc.connectionState.toUpperCase();
    if(pc.connectionState==="connected") {
      document.getElementById("message").disabled = false;
      document.getElementById("sendBtn").disabled = false;
      document.getElementById("imageInput").disabled = false;
    }
  };

  if(isCreator) {
    dataChannel = pc.createDataChannel("chat");
    setupChannel();
  } else {
    pc.ondatachannel = e => { dataChannel = e.channel; setupChannel(); };
  }
}

function setupChannel() {
  dataChannel.onopen = () => log("DataChannel ready!");
  dataChannel.onmessage = e => {
    if(typeof e.data === "string") {
      try{
        const msg = JSON.parse(e.data);
        if(msg.type==="chat") log(`Partner: ${msg.text}`);
        else if(msg.type==="image-start") receivedBuffers=[];
        else if(msg.type==="image-end"){
          const blob = new Blob(receivedBuffers);
          const img = document.createElement("img");
          img.src = URL.createObjectURL(blob);
          document.getElementById("images").appendChild(img);
        }
      } catch(e){}
    } else {
      receivedBuffers.push(e.data);
    }
  };
}

// ===== BUTTONS =====
document.getElementById("createBtn").onclick = () => {
  const pin = document.getElementById("roomPin").value || Math.floor(Math.random()*10000).toString().padStart(4,'0');
  document.getElementById("roomPin").value = pin;
  connectSignaling(pin,true);
};

document.getElementById("joinBtn").onclick = () => {
  const pin = document.getElementById("roomPin").value;
  if(!pin) return alert("Enter PIN!");
  connectSignaling(pin,false);
};

document.getElementById("sendBtn").onclick = () => {
  const text = document.getElementById("message").value;
  if(!text) return;
  dataChannel.send(JSON.stringify({type:"chat", text}));
  log(`Me: ${text}`);
  document.getElementById("message").value="";
};

document.getElementById("imageInput").onchange = async e => {
  const file = e.target.files[0];
  if(!file) return;
  const buffer = await file.arrayBuffer();
  const chunkSize = 16000;
  const totalChunks = Math.ceil(buffer.byteLength / chunkSize);

  dataChannel.send(JSON.stringify({ type:"image-start", chunks:totalChunks }));
  for(let i=0; i<totalChunks; i++){
    const chunk = buffer.slice(i*chunkSize, (i+1)*chunkSize);
    dataChannel.send(chunk);
  }
  dataChannel.send(JSON.stringify({ type:"image-end" }));
  log("📤 Image sent");
};

// ===== REGISTER SERVICE WORKER =====
if('serviceWorker' in navigator){
  navigator.serviceWorker.register('./sw.js').then(() => log("Service Worker registered"));
}
