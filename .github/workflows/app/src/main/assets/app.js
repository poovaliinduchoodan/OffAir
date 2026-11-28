const ZEPIX_BASE = "https://raw.githubusercontent.com/Haroon07-sys/zepix/main/data/";
const IPTV_ORG_BASE = "https://iptv-org.github.io/iptv/countries/";
const COUNTRIES = [
  ["in","India"],["us","United States"],["gb","United Kingdom"],["ca","Canada"],["au","Australia"],
  ["ae","UAE"],["ar","Argentina"],["at","Austria"],["br","Brazil"],["de","Germany"],
  ["es","Spain"],["fr","France"],["it","Italy"],["jp","Japan"],["kr","South Korea"],
  ["mx","Mexico"],["my","Malaysia"],["nl","Netherlands"],["nz","New Zealand"],["pk","Pakistan"],
  ["pt","Portugal"],["ro","Romania"],["ru","Russia"],["sa","Saudi Arabia"],["se","Sweden"],
  ["sg","Singapore"],["tr","Turkey"],["ua","Ukraine"]
];

let allChannels = [], visibleList = [], activeTab = "favs", activeCat = "All";
let currentHls = null, activeChannel = null, activeIdx = -1, activeStreams = [], streamIdx = 0;
let hudTimer = null, unlockTimer = null, sleepTimer = null, sleepMins = 0, isFill = false, isLocked = false;
let hlsLevels = [], currentLevelIdx = -1;

let favs = JSON.parse(localStorage.getItem("offair_favs") || "[]");
let recents = JSON.parse(localStorage.getItem("offair_recent") || "[]");
let customSources = JSON.parse(localStorage.getItem("offair_custom_sources") || "[]");
let customChannels = JSON.parse(localStorage.getItem("offair_custom_channels") || "[]");

const countrySel = document.getElementById("countrySelect");
function populateSources() {
  countrySel.innerHTML = "";
  if (customChannels.length) {
    const o = document.createElement("option");
    o.value = "custom:direct"; o.textContent = "⭐ My Custom Links";
    countrySel.appendChild(o);
  }
  customSources.forEach((src, i) => {
    const o = document.createElement("option");
    o.value = "custom:" + i; o.textContent = "📁 " + src.name;
    countrySel.appendChild(o);
  });
  COUNTRIES.forEach(([code, name]) => {
    const o = document.createElement("option");
    o.value = code; o.textContent = name;
    countrySel.appendChild(o);
  });
  const saved = localStorage.getItem("offair_country") || "in";
  countrySel.value = [...countrySel.options].some(o => o.value === saved) ? saved : "in";
}

countrySel.onchange = () => {
  localStorage.setItem("offair_country", countrySel.value);
  if (activeTab !== "browse") switchTab("browse");
  loadSource(countrySel.value);
};
document.getElementById("search").oninput = render;

function parseM3U(text) {
  const lines = text.split(/\r?\n/);
  const list = [];
  let cur = null;
  for (const raw of lines) {
    const line = raw.trim();
    if (line.startsWith("#EXTINF:")) {
      const logo = (line.match(/tvg-logo="([^"]*)"/) || [])[1] || "";
      const cat = (line.match(/group-title="([^"]*)"/) || [])[1] || "General";
      const name = line.slice(line.lastIndexOf(",") + 1).trim() || "Unknown";
      const q = (name.match(/\((1080p|720p|576p|480p|360p)\)/i) || [])[1] || "";
      cur = { n: name.replace(/\s*\([^)]*\)/g, "").trim(), c: cat.split(";")[0] || "General", l: logo, q, s: [] };
    } else if (cur && line && !line.startsWith("#")) {
      cur.s.push(line);
      list.push(cur);
      cur = null;
    }
  }
  return list;
}

async function loadSource(val) {
  allChannels = [];
  if (activeTab === "browse") {
    document.getElementById("grid").innerHTML = "";
    document.getElementById("status").textContent = "Loading channels...";
  }
  try {
    if (val === "custom:direct") {
      allChannels = [...customChannels];
    } else if (val.startsWith("custom:")) {
      const src = customSources[parseInt(val.split(":")[1], 10)];
      if (src.rawText) allChannels = parseM3U(src.rawText);
      else {
        const res = await fetch(src.url);
        if (res.ok) allChannels = parseM3U(await res.text());
      }
    } else {
      const m3uRes = await fetch(IPTV_ORG_BASE + val + ".m3u");
      if (m3uRes.ok) allChannels = parseM3U(await m3uRes.text());
      if (!allChannels.length) {
        const zRes = await fetch(ZEPIX_BASE + val + ".json");
        if (zRes.ok) allChannels = await zRes.json();
      }
    }
    activeCat = "All";
    buildCategories();
    render();
  } catch (e) {
    if (activeTab === "browse") document.getElementById("status").textContent = "Could not load playlist.";
  }
}

function buildCategories() {
  const bar = document.getElementById("catBar");
  if (activeTab !== "browse") { bar.style.display = "none"; return; }
  bar.style.display = "flex";
  const cats = ["All", ...new Set(allChannels.map(c => c.c).filter(Boolean))];
  bar.innerHTML = "";
  cats.forEach(cat => {
    const b = document.createElement("button");
    b.className = "pill" + (cat === activeCat ? " active" : "");
    b.textContent = cat;
    b.onclick = () => { activeCat = cat; buildCategories(); render(); };
    bar.appendChild(b);
  });
}

function switchTab(tab) {
  activeTab = tab;
  document.querySelectorAll(".nav-item").forEach(el => el.classList.toggle("active", el.dataset.tab === tab));
  buildCategories();
  render();
}

function isFav(ch) { return favs.some(f => f.s[0] === ch.s[0]); }
function toggleFav(ch, e) {
  if (e) e.stopPropagation();
  if (isFav(ch)) favs = favs.filter(f => f.s[0] !== ch.s[0]);
  else favs.unshift(ch);
  localStorage.setItem("offair_favs", JSON.stringify(favs));
  render();
  updateHudFav();
}
function addRecent(ch) {
  recents = recents.filter(r => r.s[0] !== ch.s[0]);
  recents.unshift(ch);
  recents = recents.slice(0, 20);
  localStorage.setItem("offair_recent", JSON.stringify(recents));
}

function render() {
  const q = document.getElementById("search").value.trim().toLowerCase();
  const source = activeTab === "favs" ? favs : activeTab === "recent" ? recents : allChannels;
  document.getElementById("viewTitle").textContent =
    activeTab === "favs" ? "Saved Favorites" : activeTab === "recent" ? "Recently Watched" : "Live Channels";

  visibleList = source.filter(ch => {
    const matchCat = activeTab !== "browse" || activeCat === "All" || ch.c === activeCat;
    const matchQ = !q || (ch.n || "").toLowerCase().includes(q);
    return matchCat && matchQ && ch.s && ch.s.length;
  });

  document.getElementById("viewCount").textContent = visibleList.length ? `${visibleList.length} channels` : "";
  const grid = document.getElementById("grid");
  const status = document.getElementById("status");
  grid.innerHTML = "";

  if (!visibleList.length) {
    if (activeTab === "favs") {
      status.innerHTML = `No favorites yet.<br>Tap ♥ on any channel to pin it here.<br><button class="cta-btn" onclick="switchTab('browse')">Browse All Channels</button>`;
    } else if (activeTab === "recent") {
      status.textContent = "Channels you watch will appear here.";
    } else {
      status.textContent = "No channels found.";
    }
    return;
  }
  status.textContent = "";

  visibleList.slice(0, 300).forEach((ch, idx) => {
    const card = document.createElement("div");
    card.className = "card";
    const logo = ch.l || (ch.l2 && ch.l2[0]) || "";
    const saved = isFav(ch);
    card.innerHTML = `
      <button class="fav-btn ${saved ? "saved" : ""}">${saved ? "♥" : "♡"}</button>
      <div class="logo-wrap">${logo ? `<img src="${logo}" loading="lazy" onerror="this.style.display='none'">` : `<span style="font-size:24px">📺</span>`}</div>
      <div class="name">${ch.n}</div>
      <div class="meta"><span>${ch.c || "TV"}</span>${ch.q ? `<span class="badge">${ch.q}</span>` : ""}</div>
    `;
    card.querySelector(".fav-btn").onclick = (e) => toggleFav(ch, e);
    card.onclick = () => openPlayer(idx);
    grid.appendChild(card);
  });
}

function openAddModal() { document.getElementById("addModal").classList.add("open"); }
function closeAddModal() { document.getElementById("addModal").classList.remove("open"); }

function addCustomUrl() {
  const name = document.getElementById("customName").value.trim() || "Custom Stream";
  let url = document.getElementById("customUrl").value.trim();
  if (!url) return;
  if (url.includes("github.com") && url.includes("/blob/")) {
    url = url.replace("github.com", "raw.githubusercontent.com").replace("/blob/", "/");
  }
  if (url.toLowerCase().endsWith(".m3u") || url.toLowerCase().includes("playlist")) {
    customSources.unshift({ name, url });
    localStorage.setItem("offair_custom_sources", JSON.stringify(customSources));
    populateSources();
    countrySel.value = "custom:0";
  } else {
    customChannels.unshift({ n: name, c: "Custom", l: "", q: "Live", s: [url] });
    localStorage.setItem("offair_custom_channels", JSON.stringify(customChannels));
    populateSources();
    countrySel.value = "custom:direct";
  }
  document.getElementById("customName").value = "";
  document.getElementById("customUrl").value = "";
  closeAddModal();
  switchTab("browse");
  loadSource(countrySel.value);
}

function importLocalFile(input) {
  const file = input.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const name = document.getElementById("customName").value.trim() || file.name.replace(/\.(m3u8?|txt)$/i, "");
    customSources.unshift({ name, rawText: reader.result });
    localStorage.setItem("offair_custom_sources", JSON.stringify(customSources));
    populateSources();
    countrySel.value = "custom:0";
    closeAddModal();
    switchTab("browse");
    loadSource("custom:0");
  };
  reader.readAsText(file);
  input.value = "";
}

function openPlayer(idx) {
  activeIdx = idx;
  activeChannel = visibleList[idx];
  if (!activeChannel) return;
  addRecent(activeChannel);
  activeStreams = activeChannel.s;
  streamIdx = 0;
  setLock(false);
  document.getElementById("hudTitle").textContent = activeChannel.n;
  document.getElementById("switchStreamBtn").style.display = activeStreams.length > 1 ? "block" : "none";
  updateHudFav();
  document.getElementById("playerOverlay").classList.add("open");
  if (window.AndroidBridge) window.AndroidBridge.enterFullscreen();
  playStream(activeStreams[0]);
  showHud();
}

function playStream(url) {
  const video = document.getElementById("video");
  const spinner = document.getElementById("spinner");
  const qualBtn = document.getElementById("qualBtn");
  qualBtn.style.display = "none";
  hlsLevels = [];
  spinner.classList.add("show");
  video.onplaying = () => spinner.classList.remove("show");
  video.onwaiting = () => spinner.classList.add("show");
  if (currentHls) { currentHls.destroy(); currentHls = null; }

  if (Hls.isSupported() && url.includes(".m3u8")) {
    currentHls = new Hls({ enableWorker: true, capLevelToPlayerSize: false });
    currentHls.loadSource(url);
    currentHls.attachMedia(video);
    currentHls.on(Hls.Events.MANIFEST_PARSED, (_, data) => {
      hlsLevels = data.levels || [];
      if (hlsLevels.length > 1) {
        currentLevelIdx = hlsLevels.length - 1;
        currentHls.currentLevel = currentLevelIdx;
        qualBtn.textContent = (hlsLevels[currentLevelIdx].height || "Max") + "p";
        qualBtn.style.display = "block";
      }
      video.play().catch(()=>{});
    });
  } else {
    video.src = url;
    video.play().catch(()=>{});
  }
}

function cycleQuality() {
  if (!currentHls || hlsLevels.length < 2) return;
  currentLevelIdx = currentLevelIdx <= 0 ? -1 : currentLevelIdx - 1;
  if (currentLevelIdx === -1) {
    currentHls.currentLevel = -1;
    document.getElementById("qualBtn").textContent = "Auto";
    currentLevelIdx = hlsLevels.length;
  } else {
    currentHls.currentLevel = currentLevelIdx;
    document.getElementById("qualBtn").textContent = (hlsLevels[currentLevelIdx].height || "HD") + "p";
  }
  showHud();
}

function zap(dir) {
  if (!visibleList.length) return;
  openPlayer((activeIdx + dir + visibleList.length) % visibleList.length);
}
function nextStream() {
  streamIdx = (streamIdx + 1) % activeStreams.length;
  playStream(activeStreams[streamIdx]);
  showHud();
}
function toggleFit() {
  isFill = !isFill;
  document.getElementById("video").classList.toggle("fill", isFill);
  document.getElementById("fitBtn").textContent = isFill ? "Fill" : "Fit";
  showHud();
}
function updateHudFav() {
  if (!activeChannel) return;
  const btn = document.getElementById("hudFavBtn");
  const saved = isFav(activeChannel);
  btn.textContent = saved ? "♥" : "♡";
  btn.classList.toggle("active", saved);
}
function toggleCurrentFav() { if (activeChannel) toggleFav(activeChannel); showHud(); }

function cycleSleep() {
  const opts = [0, 15, 30, 60];
  sleepMins = opts[(opts.indexOf(sleepMins) + 1) % opts.length];
  clearTimeout(sleepTimer);
  const btn = document.getElementById("sleepBtn");
  btn.textContent = sleepMins ? `⏱ ${sleepMins}m` : "⏱ Off";
  btn.classList.toggle("active", sleepMins > 0);
  if (sleepMins > 0) sleepTimer = setTimeout(() => closePlayer(), sleepMins * 60000);
  showHud();
}

function setLock(state) {
  isLocked = state;
  document.getElementById("lockShield").classList.toggle("active", state);
  if (state) {
    document.getElementById("hud").classList.add("hidden");
    revealUnlock();
  } else {
    document.getElementById("unlockBtn").classList.remove("visible");
    showHud();
  }
}
function revealUnlock() {
  const btn = document.getElementById("unlockBtn");
  btn.classList.add("visible");
  clearTimeout(unlockTimer);
  unlockTimer = setTimeout(() => btn.classList.remove("visible"), 2500);
}

window.closePlayer = function() {
  if (isLocked) { revealUnlock(); return; }
  const video = document.getElementById("video");
  if (currentHls) { currentHls.destroy(); currentHls = null; }
  video.pause(); video.removeAttribute("src"); video.load();
  document.getElementById("spinner").classList.remove("show");
  document.getElementById("playerOverlay").classList.remove("open");
  if (window.AndroidBridge) window.AndroidBridge.exitFullscreen();
  render();
};

function showHud() {
  if (isLocked) return;
  const hud = document.getElementById("hud");
  hud.classList.remove("hidden");
  clearTimeout(hudTimer);
  hudTimer = setTimeout(() => hud.classList.add("hidden"), 3500);
}
document.getElementById("playerOverlay").onclick = (e) => {
  if (!isLocked && e.target.tagName !== "BUTTON") showHud();
};

populateSources();
loadSource(countrySel.value);
render();
    
