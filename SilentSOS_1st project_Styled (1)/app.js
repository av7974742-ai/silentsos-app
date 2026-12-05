// SilentSOS Core Controller
let coords = { lat: 26.8467, lon: 80.9462 }; // Default initial coordinates
let mapInstance = null;
let mapMarker = null;
let speechRecognizer = null;
let isListening = false;

// Terminal Log Helper
function writeLog(text) {
  const logBox = document.getElementById('system-log');
  if (!logBox) return;
  const time = new Date().toLocaleTimeString('en-IN', { hour12: false });
  const row = document.createElement('div');
  row.className = 'log-entry';
  row.innerHTML = `<span class="time">[${time}]</span> ${text}`;
  logBox.appendChild(row);
  logBox.scrollTop = logBox.scrollHeight;
}

function clearLog() {
  const logBox = document.getElementById('system-log');
  if (logBox) logBox.innerHTML = '<div class="log-entry"><span class="time">[System]</span> Terminal cleared.</div>';
}

// 1. Emergency Contact Save / Load
function saveContact() {
  const input = document.getElementById('contact-number');
  const num = input.value.trim().replace(/\D/g, '');
  const badge = document.getElementById('contact-badge');

  if (num.length === 10) {
    const formatted = '91' + num;
    localStorage.setItem('emergency_contact', formatted);
    badge.innerText = `+${formatted}`;
    badge.classList.add('active');
    writeLog(`Recipient saved: +${formatted}`);
  } else {
    alert("Please enter a valid 10-digit mobile number.");
  }
}

function loadContact() {
  const saved = localStorage.getItem('emergency_contact');
  const input = document.getElementById('contact-number');
  const badge = document.getElementById('contact-badge');

  if (saved) {
    input.value = saved.startsWith('91') ? saved.substring(2) : saved;
    badge.innerText = `+${saved}`;
    badge.classList.add('active');
    writeLog(`Loaded recipient: +${saved}`);
  }
}

// 2. Leaflet Map Setup
function initMap(lat, lon) {
  if (mapInstance) return;
  mapInstance = L.map('map', { zoomControl: false }).setView([lat, lon], 15);

  L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
    maxZoom: 19
  }).addTo(mapInstance);

  mapMarker = L.marker([lat, lon]).addTo(mapInstance)
    .bindPopup('<b>SilentSOS Node</b><br>Device location locked.')
    .openPopup();
}

// 3. Geolocation API
function startLocationWatch() {
  if ("geolocation" in navigator) {
    navigator.geolocation.watchPosition(
      (pos) => {
        coords.lat = pos.coords.latitude;
        coords.lon = pos.coords.longitude;

        document.getElementById('coords-text').innerText = 
          `${coords.lat.toFixed(5)}, ${coords.lon.toFixed(5)}`;
        
        const status = document.getElementById('gps-status');
        status.innerText = "GPS Fixed (Live)";
        status.style.color = "#34d399";

        if (!mapInstance) {
          initMap(coords.lat, coords.lon);
        } else {
          mapMarker.setLatLng([coords.lat, coords.lon]);
          mapInstance.setView([coords.lat, coords.lon], 15);
        }
      },
      (err) => {
        document.getElementById('coords-text').innerText = "Permission denied / using baseline";
        document.getElementById('gps-status').innerText = "GPS Standby";
        initMap(coords.lat, coords.lon);
        writeLog("Warning: GPS access denied, using baseline coordinates.");
      },
      { enableHighAccuracy: true }
    );
  }
}

// 4. Battery Status API (Automated <= 3% Alert)
async function startBatteryWatch() {
  const numEl = document.getElementById('battery-status');
  const stateEl = document.getElementById('battery-state');
  const progressEl = document.getElementById('battery-progress');

  if ('getBattery' in navigator) {
    try {
      const b = await navigator.getBattery();

      function refreshBattery() {
        const pct = Math.round(b.level * 100);
        numEl.innerText = `${pct}%`;
        progressEl.style.width = `${pct}%`;
        stateEl.innerText = b.charging ? 'Charging' : 'Discharging';

        if (pct <= 20) {
          progressEl.style.backgroundColor = '#dc2626'; // Red
        } else if (pct <= 45) {
          progressEl.style.backgroundColor = '#f59e0b'; // Amber
        } else {
          progressEl.style.backgroundColor = '#10b981'; // Green
        }

        if (pct <= 3 && !b.charging) {
          dispatchSOS(`Battery critical at ${pct}% (Automatic power shutdown alert)`);
        }
      }

      refreshBattery();
      b.addEventListener('levelchange', refreshBattery);
      b.addEventListener('chargingchange', refreshBattery);
    } catch (e) {
      numEl.innerText = "N/A";
      stateEl.innerText = "Restricted";
    }
  } else {
    numEl.innerText = "N/A";
    stateEl.innerText = "Unsupported";
  }
}

// 5. Voice Guard Engine
function toggleVoiceGuard() {
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Speech) {
    alert("Speech recognition is only supported in Google Chrome (Desktop / Android).");
    return;
  }

  const btn = document.getElementById('mic-btn');
  const label = document.getElementById('mic-btn-label');
  const stateText = document.getElementById('voice-state-text');
  const hint = document.getElementById('voice-hint');

  if (isListening) {
    speechRecognizer.stop();
    isListening = false;
    btn.classList.remove('active');
    label.innerText = "Activate Voice Guard";
    stateText.innerText = "OFFLINE";
    stateText.style.color = "#ffffff";
    hint.innerText = "Click below to activate mic monitoring";
    writeLog("Voice Guard deactivated.");
    return;
  }

  speechRecognizer = new Speech();
  speechRecognizer.continuous = true;
  speechRecognizer.lang = 'en-US';

  speechRecognizer.onstart = () => {
    isListening = true;
    btn.classList.add('active');
    label.innerText = "Stop Voice Guard";
    stateText.innerText = "LISTENING";
    stateText.style.color = "#38bdf8";
    hint.innerText = "Actively scanning ambient audio for triggers...";
    writeLog("Voice Guard is now ACTIVE.");
  };

  speechRecognizer.onresult = (evt) => {
    const spoken = evt.results[evt.resultIndex][0].transcript.trim().toLowerCase();
    writeLog(`Heard: "${spoken}"`);

    if (spoken.includes("hello hello")) {
      dispatchSOS("Voice Keyword 'Hello Hello' - User in Distress");
    } else if (spoken.includes("no no")) {
      dispatchSOS("Voice Keyword 'No No' - Life Danger");
    } else if (spoken.includes("hi hi")) {
      dispatchSOS("Voice Keyword 'Hi Hi' - User Being Stalked");
    }
  };

  speechRecognizer.onerror = (e) => {
    writeLog(`Voice engine error: ${e.error}`);
  };

  speechRecognizer.start();
}

// 6. SOS Dispatcher
function dispatchSOS(reason) {
  const savedNum = localStorage.getItem('emergency_contact');
  writeLog(`ALERT TRIGGERED: ${reason}`);

  const gmapsLink = `https://maps.google.com/?q=${coords.lat},${coords.lon}`;
  const alertText = `🚨 SILENTSOS ALERT 🚨\nReason: ${reason}\nCoordinates: ${coords.lat}, ${coords.lon}\nLocation: ${gmapsLink}`;

  if (savedNum) {
    const waUrl = `https://wa.me/${savedNum}?text=${encodeURIComponent(alertText)}`;
    writeLog(`Dispatch Link: <a href="${waUrl}" target="_blank">Send WhatsApp Alert to +${savedNum}</a>`);
    playTone();
  } else {
    writeLog("Error: No emergency number saved in configuration.");
  }
}

// Web Audio API Beep Tone
function playTone() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 750;
    gain.gain.setValueAtTime(0.2, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.35);
  } catch (e) {}
}

window.onload = () => {
  loadContact();
  startLocationWatch();
  startBatteryWatch();
};
