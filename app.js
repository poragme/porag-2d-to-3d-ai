import * as THREE from 'three';

/* ================================================================
   Porag 2D to 3D AI
   Modes:
     full360    - true 360 model via free Hugging Face AI (online)
     ai         - Depth Anything (Transformers.js) depth estimation, local
     silhouette - subject cut-out raised like a badge
     brightness - luminance becomes height
   ================================================================ */

const $ = (id) => document.getElementById(id);
const els = {
  dropzone: $('dropzone'), fileInput: $('fileInput'),
  sampleLandscape: $('sampleLandscape'), sampleApple: $('sampleApple'),
  originalWrap: $('originalWrap'), originalImg: $('originalImg'), originalName: $('originalName'),
  convertBtn: $('convertBtn'), fallbackBtn: $('fallbackBtn'), status: $('status'),
  progressWrap: $('progressWrap'), progressBar: $('progressBar'), progressText: $('progressText'),
  depthRange: $('depthRange'), detailRange: $('detailRange'),
  smoothRange: $('smoothRange'), bgRange: $('bgRange'),
  depthOut: $('depthOut'), detailOut: $('detailOut'), smoothOut: $('smoothOut'), bgOut: $('bgOut'),
  removeBg: $('removeBg'), invertDepth: $('invertDepth'),
  autoRotate: $('autoRotate'), wireframe: $('wireframe'),
  dlGlb: $('dlGlb'), dlObj: $('dlObj'), dlStl: $('dlStl'),
  viewport: $('viewport'), canvas: $('gl'), emptyState: $('emptyState'),
  meshStats: $('meshStats'), resetView: $('resetView'),
};

const state = {
  mode: 'full360',
  image: null,        // { canvas, width, height, name, dataURL, id }
  imageSeq: 0,
  depthCache: null,   // { imageId, data:Float32Array(0..1, near=1), w, h }
  aiPipe: null,
  aiLoading: null,
  aiDevice: null,
  mesh: null,         // { positions, normals, colors, index, cols, rows }
  glbBlob: null,      // original textured GLB from 360 engine, if any
  engine360: null,
  busy: false,
};

/* ---------------- status / progress ---------------- */
function setStatus(msg, kind = '') {
  els.status.textContent = msg;
  els.status.className = 'status' + (kind ? ' ' + kind : '');
}
function showProgress(pct, text) {
  els.progressWrap.hidden = false;
  els.progressBar.style.width = Math.max(0, Math.min(100, pct)) + '%';
  if (text) els.progressText.textContent = text;
}
function hideProgress() { els.progressWrap.hidden = true; }

/* ================================================================
   Sample images (painted locally, no external files)
   ================================================================ */
function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function paintLandscape() {
  const c = makeCanvas(880, 620), x = c.getContext('2d');
  const sky = x.createLinearGradient(0, 0, 0, 400);
  sky.addColorStop(0, '#5fb2e8'); sky.addColorStop(0.7, '#bfe6f7'); sky.addColorStop(1, '#eaf8ff');
  x.fillStyle = sky; x.fillRect(0, 0, 880, 620);

  // sun
  const sun = x.createRadialGradient(740, 95, 8, 740, 95, 95);
  sun.addColorStop(0, 'rgba(255,236,160,1)'); sun.addColorStop(0.35, 'rgba(255,214,90,0.95)');
  sun.addColorStop(1, 'rgba(255,214,90,0)');
  x.fillStyle = sun; x.beginPath(); x.arc(740, 95, 95, 0, 7); x.fill();
  x.fillStyle = '#ffd94d'; x.beginPath(); x.arc(740, 95, 40, 0, 7); x.fill();

  // clouds
  x.fillStyle = 'rgba(255,255,255,0.92)';
  const cloud = (cx, cy, s) => {
    x.beginPath();
    x.ellipse(cx, cy, 62 * s, 24 * s, 0, 0, 7);
    x.ellipse(cx - 38 * s, cy + 6 * s, 40 * s, 18 * s, 0, 0, 7);
    x.ellipse(cx + 42 * s, cy + 5 * s, 44 * s, 19 * s, 0, 0, 7);
    x.fill();
  };
  cloud(170, 90, 1); cloud(470, 60, 0.75); cloud(640, 150, 0.6);

  // far mountains
  x.fillStyle = '#7d8fb8';
  x.beginPath();
  x.moveTo(0, 400); x.lineTo(150, 215); x.lineTo(265, 330); x.lineTo(395, 185);
  x.lineTo(520, 335); x.lineTo(640, 240); x.lineTo(760, 350); x.lineTo(880, 265);
  x.lineTo(880, 400); x.closePath(); x.fill();
  x.fillStyle = '#ffffff';
  const cap = (px, py, s) => {
    x.beginPath();
    x.moveTo(px - 34 * s, py + 42 * s); x.lineTo(px, py); x.lineTo(px + 34 * s, py + 42 * s);
    x.lineTo(px + 14 * s, py + 30 * s); x.lineTo(px, py + 44 * s); x.lineTo(px - 15 * s, py + 29 * s);
    x.closePath(); x.fill();
  };
  cap(150, 215, 1); cap(395, 185, 1.15); cap(640, 240, 0.85);

  // near hills
  x.fillStyle = '#4e9a52';
  x.beginPath(); x.moveTo(0, 620); x.lineTo(0, 420);
  x.quadraticCurveTo(240, 340, 470, 425); x.quadraticCurveTo(700, 500, 880, 430);
  x.lineTo(880, 620); x.closePath(); x.fill();

  // meadow
  const meadow = x.createLinearGradient(0, 450, 0, 620);
  meadow.addColorStop(0, '#63b45e'); meadow.addColorStop(1, '#2f7d3a');
  x.fillStyle = meadow;
  x.beginPath(); x.moveTo(0, 620); x.lineTo(0, 505);
  x.quadraticCurveTo(440, 445, 880, 515); x.lineTo(880, 620); x.closePath(); x.fill();

  // path
  x.fillStyle = '#e6cf9e';
  x.beginPath(); x.moveTo(585, 620); x.lineTo(655, 620); x.lineTo(628, 512); x.lineTo(605, 512);
  x.closePath(); x.fill();

  // house (foreground, right)
  x.fillStyle = '#8a5a33'; x.fillRect(560, 470, 14, 60);           // porch post shadow side
  x.fillStyle = '#fdf3e0'; x.fillRect(545, 415, 165, 105);          // walls
  x.fillStyle = '#c94f38';                                          // roof
  x.beginPath(); x.moveTo(525, 420); x.lineTo(627, 345); x.lineTo(730, 420); x.closePath(); x.fill();
  x.fillStyle = '#a83e2b';
  x.beginPath(); x.moveTo(627, 345); x.lineTo(730, 420); x.lineTo(700, 420); x.lineTo(627, 368); x.closePath(); x.fill();
  x.fillStyle = '#7a4a24'; x.fillRect(605, 455, 42, 65);            // door
  x.fillStyle = '#ffd94d'; x.beginPath(); x.arc(638, 490, 3.5, 0, 7); x.fill();
  x.fillStyle = '#9fd8ef';                                          // windows
  x.fillRect(562, 440, 34, 34); x.fillRect(662, 440, 34, 34);
  x.strokeStyle = '#7a4a24'; x.lineWidth = 3;
  x.strokeRect(562, 440, 34, 34); x.strokeRect(662, 440, 34, 34);
  x.beginPath();
  x.moveTo(579, 440); x.lineTo(579, 474); x.moveTo(562, 457); x.lineTo(596, 457);
  x.moveTo(679, 440); x.lineTo(679, 474); x.moveTo(662, 457); x.lineTo(696, 457);
  x.stroke();

  // big tree (foreground, left)
  x.fillStyle = '#6e4520';
  x.beginPath(); x.moveTo(150, 560); x.quadraticCurveTo(160, 460, 158, 395);
  x.lineTo(182, 395); x.quadraticCurveTo(185, 470, 198, 560); x.closePath(); x.fill();
  x.strokeStyle = '#6e4520'; x.lineWidth = 13; x.lineCap = 'round';
  x.beginPath(); x.moveTo(168, 430); x.quadraticCurveTo(120, 395, 92, 360); x.stroke();
  x.beginPath(); x.moveTo(172, 420); x.quadraticCurveTo(225, 390, 252, 350); x.stroke();
  const leaf = (cx, cy, r, col) => { x.fillStyle = col; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill(); };
  leaf(170, 300, 105, '#2e7d32'); leaf(95, 345, 68, '#388e3c'); leaf(250, 340, 72, '#388e3c');
  leaf(140, 255, 70, '#43a047'); leaf(215, 262, 64, '#43a047'); leaf(172, 322, 78, '#359846');
  x.fillStyle = '#e53935';
  [[120, 300], [205, 275], [160, 355], [240, 330], [95, 360], [185, 225], [135, 250]].forEach(([fx, fy]) => {
    x.beginPath(); x.arc(fx, fy, 8, 0, 7); x.fill();
  });

  // flowers
  const cols = ['#ff6b9d', '#ffd94d', '#ffffff', '#ff8a5c', '#c39bff'];
  for (let i = 0; i < 90; i++) {
    const fx = 20 + Math.random() * 840, fy = 520 + Math.random() * 90;
    x.fillStyle = cols[i % cols.length];
    x.beginPath(); x.arc(fx, fy, 3.4, 0, 7); x.fill();
  }
  return c;
}

function paintApple() {
  const c = makeCanvas(720, 720), x = c.getContext('2d');
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, 720, 720);
  // soft shadow
  x.fillStyle = 'rgba(0,0,0,0.07)';
  x.beginPath(); x.ellipse(360, 648, 185, 30, 0, 0, 7); x.fill();
  // body
  const body = x.createRadialGradient(285, 300, 60, 360, 420, 320);
  body.addColorStop(0, '#ff7a6b'); body.addColorStop(0.45, '#e83a2e'); body.addColorStop(1, '#b71c1c');
  x.fillStyle = body;
  x.beginPath();
  x.moveTo(360, 240);
  x.bezierCurveTo(300, 185, 175, 200, 145, 330);
  x.bezierCurveTo(118, 450, 205, 640, 300, 645);
  x.bezierCurveTo(335, 647, 385, 647, 420, 645);
  x.bezierCurveTo(515, 640, 602, 450, 575, 330);
  x.bezierCurveTo(545, 200, 420, 185, 360, 240);
  x.closePath(); x.fill();
  // highlight
  x.fillStyle = 'rgba(255,255,255,0.45)';
  x.beginPath(); x.ellipse(248, 335, 34, 78, 0.5, 0, 7); x.fill();
  x.fillStyle = 'rgba(255,255,255,0.25)';
  x.beginPath(); x.ellipse(490, 380, 20, 52, -0.45, 0, 7); x.fill();
  // stem
  x.strokeStyle = '#6e4520'; x.lineWidth = 17; x.lineCap = 'round';
  x.beginPath(); x.moveTo(360, 238); x.quadraticCurveTo(368, 175, 398, 138); x.stroke();
  // leaf
  const leafG = x.createLinearGradient(398, 138, 545, 215);
  leafG.addColorStop(0, '#66bb4a'); leafG.addColorStop(1, '#2e7d32');
  x.fillStyle = leafG;
  x.beginPath();
  x.moveTo(398, 140);
  x.bezierCurveTo(460, 92, 545, 105, 562, 128);
  x.bezierCurveTo(520, 205, 435, 215, 398, 140);
  x.closePath(); x.fill();
  x.strokeStyle = 'rgba(27,80,35,0.65)'; x.lineWidth = 4;
  x.beginPath(); x.moveTo(405, 142); x.quadraticCurveTo(480, 140, 552, 128); x.stroke();
  return c;
}

/* ================================================================
   Image loading
   ================================================================ */
function setImage(canvas, name) {
  state.imageSeq += 1;
  state.image = {
    canvas, width: canvas.width, height: canvas.height,
    name, id: state.imageSeq,
    dataURL: canvas.toDataURL('image/png'),
  };
  state.depthCache = null;
  els.originalImg.src = state.image.dataURL;
  els.originalName.textContent = `${name} — ${canvas.width} × ${canvas.height}px`;
  els.originalWrap.hidden = false;
  els.convertBtn.disabled = false;
  state.glbBlob = null;
  if (state.mode === 'full360') {
    setStatus('Image ready. Press “Convert to 3D” — the image will be sent to free Hugging Face AI, which builds a full 360° model (about 30–90 seconds).');
  } else if (state.mode === 'ai') {
    setStatus('Image ready. Press “Convert to 3D” — the AI model downloads once (about 50 MB), then works from cache.');
  } else {
    convert();
  }
}

async function loadFile(file) {
  if (!file || !file.type.startsWith('image/')) {
    setStatus('That file is not an image. Please choose a PNG, JPG or WebP image.', 'err');
    return;
  }
  try {
    let bmp;
    try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch { bmp = await createImageBitmap(file); }
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = makeCanvas(Math.round(bmp.width * scale), Math.round(bmp.height * scale));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    setImage(c, file.name.replace(/\.[^.]+$/, '') || 'image');
  } catch (err) {
    setStatus('Could not read that image. Try a different file.', 'err');
  }
}

els.dropzone.addEventListener('click', () => els.fileInput.click());
els.dropzone.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); els.fileInput.click(); }
});
els.fileInput.addEventListener('change', () => {
  if (els.fileInput.files[0]) loadFile(els.fileInput.files[0]);
  els.fileInput.value = '';
});
['dragenter', 'dragover'].forEach((ev) => els.dropzone.addEventListener(ev, (e) => {
  e.preventDefault(); els.dropzone.classList.add('dragging');
}));
['dragleave', 'drop'].forEach((ev) => els.dropzone.addEventListener(ev, (e) => {
  e.preventDefault(); els.dropzone.classList.remove('dragging');
}));
els.dropzone.addEventListener('drop', (e) => {
  const f = e.dataTransfer.files && e.dataTransfer.files[0];
  if (f) loadFile(f);
});
document.addEventListener('paste', (e) => {
  const item = [...(e.clipboardData || {}).items || []].find((i) => i.type.startsWith('image/'));
  if (item) loadFile(item.getAsFile());
});
els.sampleLandscape.addEventListener('click', () => setImage(paintLandscape(), 'sample-landscape'));
els.sampleApple.addEventListener('click', () => setImage(paintApple(), 'sample-apple'));

/* ================================================================
   AI depth model (lazy, only when AI mode is used)
   ================================================================ */
const TF_URL = 'https://unpkg.com/@huggingface/transformers@3.3.3/dist/transformers.min.js';
const ORT_WASM_PATH = 'https://unpkg.com/onnxruntime-web@1.21.0-dev.20250206-d981b153d3/dist/';
const AI_MODEL = 'Xenova/depth-anything-small-hf';

async function loadAI() {
  if (state.aiPipe) return state.aiPipe;
  if (state.aiLoading) return state.aiLoading;
  state.aiLoading = (async () => {
    showProgress(2, 'Loading AI engine (Transformers.js)…');
    const tf = await import(/* @vite-ignore */ TF_URL);
    tf.env.backends.onnx.wasm.wasmPaths = ORT_WASM_PATH;

    let device = 'wasm';
    try {
      if (navigator.gpu) {
        const adapter = await Promise.race([
          navigator.gpu.requestAdapter(),
          new Promise((res) => setTimeout(() => res(null), 3000)),
        ]);
        if (adapter) device = 'webgpu';
      }
    } catch { device = 'wasm'; }
    state.aiDevice = device;

    const files = new Map();
    const pipe = await tf.pipeline('depth-estimation', AI_MODEL, {
      device,
      dtype: device === 'webgpu' ? 'fp16' : 'q8',
      progress_callback: (p) => {
        if (p.status === 'progress' && p.total) {
          files.set(p.file, { loaded: p.loaded, total: p.total });
          let loaded = 0, total = 0;
          files.forEach((f) => { loaded += f.loaded; total += f.total; });
          const pct = total ? (loaded / total) * 100 : 0;
          showProgress(pct, `Downloading AI model… ${(loaded / 1048576).toFixed(1)} / ${(total / 1048576).toFixed(1)} MB`);
        } else if (p.status === 'ready') {
          showProgress(100, 'AI model ready.');
        }
      },
    });
    state.aiPipe = pipe;
    return pipe;
  })();
  try {
    return await state.aiLoading;
  } catch (err) {
    state.aiLoading = null;
    throw err;
  }
}

async function runAIDepth() {
  const img = state.image;
  if (state.depthCache && state.depthCache.imageId === img.id) return state.depthCache;
  const pipe = await loadAI();
  showProgress(100, 'AI is estimating depth… this can take a few seconds.');
  // Cap AI input size; the model resizes internally anyway.
  const scale = Math.min(1, 1024 / Math.max(img.width, img.height));
  let input = img.dataURL;
  if (scale < 1) {
    const c = makeCanvas(Math.round(img.width * scale), Math.round(img.height * scale));
    c.getContext('2d').drawImage(img.canvas, 0, 0, c.width, c.height);
    input = c.toDataURL('image/png');
  }
  const t0 = performance.now();
  const out = await pipe(input);
  const pd = out.predicted_depth; // RawImage (near = bright) or tensor-like
  let w = pd.width, h = pd.height;
  const raw = pd.data;
  if (!w || !h) {
    const dims = pd.dims || [];
    h = dims[dims.length - 2]; w = dims[dims.length - 1];
  }
  const channels = Math.max(1, Math.round(raw.length / (w * h)));
  const data = new Float32Array(w * h);
  let mn = Infinity, mx = -Infinity;
  for (let i = 0; i < data.length; i++) {
    const v = raw[i * channels];
    data[i] = Number.isFinite(v) ? v : 0;
    if (data[i] < mn) mn = data[i];
    if (data[i] > mx) mx = data[i];
  }
  const span = Math.max(1e-6, mx - mn);
  for (let i = 0; i < data.length; i++) data[i] = (data[i] - mn) / span;
  state.depthCache = {
    imageId: img.id, data, w, h,
    ms: Math.round(performance.now() - t0),
  };
  return state.depthCache;
}

/* ================================================================
   Heightfield building
   ================================================================ */
function boxBlur(src, w, h, radius) {
  if (radius <= 0) return src;
  const tmp = new Float32Array(src.length);
  const dst = new Float32Array(src.length);
  const r = Math.round(radius);
  for (let y = 0; y < h; y++) {
    let acc = 0;
    for (let x = -r; x <= r; x++) acc += src[y * w + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = acc / (2 * r + 1);
      const xa = Math.min(w - 1, x + r + 1), xs = Math.max(0, x - r);
      acc += src[y * w + xa] - src[y * w + xs];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      dst[y * w + x] = acc / (2 * r + 1);
      const ya = Math.min(h - 1, y + r + 1), ys = Math.max(0, y - r);
      acc += tmp[ya * w + x] - tmp[ys * w + x];
    }
  }
  return dst;
}

function sampleBilinear(data, w, h, u, v) {
  const fx = Math.min(w - 1, Math.max(0, u * (w - 1)));
  const fy = Math.min(h - 1, Math.max(0, v * (h - 1)));
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  const x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
  const tx = fx - x0, ty = fy - y0;
  const a = data[y0 * w + x0], b = data[y0 * w + x1];
  const c = data[y1 * w + x0], d = data[y1 * w + x1];
  return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
}

function buildHeightfield() {
  const img = state.image;
  const cols = parseInt(els.detailRange.value, 10);
  const rows = Math.max(30, Math.min(420, Math.round(cols * img.height / img.width)));
  const n = cols * rows;

  // Sample colors at grid resolution.
  const c = makeCanvas(cols, rows);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img.canvas, 0, 0, cols, rows);
  const px = ctx.getImageData(0, 0, cols, rows).data;

  // Background color = average of the four corners.
  let br = 0, bg = 0, bb = 0, bn = 0;
  const corner = (cx, cy) => {
    for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 4; dx++) {
      const xx = Math.min(cols - 1, Math.max(0, cx + dx));
      const yy = Math.min(rows - 1, Math.max(0, cy + dy));
      const i = (yy * cols + xx) * 4;
      br += px[i]; bg += px[i + 1]; bb += px[i + 2]; bn++;
    }
  };
  corner(0, 0); corner(cols - 4, 0); corner(0, rows - 4); corner(cols - 4, rows - 4);
  br /= bn; bg /= bn; bb /= bn;

  const bgDist = parseFloat(els.bgRange.value) * 2.4;
  const removeBg = els.removeBg.checked;
  const mask = new Float32Array(n);       // 1 = subject, 0 = background
  const colors = new Float32Array(n * 3);
  const lum = new Float32Array(n);
  const srgbToLinear = (v) => Math.pow(v / 255, 2.2);

  for (let i = 0; i < n; i++) {
    const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2], a = px[i * 4 + 3];
    colors[i * 3] = srgbToLinear(r);
    colors[i * 3 + 1] = srgbToLinear(g);
    colors[i * 3 + 2] = srgbToLinear(b);
    lum[i] = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    let subject = a > 160 ? 1 : 0;
    if (subject && removeBg) {
      const d = Math.hypot(r - br, g - bg, b - bb);
      if (d < bgDist) subject = 0;
    }
    mask[i] = subject;
  }

  const smoothing = parseInt(els.smoothRange.value, 10);
  let height = new Float32Array(n);

  if (state.mode === 'silhouette') {
    // Erode the mask by one cell to remove light anti-aliased fringe pixels.
    const eroded = new Float32Array(n);
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      eroded[i] = (mask[i] && mask[y * cols + Math.max(0, x - 1)] && mask[y * cols + Math.min(cols - 1, x + 1)]
        && mask[Math.max(0, y - 1) * cols + x] && mask[Math.min(rows - 1, y + 1) * cols + x]) ? 1 : 0;
    }
    mask.set(eroded);
    const radius = 3 + smoothing * 2.6;
    let m = boxBlur(mask, cols, rows, radius);
    m = boxBlur(m, cols, rows, radius * 0.7);
    for (let i = 0; i < n; i++) {
      const t = Math.min(1, Math.max(0, m[i] * 1.55 - 0.28));
      height[i] = t * t * (3 - 2 * t); // smoothstep bevel
    }
  } else if (state.mode === 'brightness') {
    height.set(lum);
    if (smoothing > 0) height = boxBlur(height, cols, rows, smoothing);
  } else { // ai
    const dc = state.depthCache;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        height[y * cols + x] = sampleBilinear(dc.data, dc.w, dc.h, x / (cols - 1), y / (rows - 1));
      }
    }
    // Percentile-normalize to tame outliers.
    const sorted = Float32Array.from(height).sort();
    const lo = sorted[Math.floor(n * 0.02)], hi = sorted[Math.floor(n * 0.985)];
    const span = Math.max(1e-5, hi - lo);
    for (let i = 0; i < n; i++) height[i] = Number.isFinite(height[i]) ? Math.min(1, Math.max(0, (height[i] - lo) / span)) : 0;
    if (smoothing > 0) height = boxBlur(height, cols, rows, smoothing);
  }

  if (els.invertDepth.checked) {
    for (let i = 0; i < n; i++) height[i] = 1 - height[i];
  }
  return { cols, rows, height, mask, colors };
}

function buildMeshData() {
  const { cols, rows, height, mask, colors } = buildHeightfield();
  const img = state.image;
  const aspect = img.height / img.width;
  const W = 2, H = 2 * aspect;
  const depthScale = parseFloat(els.depthRange.value) * 0.55;
  const n = cols * rows;
  const positions = new Float32Array(n * 3);

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      positions[i * 3] = (x / (cols - 1) - 0.5) * W;
      positions[i * 3 + 1] = (0.5 - y / (rows - 1)) * H;
      positions[i * 3 + 2] = height[i] * depthScale;
    }
  }

  // Drop background triangles and (for depth modes) rubber-sheet walls
  // where depth jumps suddenly between neighbours.
  const jumpLimit = state.mode === 'ai' ? depthScale * 0.34
    : state.mode === 'brightness' ? depthScale * 0.5 : Infinity;
  const idx = [];
  const keep = (a, b, cIdx) => {
    if (!mask[a] || !mask[b] || !mask[cIdx]) return false;
    if (jumpLimit !== Infinity) {
      const za = positions[a * 3 + 2], zb = positions[b * 3 + 2], zc = positions[cIdx * 3 + 2];
      if (Math.abs(za - zb) > jumpLimit || Math.abs(zb - zc) > jumpLimit || Math.abs(za - zc) > jumpLimit) return false;
    }
    return true;
  };
  for (let y = 0; y < rows - 1; y++) {
    for (let x = 0; x < cols - 1; x++) {
      const a = y * cols + x, b = a + 1, cc = a + cols, d = cc + 1;
      if (keep(a, cc, b)) idx.push(a, cc, b);
      if (keep(b, cc, d)) idx.push(b, cc, d);
    }
  }
  const index = new Uint32Array(idx);

  // Vertex normals from the kept triangles.
  const normals = new Float32Array(n * 3);
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t], b = index[t + 1], cc = index[t + 2];
    const ax = positions[a * 3], ay = positions[a * 3 + 1], az = positions[a * 3 + 2];
    const ux = positions[b * 3] - ax, uy = positions[b * 3 + 1] - ay, uz = positions[b * 3 + 2] - az;
    const vx = positions[cc * 3] - ax, vy = positions[cc * 3 + 1] - ay, vz = positions[cc * 3 + 2] - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const vIdx of [a, b, cc]) {
      normals[vIdx * 3] += nx; normals[vIdx * 3 + 1] += ny; normals[vIdx * 3 + 2] += nz;
    }
  }
  for (let i = 0; i < n; i++) {
    const len = Math.hypot(normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]) || 1;
    normals[i * 3] /= len; normals[i * 3 + 1] /= len; normals[i * 3 + 2] /= len;
    if (normals[i * 3 + 2] === 0 && normals[i * 3] === 0 && normals[i * 3 + 1] === 0) normals[i * 3 + 2] = 1;
  }

  return { positions, normals, colors, index, cols, rows };
}

/* ================================================================
   Three.js preview + custom orbit controls (mouse & touch)
   ================================================================ */
const renderer = new THREE.WebGLRenderer({ canvas: els.canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, 1, 0.05, 100);

scene.add(new THREE.HemisphereLight(0xffffff, 0x2c3a33, 1.05));
const key = new THREE.DirectionalLight(0xffffff, 1.7);
key.position.set(2.5, 3.5, 4);
scene.add(key);
const fill = new THREE.DirectionalLight(0xcfe8ff, 0.45);
fill.position.set(-3.5, -1, 2.5);
scene.add(fill);

const material = new THREE.MeshStandardMaterial({
  vertexColors: true, roughness: 0.85, metalness: 0.0, side: THREE.DoubleSide,
});
let meshObj = null;
const group = new THREE.Group();
scene.add(group);

const cam = { theta: 0.42, phi: 1.12, radius: 4.2, tx: 0, ty: 0, tz: 0 };
const CAM_HOME = { ...cam };
function applyCamera() {
  const sp = Math.sin(cam.phi), cp = Math.cos(cam.phi);
  camera.position.set(
    cam.tx + cam.radius * sp * Math.sin(cam.theta),
    cam.ty + cam.radius * cp,
    cam.tz + cam.radius * sp * Math.cos(cam.theta),
  );
  camera.lookAt(cam.tx, cam.ty, cam.tz);
}
function fitCamera() {
  if (!state.mesh) return;
  const aspect = state.image.height / state.image.width;
  const fitH = Math.max(1, aspect);
  cam.radius = Math.min(9.5, 3.45 * fitH);
  cam.tx = 0; cam.ty = 0; cam.tz = 0;
  CAM_HOME.radius = cam.radius;
}
els.resetView.addEventListener('click', () => { Object.assign(cam, CAM_HOME); });

const pointers = new Map();
let lastPinch = 0, dragging = false;
els.canvas.addEventListener('pointerdown', (e) => {
  els.canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, button: e.button, shift: e.shiftKey });
  dragging = true;
});
els.canvas.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    if (lastPinch > 0) cam.radius = clampRadius(cam.radius * (lastPinch / dist));
    lastPinch = dist;
    panBy(dx / 2, dy / 2);
  } else if (p.button === 2 || p.button === 1 || p.shift) {
    panBy(dx, dy);
  } else {
    cam.theta -= dx * 0.008;
    cam.phi = Math.min(2.95, Math.max(0.18, cam.phi - dy * 0.008));
  }
});
const endPointer = (e) => {
  pointers.delete(e.pointerId);
  if (pointers.size < 2) lastPinch = 0;
  if (pointers.size === 0) dragging = false;
};
els.canvas.addEventListener('pointerup', endPointer);
els.canvas.addEventListener('pointercancel', endPointer);
els.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
els.canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  cam.radius = clampRadius(cam.radius * Math.exp(e.deltaY * 0.0012));
}, { passive: false });
function clampRadius(r) { return Math.min(14, Math.max(1.1, r)); }
function panBy(dx, dy) {
  const s = cam.radius * 0.0016;
  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0);
  const up = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 1);
  cam.tx -= (right.x * dx - up.x * dy) * s;
  cam.ty -= (right.y * dx - up.y * dy) * s;
  cam.tz -= (right.z * dx - up.z * dy) * s;
}

function resize() {
  const w = els.viewport.clientWidth, h = els.viewport.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(els.viewport);
resize();

let lastT = performance.now();
function animate(t) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (t - lastT) / 1000);
  lastT = t;
  if (els.autoRotate.checked && !dragging && meshObj) cam.theta += dt * 0.45;
  applyCamera();
  renderer.render(scene, camera);
}
requestAnimationFrame(animate);

/* ================================================================
   Convert flow
   ================================================================ */
function refreshMesh(fit = false) {
  const data = buildMeshData();
  state.mesh = data;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(data.colors, 3));
  geo.setIndex(new THREE.BufferAttribute(data.index, 1));
  if (meshObj) {
    meshObj.geometry.dispose();
    meshObj.geometry = geo;
    meshObj.material = material;
  } else {
    meshObj = new THREE.Mesh(geo, material);
    group.add(meshObj);
  }
  els.emptyState.style.display = 'none';
  const tris = data.index.length / 3;
  els.meshStats.hidden = false;
  els.meshStats.textContent = `${(data.cols * data.rows).toLocaleString()} vertices • ${tris.toLocaleString()} triangles`;
  const has = tris > 0;
  els.dlGlb.disabled = !has; els.dlObj.disabled = !has; els.dlStl.disabled = !has;
  if (fit) fitCamera();
  return tris;
}

async function convert() {
  if (!state.image || state.busy) return;
  state.busy = true;
  els.convertBtn.disabled = true;
  try {
    if (state.mode === 'full360') {
      setStatus('Sending image to free 360° AI on Hugging Face…');
      await convert360();
    } else if (state.mode === 'ai') {
      const hadCache = state.depthCache && state.depthCache.imageId === state.image.id;
      if (!hadCache) {
        setStatus(state.aiPipe
          ? 'AI is estimating depth in your browser…'
          : 'First AI use: downloading the model (about 50 MB). Your image stays on this device.');
      }
      const dc = await runAIDepth();
      hideProgress();
      const tris = refreshMesh(true);
      setStatus(tris > 0
        ? `Done! AI depth (${state.aiDevice === 'webgpu' ? 'GPU' : 'CPU'}, ${(dc.ms / 1000).toFixed(1)}s) turned your image into a 3D relief. Drag to rotate it, then download.`
        : 'The model came out empty — try lowering “Background cut” or turn off “Remove background”.',
        tris > 0 ? 'ok' : 'err');
    } else {
      const tris = refreshMesh(true);
      setStatus(tris > 0
        ? 'Done! Drag to rotate your 3D model, adjust the sliders, then download it.'
        : 'The model came out empty — try lowering “Background cut” or turn off “Remove background”.',
        tris > 0 ? 'ok' : 'err');
    }
  } catch (err) {
    console.error(err);
    hideProgress();
    if (state.mode === 'full360') {
      const quota = /quota/i.test(err.message || '');
      setStatus(quota
        ? 'The free daily 360° AI limit for your connection is finished for today. It resets within 24 hours. Meanwhile, the private relief modes below work unlimited in your browser.'
        : '360° AI could not finish: ' + (err.message || 'network error') + ' You can try again, or use the private relief mode which always works.',
        'err');
      els.fallbackBtn.hidden = false;
    } else {
      setStatus('AI mode could not load on this device or network. Silhouette Extrude and Brightness Depth still work instantly — try one of those.', 'err');
    }
  } finally {
    state.busy = false;
    els.convertBtn.disabled = !state.image;
  }
}
els.convertBtn.addEventListener('click', convert);

/* Mode switching */
document.querySelectorAll('.mode').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.mode').forEach((b) => {
      b.classList.toggle('active', b === btn);
      b.setAttribute('aria-checked', b === btn ? 'true' : 'false');
    });
    state.mode = btn.dataset.mode;
    if (!state.image) return;
    if (state.mode === 'full360') {
      setStatus('360° AI selected. Press “Convert to 3D” — image goes to free Hugging Face AI, model comes back in about 30–90 seconds.');
    } else if (state.mode === 'ai') {
      if (state.depthCache && state.depthCache.imageId === state.image.id) convert();
      else setStatus('AI Depth selected. Press “Convert to 3D” to run the AI on your image.');
    } else {
      convert();
    }
  });
});

/* Sliders & toggles: rebuild instantly from cached data */
let rebuildTimer = null;
function scheduleRebuild() {
  if (!state.image || !state.mesh || state.mode === 'full360') return;
  if (state.mode === 'ai' && !(state.depthCache && state.depthCache.imageId === state.image.id)) return;
  clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(() => { try { refreshMesh(false); } catch (e) { console.error(e); } }, 60);
}
const bindRange = (input, output, fmt) => {
  const update = () => { output.textContent = fmt(parseFloat(input.value)); };
  input.addEventListener('input', () => { update(); scheduleRebuild(); });
  update();
};
bindRange(els.depthRange, els.depthOut, (v) => v.toFixed(2));
bindRange(els.detailRange, els.detailOut, (v) => String(Math.round(v)));
bindRange(els.smoothRange, els.smoothOut, (v) => String(Math.round(v)));
bindRange(els.bgRange, els.bgOut, (v) => String(Math.round(v)));
[els.removeBg, els.invertDepth].forEach((t) => t.addEventListener('change', scheduleRebuild));
els.wireframe.addEventListener('change', () => { material.wireframe = els.wireframe.checked; material360.wireframe = els.wireframe.checked; });

/* ================================================================
   360° AI mode (online, free Hugging Face Spaces, no sign-up)
   Engine 1: stabilityai/stable-fast-3d  -> textured GLB
   Engine 2: frogleo/Image-to-3D (Hunyuan3D-2mini) -> shape GLB,
             colored here by projecting the photo onto the mesh.
   The image IS sent to Hugging Face in this mode (disclosed in UI).
   ================================================================ */
const SF3D_BASE = 'https://stabilityai-stable-fast-3d.hf.space';
const HY_BASE = 'https://frogleo-image-to-3d.hf.space';

function sessionHash() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

async function gradioUpload(base, blob, filename) {
  const fd = new FormData();
  fd.append('files', blob, filename);
  const r = await fetch(base + '/upload', { method: 'POST', body: fd });
  if (!r.ok) throw new Error('Upload failed (' + r.status + ')');
  const paths = await r.json();
  return { path: paths[0], orig_name: filename, meta: { _type: 'gradio.FileData' } };
}

/* Call a Gradio queue function and stream progress until complete. */
async function gradioCall(base, fnIndex, data, session, onProgress) {
  let join = null, lastErr = null;
  for (let attempt = 0; attempt < 3 && !join; attempt++) {
    try {
      const r = await fetch(base + '/queue/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data, fn_index: fnIndex, session_hash: session }),
      });
      if (!r.ok) throw new Error('Queue join failed (' + r.status + ')');
      join = await r.json();
    } catch (e) { lastErr = e; await new Promise((res) => setTimeout(res, 2500)); }
  }
  if (!join) throw lastErr || new Error('Could not reach the AI server.');

  const resp = await fetch(base + '/queue/data?session_hash=' + encodeURIComponent(session));
  if (!resp.ok || !resp.body) throw new Error('AI stream failed (' + resp.status + ')');
  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith('data:')) continue;
      let msg;
      try { msg = JSON.parse(line.slice(5)); } catch { continue; }
      if (onProgress) onProgress(msg);
      if (msg.msg === 'process_completed') {
        try { reader.cancel(); } catch { /* ignore */ }
        if (msg.success) return msg.output.data;
        const errText = (msg.output && msg.output.error) || 'AI generation failed.';
        throw new Error(String(errText).replace(/^'+|'+$/g, ''));
      }
    }
  }
  throw new Error('AI connection closed before the model was ready.');
}

function canvasBlob(canvas) {
  return new Promise((res) => canvas.toBlob(res, 'image/png'));
}

/* Make plain-background corners transparent so SF3D skips its
   background-removal GPU call (saves free quota). */
async function alphaImageBlob() {
  const img = state.image;
  const c = makeCanvas(img.width, img.height);
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img.canvas, 0, 0);
  const im = x.getImageData(0, 0, c.width, c.height);
  const d = im.data;
  let hasAlpha = false;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) { hasAlpha = true; break; }
  if (!hasAlpha) {
    const cornerAvg = (cx, cy) => {
      let r = 0, g = 0, b = 0, n = 0;
      for (let dy = 0; dy < 6; dy++) for (let dx = 0; dx < 6; dx++) {
        const xx = Math.min(c.width - 1, Math.max(0, cx + dx));
        const yy = Math.min(c.height - 1, Math.max(0, cy + dy));
        const i = (yy * c.width + xx) * 4;
        r += d[i]; g += d[i + 1]; b += d[i + 2]; n++;
      }
      return [r / n, g / n, b / n];
    };
    const corners = [cornerAvg(0, 0), cornerAvg(c.width - 6, 0), cornerAvg(0, c.height - 6), cornerAvg(c.width - 6, c.height - 6)];
    const br = corners.reduce((s, v) => s + v[0], 0) / 4;
    const bg = corners.reduce((s, v) => s + v[1], 0) / 4;
    const bb = corners.reduce((s, v) => s + v[2], 0) / 4;
    let removed = 0;
    for (let i = 0; i < d.length; i += 4) {
      const dist = Math.hypot(d[i] - br, d[i + 1] - bg, d[i + 2] - bb);
      if (dist < 42) { d[i + 3] = 0; removed++; }
    }
    const frac = removed / (c.width * c.height);
    if (frac < 0.02 || frac > 0.92) {
      // Background guess looks wrong; send the untouched image and let
      // SF3D remove the background itself.
      return { blob: await canvasBlob(img.canvas), needsBgRemove: true };
    }
    x.putImageData(im, 0, 0);
  }
  return { blob: await canvasBlob(c), needsBgRemove: false };
}

async function fetchAsArrayBuffer(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('Model download failed (' + r.status + ')');
  return r.arrayBuffer();
}

async function generate360SF3D(onStage) {
  const session = sessionHash();
  const { blob, needsBgRemove } = await alphaImageBlob();
  onStage('Uploading image to Stable Fast 3D AI…', 8);
  const img = await gradioUpload(SF3D_BASE, blob, 'image.png');
  const prog = (label) => (msg) => {
    if (msg.msg === 'estimation') onStage(label + ' Waiting in free queue… position ' + (msg.rank + 1) + '.', 18);
    else if (msg.msg === 'process_starts') onStage(label + ' AI is building your 360° model…', 45);
    else if (msg.msg === 'log' && msg.log) onStage(label + ' ' + msg.log, 40);
  };
  const bgOut = await gradioCall(SF3D_BASE, 4, [img, 0.85], session, prog(''));
  const btnLabel = bgOut && bgOut[0] && bgOut[0].value;
  if (needsBgRemove || btnLabel === 'Remove Background') {
    onStage('Removing background with AI…', 30);
    await gradioCall(SF3D_BASE, 5, ['Remove Background', img, null, 0.85, 'None', -1, 1024], session, prog(''));
  }
  onStage('Stable Fast 3D is generating the full 360° model…', 55);
  const out = await gradioCall(SF3D_BASE, 5, ['Run', img, null, 0.85, 'None', -1, 1024], session, prog(''));
  const model = out && out[4] && out[4].value;
  const url = model && (model.url || (model.path ? SF3D_BASE + '/file=' + model.path : null));
  if (!url) throw new Error('Stable Fast 3D returned no model file.');
  onStage('Downloading your 360° model…', 92);
  const buf = await fetchAsArrayBuffer(url);
  return { buf, engine: 'Stable Fast 3D', textured: true };
}

async function generate360Hunyuan(onStage) {
  const session = sessionHash();
  onStage('Uploading image to Hunyuan3D AI…', 8);
  const blob = await canvasBlob(state.image.canvas);
  const img = await gradioUpload(HY_BASE, blob, 'image.png');
  onStage('Hunyuan3D is generating the full 360° shape…', 30);
  const out = await gradioCall(HY_BASE, 1,
    [img, 5, 5.5, 1234, 256, 8000, 10000, true], session, (msg) => {
      if (msg.msg === 'estimation') onStage('Waiting in free queue… position ' + (msg.rank + 1) + '.', 18);
      else if (msg.msg === 'log' && msg.log) onStage(msg.log, 35);
      else if (msg.msg === 'progress' && msg.progress_data && msg.progress_data[0]) {
        const p = msg.progress_data[0];
        onStage('Hunyuan3D: ' + (p.desc || 'working') + '…', 30 + (p.progress || 0) * 60);
      }
    });
  const glbPath = out && out[2];
  if (!glbPath || typeof glbPath !== 'string') throw new Error('Hunyuan3D returned no model file.');
  const url = glbPath.startsWith('http') ? glbPath : HY_BASE + glbPath;
  onStage('Downloading your 360° model…', 94);
  const buf = await fetchAsArrayBuffer(url);
  return { buf, engine: 'Hunyuan3D-2mini', textured: false };
}

/* Minimal GLB parser: first mesh primitive (position/normal/uv/color/index/texture). */
function parseGLB(buf) {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('Downloaded file is not a GLB model.');
  const jsonLen = dv.getUint32(12, true);
  const gltf = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen)));
  let bin = null;
  const binStart = 20 + jsonLen;
  if (binStart + 8 <= buf.byteLength) {
    const binLen = dv.getUint32(binStart, true);
    bin = new Uint8Array(buf, binStart + 8, binLen);
  }
  const readAccessor = (idx) => {
    const acc = gltf.accessors[idx];
    const view = gltf.bufferViews[acc.bufferView];
    const comp = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5121: Uint8Array }[acc.componentType];
    const nComp = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[acc.type];
    const byteOffset = (view.byteOffset || 0) + (acc.byteOffset || 0);
    if (!view.byteStride || view.byteStride === comp.BYTES_PER_ELEMENT * nComp) {
      return new comp(bin.buffer, bin.byteOffset + byteOffset, acc.count * nComp);
    }
    const out = new comp(acc.count * nComp);
    const src = new DataView(bin.buffer, bin.byteOffset + byteOffset);
    const getter = { 5126: 'getFloat32', 5125: 'getUint32', 5123: 'getUint16', 5121: 'getUint8' }[acc.componentType];
    for (let i = 0; i < acc.count; i++) {
      for (let k = 0; k < nComp; k++) {
        out[i * nComp + k] = src[getter](i * view.byteStride + k * comp.BYTES_PER_ELEMENT, true);
      }
    }
    return out;
  };
  const prim = gltf.meshes[0].primitives[0];
  const positions = Float32Array.from(readAccessor(prim.attributes.POSITION));
  let index;
  if (prim.indices !== undefined) index = Uint32Array.from(readAccessor(prim.indices));
  else { index = new Uint32Array(positions.length / 3); for (let i = 0; i < index.length; i++) index[i] = i; }
  let normals = prim.attributes.NORMAL !== undefined
    ? Float32Array.from(readAccessor(prim.attributes.NORMAL)) : null;
  if (!normals) {
    normals = new Float32Array(positions.length);
    for (let t = 0; t < index.length; t += 3) {
      const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3;
      const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
      const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      for (const v of [a, b, c]) { normals[v] += nx; normals[v + 1] += ny; normals[v + 2] += nz; }
    }
    for (let i = 0; i < normals.length; i += 3) {
      const len = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1;
      normals[i] /= len; normals[i + 1] /= len; normals[i + 2] /= len;
    }
  }
  const uv = prim.attributes.TEXCOORD_0 !== undefined
    ? Float32Array.from(readAccessor(prim.attributes.TEXCOORD_0)) : null;
  let colors = prim.attributes.COLOR_0 !== undefined
    ? Float32Array.from(readAccessor(prim.attributes.COLOR_0)) : null;
  if (colors && colors.length === (positions.length / 3) * 4) {
    const rgb = new Float32Array((positions.length / 3) * 3);
    for (let i = 0; i < rgb.length / 3; i++) {
      rgb[i * 3] = colors[i * 4]; rgb[i * 3 + 1] = colors[i * 4 + 1]; rgb[i * 3 + 2] = colors[i * 4 + 2];
    }
    colors = rgb;
  }
  let textureURL = null;
  const mat = prim.material !== undefined ? gltf.materials[prim.material] : null;
  const texIdx = mat && mat.pbrMetallicRoughness && mat.pbrMetallicRoughness.baseColorTexture
    ? mat.pbrMetallicRoughness.baseColorTexture.index : null;
  if (texIdx !== null && gltf.textures && gltf.images) {
    const imgDef = gltf.images[gltf.textures[texIdx].source];
    if (imgDef && imgDef.bufferView !== undefined) {
      const view = gltf.bufferViews[imgDef.bufferView];
      const bytes = bin.slice(view.byteOffset || 0, (view.byteOffset || 0) + view.byteLength);
      textureURL = URL.createObjectURL(new Blob([bytes], { type: imgDef.mimeType || 'image/png' }));
    }
  }
  return { positions, normals, colors, index, uv, textureURL };
}

/* Paint an untextured 360 mesh with photo colors (front projection,
   mirrored on the back) so it does not look plain white. */
function projectPhotoColors(mesh) {
  const img = state.image;
  const cols = 256, rows = Math.max(16, Math.round(256 * img.height / img.width));
  const c = makeCanvas(cols, rows);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img.canvas, 0, 0, cols, rows);
  const px = ctx.getImageData(0, 0, cols, rows).data;
  const pos = mesh.positions;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < pos.length; i += 3) {
    if (pos[i] < minX) minX = pos[i]; if (pos[i] > maxX) maxX = pos[i];
    if (pos[i + 1] < minY) minY = pos[i + 1]; if (pos[i + 1] > maxY) maxY = pos[i + 1];
  }
  // Subject bounds in the photo (skip plain background corners).
  const corner = [px[0], px[1], px[2]];
  let sx0 = cols, sx1 = 0, sy0 = rows, sy1 = 0;
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const i = (y * cols + x) * 4;
    if (Math.hypot(px[i] - corner[0], px[i + 1] - corner[1], px[i + 2] - corner[2]) > 42 && px[i + 3] > 160) {
      if (x < sx0) sx0 = x; if (x > sx1) sx1 = x;
      if (y < sy0) sy0 = y; if (y > sy1) sy1 = y;
    }
  }
  if (sx1 <= sx0 || sy1 <= sy0) { sx0 = 0; sx1 = cols - 1; sy0 = 0; sy1 = rows - 1; }
  const colors = new Float32Array(pos.length);
  const srgb = (v) => Math.pow(v / 255, 2.2);
  for (let i = 0; i < pos.length; i += 3) {
    const u = (pos[i] - minX) / Math.max(1e-6, maxX - minX);
    const v = (pos[i + 1] - minY) / Math.max(1e-6, maxY - minY);
    const pxX = Math.round(sx0 + u * (sx1 - sx0));
    const pxY = Math.round(sy1 - v * (sy1 - sy0));
    const j = (Math.min(rows - 1, Math.max(0, pxY)) * cols + Math.min(cols - 1, Math.max(0, pxX))) * 4;
    let r = px[j], g = px[j + 1], b = px[j + 2];
    if (r > 238 && g > 238 && b > 238) { r = 225; g = 205; b = 195; } // tame blown highlights/background
    colors[i] = srgb(r); colors[i + 1] = srgb(g); colors[i + 2] = srgb(b);
  }
  mesh.colors = colors;
}

const material360 = new THREE.MeshStandardMaterial({
  roughness: 0.8, metalness: 0.0, side: THREE.DoubleSide,
});

function show360Mesh(mesh, textured) {
  state.mesh = {
    positions: mesh.positions, normals: mesh.normals,
    colors: mesh.colors || new Float32Array(mesh.positions.length).fill(0.85),
    index: mesh.index, cols: 0, rows: 0,
  };
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3));
  if (mesh.uv) geo.setAttribute('uv', new THREE.BufferAttribute(mesh.uv, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(state.mesh.colors, 3));
  geo.setIndex(new THREE.BufferAttribute(mesh.index, 1));
  geo.computeBoundingSphere();
  if (meshObj) { meshObj.geometry.dispose(); meshObj.geometry = geo; }
  else { meshObj = new THREE.Mesh(geo, material360); group.add(meshObj); }
  meshObj.material = material360;
  material360.wireframe = els.wireframe.checked;
  material360.vertexColors = !textured;
  if (textured && mesh.textureURL) {
    new THREE.TextureLoader().load(mesh.textureURL, (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.flipY = false;
      material360.map = tex;
      material360.needsUpdate = true;
    });
  } else {
    material360.map = null;
  }
  material360.needsUpdate = true;
  els.emptyState.style.display = 'none';
  const tris = mesh.index.length / 3;
  els.meshStats.hidden = false;
  els.meshStats.textContent =
    `${(mesh.positions.length / 3).toLocaleString()} vertices • ${tris.toLocaleString()} triangles • full 360°`;
  els.dlGlb.disabled = false; els.dlObj.disabled = false; els.dlStl.disabled = false;
  const r = geo.boundingSphere ? geo.boundingSphere.radius : 1.4;
  const ctr = geo.boundingSphere ? geo.boundingSphere.center : new THREE.Vector3();
  cam.tx = ctr.x; cam.ty = ctr.y; cam.tz = ctr.z;
  cam.radius = Math.max(2.2, r * 3.1);
  CAM_HOME.radius = cam.radius; CAM_HOME.tx = cam.tx; CAM_HOME.ty = cam.ty; CAM_HOME.tz = cam.tz;
  return tris;
}

async function convert360() {
  const t0 = performance.now();
  els.fallbackBtn.hidden = true;
  const onStage = (text, pct) => { showProgress(pct, text); setStatus(text); };
  let result = null, firstError = null;
  try {
    result = await generate360SF3D(onStage);
  } catch (e) {
    firstError = e;
    console.warn('SF3D failed, trying Hunyuan3D:', e);
    onStage('First AI engine is busy or out of free quota. Trying the second 360° engine (Hunyuan3D)…', 12);
    result = await generate360Hunyuan(onStage);
  }
  const mesh = parseGLB(result.buf);
  if (!result.textured || !mesh.textureURL) projectPhotoColors(mesh);
  state.glbBlob = result.textured
    ? new Blob([result.buf], { type: 'model/gltf-binary' }) : null;
  state.engine360 = result.engine;
  const tris = show360Mesh(mesh, result.textured && !!mesh.textureURL);
  hideProgress();
  const secs = ((performance.now() - t0) / 1000).toFixed(0);
  setStatus(
    `Done in ${secs}s! Full 360° model by ${result.engine} — drag to spin it all the way around and see the back. ` +
    (result.textured ? 'Colors are baked into the GLB.' : 'Photo colors were painted onto the shape.') +
    ' Download GLB for games/Blender.',
    'ok');
  return tris;
}

els.fallbackBtn.addEventListener('click', () => {
  els.fallbackBtn.hidden = true;
  document.querySelector('.mode[data-mode="ai"]').click();
  convert();
});


/* ================================================================
   Exporters: GLB / OBJ / STL (real geometry + vertex colors)
   ================================================================ */
function download(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
}
function baseName() {
  const raw = (state.image && state.image.name) || 'porag-model';
  return raw.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'porag-model';
}

function exportGLB() {
  const { positions, normals, colors, index } = state.mesh;
  const vertCount = positions.length / 3;
  const chunks = [];
  const views = [];
  let offset = 0;
  const addView = (arr, target) => {
    const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
    const pad = (4 - (bytes.length % 4)) % 4;
    views.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, target });
    chunks.push(bytes);
    if (pad) chunks.push(new Uint8Array(pad));
    offset += bytes.length + pad;
    return views.length - 1;
  };
  const posView = addView(positions, 34962);
  const norView = addView(normals, 34962);
  const colView = addView(colors, 34962);
  const idxView = addView(index, 34963);

  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    const a = i % 3;
    if (positions[i] < min[a]) min[a] = positions[i];
    if (positions[i] > max[a]) max[a] = positions[i];
  }

  const gltf = {
    asset: { version: '2.0', generator: 'Porag 2D to 3D AI (porag.me)' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: baseName() }],
    meshes: [{
      name: baseName(),
      primitives: [{
        attributes: { POSITION: 0, NORMAL: 1, COLOR_0: 2 },
        indices: 3, material: 0, mode: 4,
      }],
    }],
    materials: [{
      name: 'VertexColors',
      pbrMetallicRoughness: {
        baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.9,
      },
      doubleSided: true,
    }],
    accessors: [
      { bufferView: posView, componentType: 5126, count: vertCount, type: 'VEC3', min, max },
      { bufferView: norView, componentType: 5126, count: vertCount, type: 'VEC3' },
      { bufferView: colView, componentType: 5126, count: vertCount, type: 'VEC3' },
      { bufferView: idxView, componentType: 5125, count: index.length, type: 'SCALAR' },
    ],
    bufferViews: views,
    buffers: [{ byteLength: offset }],
  };

  let json = JSON.stringify(gltf);
  while (json.length % 4) json += ' ';
  const jsonBytes = new TextEncoder().encode(json);
  const total = 12 + 8 + jsonBytes.length + 8 + offset;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); // 'glTF'
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jsonBytes.length, true);
  dv.setUint32(16, 0x4e4f534a, true); // 'JSON'
  out.set(jsonBytes, 20);
  const binStart = 20 + jsonBytes.length;
  dv.setUint32(binStart, offset, true);
  dv.setUint32(binStart + 4, 0x004e4942, true); // 'BIN\0'
  let p = binStart + 8;
  for (const ch of chunks) { out.set(ch, p); p += ch.length; }
  return new Blob([out], { type: 'model/gltf-binary' });
}

function exportOBJ() {
  const { positions, normals, colors, index } = state.mesh;
  const lines = [
    '# Porag 2D to 3D AI - https://porag.me',
    `# ${baseName()} - vertex colors stored as: v x y z r g b`,
    `o ${baseName()}`,
  ];
  const f = (v) => v.toFixed(5);
  for (let i = 0; i < positions.length; i += 3) {
    lines.push(`v ${f(positions[i])} ${f(positions[i + 1])} ${f(positions[i + 2])} ${f(colors[i])} ${f(colors[i + 1])} ${f(colors[i + 2])}`);
  }
  for (let i = 0; i < normals.length; i += 3) {
    lines.push(`vn ${f(normals[i])} ${f(normals[i + 1])} ${f(normals[i + 2])}`);
  }
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t] + 1, b = index[t + 1] + 1, c = index[t + 2] + 1;
    lines.push(`f ${a}//${a} ${b}//${b} ${c}//${c}`);
  }
  return new Blob([lines.join('\n')], { type: 'text/plain' });
}

function exportSTL() {
  const { positions, index } = state.mesh;
  const tris = index.length / 3;
  const buf = new ArrayBuffer(84 + tris * 50);
  const dv = new DataView(buf);
  const header = 'Porag 2D to 3D AI - porag.me';
  for (let i = 0; i < header.length; i++) dv.setUint8(i, header.charCodeAt(i));
  dv.setUint32(80, tris, true);
  let p = 84;
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3;
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    dv.setFloat32(p, nx, true); dv.setFloat32(p + 4, ny, true); dv.setFloat32(p + 8, nz, true);
    dv.setFloat32(p + 12, positions[a], true); dv.setFloat32(p + 16, positions[a + 1], true); dv.setFloat32(p + 20, positions[a + 2], true);
    dv.setFloat32(p + 24, positions[b], true); dv.setFloat32(p + 28, positions[b + 1], true); dv.setFloat32(p + 32, positions[b + 2], true);
    dv.setFloat32(p + 36, positions[c], true); dv.setFloat32(p + 40, positions[c + 1], true); dv.setFloat32(p + 44, positions[c + 2], true);
    dv.setUint16(p + 48, 0, true);
    p += 50;
  }
  return new Blob([buf], { type: 'model/stl' });
}

els.dlGlb.addEventListener('click', () => { if (state.mesh) download(state.glbBlob || exportGLB(), `${baseName()}-3d.glb`); });
els.dlObj.addEventListener('click', () => { if (state.mesh) download(exportOBJ(), `${baseName()}-3d.obj`); });
els.dlStl.addEventListener('click', () => { if (state.mesh) download(exportSTL(), `${baseName()}-3d.stl`); });

/* Debug/test hook (harmless in production) */
window.__porag = {
  state,
  stats: () => ({
    mode: state.mode,
    hasImage: !!state.image,
    aiLoaded: !!state.aiPipe,
    aiDevice: state.aiDevice,
    depthMs: state.depthCache ? state.depthCache.ms : null,
    depthCenter: state.depthCache
      ? sampleBilinear(state.depthCache.data, state.depthCache.w, state.depthCache.h, 0.72, 0.78) : null,
    depthSky: state.depthCache
      ? sampleBilinear(state.depthCache.data, state.depthCache.w, state.depthCache.h, 0.5, 0.06) : null,
    engine360: state.engine360,
    verts: state.mesh ? state.mesh.positions.length / 3 : 0,
    tris: state.mesh ? state.mesh.index.length / 3 : 0,
    status: els.status.textContent,
  }),
};
