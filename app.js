"use strict";

/* ==================================================================
   Helper & elemen
   ================================================================== */
const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const video = $("video");
const output = $("output");
const outCtx = output.getContext("2d");

let shots = [];   // foto mentah (canvas) hasil jepretan
let busy = false; // true selama sesi pemotretan berjalan

/* ==================================================================
   1. Efek (filter)
   ================================================================== */
const DEFAULT_FX = { b: 100, c: 100, s: 100, h: 0, bl: 0, g: 0, se: 0, vg: 0 };

// [kunci, label, min, max, satuan]
const FX_SLIDERS = [
  ["b",  "Kecerahan",   50, 170, "%"],
  ["c",  "Kontras",     50, 170, "%"],
  ["s",  "Saturasi",     0, 250, "%"],
  ["h",  "Warna (hue)",  0, 360, "°"],
  ["bl", "Blur",         0,   6, "px"],
  ["g",  "Hitam putih",  0, 100, "%"],
  ["se", "Sepia",        0, 100, "%"],
  ["vg", "Vignette",     0, 100, "%"],
];

const FX_PRESETS = {
  "Normal": {},
  "Hitam Putih": { g: 100, c: 112 },
  "Sepia": { se: 85, c: 105 },
  "Vintage": { se: 45, c: 90, b: 105, s: 80, vg: 45 },
  "Dingin": { h: 185, s: 90, b: 105 },
  "Hangat": { se: 30, s: 130, b: 108 },
  "Vivid": { s: 200, c: 118 },
  "Lembut": { bl: 1, b: 112, c: 90 },
  "Dramatis": { c: 150, b: 90, s: 120, vg: 60 },
  "Neon": { h: 290, s: 220, c: 120 },
};

let fx = { ...DEFAULT_FX };

/** String CSS filter dari nilai efek saat ini. */
function filterString() {
  return (
    `brightness(${fx.b}%) contrast(${fx.c}%) saturate(${fx.s}%) ` +
    `hue-rotate(${fx.h}deg) blur(${fx.bl}px) grayscale(${fx.g}%) sepia(${fx.se}%)`
  );
}

/** Terapkan efek ke pratinjau kamera dan sinkronkan slider. */
function applyFx() {
  for (const [key, , , , unit] of FX_SLIDERS) {
    const input = $("fx_" + key);
    input.value = fx[key];
    input.nextElementSibling.textContent = fx[key] + unit;
  }

  video.style.filter = filterString();
  $("vignette").style.background = fx.vg
    ? `radial-gradient(ellipse at center, transparent 45%, rgba(0, 0, 0, ${(fx.vg / 100) * 0.9}) 100%)`
    : "none";
}

function buildFxControls() {
  // Slider efek
  for (const [key, label, min, max] of FX_SLIDERS) {
    const row = document.createElement("div");
    row.className = "slider";
    row.innerHTML =
      `<span>${label}</span>` +
      `<input type="range" id="fx_${key}" min="${min}" max="${max}">` +
      `<output></output>`;

    row.querySelector("input").oninput = (e) => {
      fx[key] = Number(e.target.value);
      applyFx();
    };
    $("sliders").appendChild(row);
  }

  // Tombol preset
  const box = $("presets");
  Object.entries(FX_PRESETS).forEach(([name, values], index) => {
    const btn = document.createElement("button");
    btn.textContent = name;
    btn.onclick = () => {
      fx = { ...DEFAULT_FX, ...values };
      applyFx();
      for (const other of box.children) other.classList.toggle("on", other === btn);
    };
    if (index === 0) btn.classList.add("on");
    box.appendChild(btn);
  });

  applyFx();
}

/* ==================================================================
   2. Kamera
   ================================================================== */
function applyMirror() {
  video.style.transform = $("mirror").checked ? "scaleX(-1)" : "none";
}

async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    $("camMessage").textContent = "Browser ini tidak mendukung kamera.";
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 960 } },
      audio: false,
    });
    video.srcObject = stream;
    await video.play();
    $("camMessage").hidden = true;
    $("shootBtn").disabled = false;
  } catch {
    $("camMessage").innerHTML =
      "Kamera tidak bisa diakses.<br>Izinkan akses kamera di browser, lalu muat ulang halaman.";
  }
}

/* ==================================================================
   3. Pemotretan
   ================================================================== */

/** Ambil satu frame dari video, lengkap dengan efek & mirror. */
function captureFrame() {
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const ctx = canvas.getContext("2d");

  ctx.filter = filterString();
  if ($("mirror").checked) {
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(video, 0, 0);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.filter = "none";

  if (fx.vg) {
    const { width: w, height: h } = canvas;
    const grad = ctx.createRadialGradient(
      w / 2, h / 2, Math.min(w, h) * 0.3,
      w / 2, h / 2, Math.max(w, h) * 0.65
    );
    grad.addColorStop(0, "rgba(0, 0, 0, 0)");
    grad.addColorStop(1, `rgba(0, 0, 0, ${(fx.vg / 100) * 0.9})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }
  return canvas;
}

async function flash() {
  const el = $("flash");
  el.style.transition = "none";
  el.style.opacity = 0.9;
  await sleep(40);
  el.style.transition = "opacity 0.35s";
  el.style.opacity = 0;
}

async function startSession() {
  if (busy) return;
  busy = true;
  shots = [];
  setButtons({ shoot: false, download: false, retake: false });

  const total = Number($("shotCount").value);
  const seconds = Number($("timer").value);

  for (let i = 0; i < total; i++) {
    for (let s = seconds; s > 0; s--) {
      $("countdown").textContent = s;
      await sleep(1000);
    }
    $("countdown").textContent = "";

    shots.push(captureFrame());
    await flash();
    renderResult();
    await sleep(600);
  }

  busy = false;
  setButtons({ shoot: true, download: true, retake: true });
}

function setButtons({ shoot, download, retake }) {
  $("shootBtn").disabled = !shoot;
  $("downloadBtn").disabled = !download;
  $("retakeBtn").disabled = !retake;
}

function retake() {
  shots = [];
  output.hidden = true;
  $("emptyHint").hidden = false;
  setButtons({ shoot: true, download: false, retake: false });
}

/* ==================================================================
   4. Susun hasil (bezel, tata letak, teks)
   ================================================================== */

/** Buat path persegi (rounded bila didukung) pada ctx. */
function rectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

/** Gambar img memenuhi kotak (crop tengah) dengan sudut membulat. */
function drawCover(ctx, img, x, y, w, h, r) {
  ctx.save();
  rectPath(ctx, x, y, w, h, r);
  ctx.clip();

  const scale = Math.max(w / img.width, h / img.height);
  const sw = w / scale;
  const sh = h / scale;
  ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
  ctx.restore();
}

function gridSize(layout, total) {
  if (layout === "row") return { cols: total, rows: 1 };
  if (layout === "grid") {
    const cols = Math.min(2, total);
    return { cols, rows: Math.ceil(total / cols) };
  }
  return { cols: 1, rows: total }; // strip vertikal
}

function renderResult() {
  if (!shots.length) return;

  const bezel = Number($("bezel").value);
  const gap = Number($("gap").value);
  const radius = Number($("radius").value);
  const cellW = Number($("cellW").value);
  const cellH = Math.round(cellW / Number($("ratio").value));
  const caption = $("caption").value.trim();
  const total = Number($("shotCount").value);
  const { cols, rows } = gridSize($("layout").value, total);

  const captionH = caption ? Math.round(Math.max(60, cellW * 0.14)) : 0;
  const W = bezel * 2 + cols * cellW + (cols - 1) * gap;
  const H = bezel * 2 + rows * cellH + (rows - 1) * gap + captionH;

  output.width = W;
  output.height = H;

  // Latar / bezel
  outCtx.fillStyle = $("bezelColor").value;
  outCtx.fillRect(0, 0, W, H);

  // Foto (atau kotak kosong untuk yang belum diambil)
  for (let i = 0; i < total; i++) {
    const x = bezel + (i % cols) * (cellW + gap);
    const y = bezel + Math.floor(i / cols) * (cellH + gap);

    if (shots[i]) {
      drawCover(outCtx, shots[i], x, y, cellW, cellH, radius);
    } else {
      outCtx.fillStyle = "rgba(128, 128, 128, 0.25)";
      rectPath(outCtx, x, y, cellW, cellH, radius);
      outCtx.fill();
    }
  }

  // Teks bawah
  if (caption) {
    const photosBottom = H - bezel - captionH;
    outCtx.fillStyle = $("captionColor").value;
    outCtx.textAlign = "center";
    outCtx.textBaseline = "middle";
    outCtx.font = `700 ${Math.round(captionH * 0.42)}px Georgia, serif`;
    outCtx.fillText(caption, W / 2, (photosBottom + H) / 2, W - bezel * 2);
  }

  output.hidden = false;
  $("emptyHint").hidden = true;
}

/* ==================================================================
   5. Unduh
   ================================================================== */
async function downloadResult() {
  const blob = await new Promise((resolve) => output.toBlob(resolve, "image/png"));
  const filename = `photobooth-${Date.now()}.png`;

  // Di dalam Claude: pakai kapabilitas "downloads" bila tersedia.
  try {
    const downloads = window.claude && (await window.claude.use("downloads"));
    if (downloads) {
      await downloads.save({ filename, data: blob });
      return;
    }
  } catch (err) {
    if (err && err.code === "declined") return;
  }

  // Di luar Claude: unduhan browser biasa.
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/* ==================================================================
   6. Inisialisasi & event
   ================================================================== */
function bindBezelControls() {
  for (const id of ["bezel", "gap", "radius", "cellW"]) {
    const input = $(id);
    const label = input.nextElementSibling;
    const update = () => {
      label.textContent = input.value + "px";
      renderResult();
    };
    input.oninput = update;
    label.textContent = input.value + "px";
  }

  for (const id of ["bezelColor", "ratio", "layout", "caption", "captionColor"]) {
    $(id).oninput = renderResult;
  }
  $("shotCount").onchange = () => { if (shots.length) renderResult(); };
}

buildFxControls();
bindBezelControls();
applyMirror();

$("mirror").onchange = applyMirror;
$("shootBtn").onclick = startSession;
$("retakeBtn").onclick = retake;
$("downloadBtn").onclick = downloadResult;

if (!("filter" in outCtx)) {
  $("note").textContent =
    "Catatan: browser ini (mis. Safari) mungkin tidak menerapkan efek ke hasil foto, hanya pada pratinjau.";
}

startCamera();
