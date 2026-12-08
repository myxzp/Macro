// Live barcode scanner: native BarcodeDetector where available, otherwise ZXing (vendored, works offline).
import { canonicalGtin, gtinCheckValid } from './calc.js';

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];
let zxingLoading = null;

function loadZXing() {
  if (window.ZXing) return Promise.resolve();
  zxingLoading ||= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'vendor/zxing-0.21.3.min.js';
    s.onload = res; s.onerror = () => rej(new Error('Scanner library failed to load.'));
    document.head.appendChild(s);
  });
  return zxingLoading;
}

export class Scanner {
  constructor(video, onCode) {
    this.video = video; this.onCode = onCode; this.stream = null; this.stopped = true;
    this.last = { code: '', at: 0 };
  }

  async start() {
    this.stopped = false;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot use the camera. Type the barcode instead.');
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
    });
    if (this.stopped) return this.stop();
    this.video.srcObject = this.stream;
    this.video.setAttribute('playsinline', '');
    this.video.muted = true;
    await this.video.play();
    let native = null;
    if ('BarcodeDetector' in window) {
      try {
        const supported = await window.BarcodeDetector.getSupportedFormats();
        if (FORMATS.some(f => supported.includes(f))) native = new window.BarcodeDetector({ formats: FORMATS.filter(f => supported.includes(f)) });
      } catch { native = null; }
    }
    if (native) this.loopNative(native);
    else { await loadZXing(); if (!this.stopped) this.loopZXing(); }
  }

  emit(raw, format) {
    const code = canonicalGtin(raw, format);
    if (!gtinCheckValid(code)) return;
    const now = Date.now();
    if (code === this.last.code && now - this.last.at < 2500) return;
    this.last = { code, at: now };
    this.onCode(code);
  }

  async loopNative(det) {
    while (!this.stopped) {
      try {
        if (this.video.readyState >= 2) {
          const found = await det.detect(this.video);
          if (found[0]) this.emit(found[0].rawValue, found[0].format === 'upc_e' ? 'UPC_E' : '');
        }
      } catch { /* frame not ready */ }
      await new Promise(r => setTimeout(r, 120));
    }
  }

  loopZXing() {
    const Z = window.ZXing;
    const hints = new Map();
    hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A, Z.BarcodeFormat.UPC_E]);
    hints.set(Z.DecodeHintType.TRY_HARDER, true);
    const reader = new Z.MultiFormatReader();
    reader.setHints(hints);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const tick = () => {
      if (this.stopped) return;
      const v = this.video;
      if (v.readyState >= 2 && v.videoWidth) {
        // Decode the central band (where the viewfinder is): faster and more reliable.
        const w = v.videoWidth, h = v.videoHeight;
        const cw = Math.round(w * 0.8), ch = Math.round(h * 0.4);
        canvas.width = cw; canvas.height = ch;
        ctx.drawImage(v, (w - cw) / 2, (h - ch) / 2, cw, ch, 0, 0, cw, ch);
        try {
          const src = new Z.HTMLCanvasElementLuminanceSource(canvas);
          const bmp = new Z.BinaryBitmap(new Z.HybridBinarizer(src));
          const r = reader.decodeWithState(bmp);
          this.emit(r.getText(), Z.BarcodeFormat[r.getBarcodeFormat()]);
        } catch { /* no barcode in frame */ }
      }
      setTimeout(tick, 90);
    };
    tick();
  }

  get torchSupported() {
    const t = this.stream?.getVideoTracks?.()[0];
    try { return !!t?.getCapabilities?.().torch; } catch { return false; }
  }

  async setTorch(on) {
    const t = this.stream?.getVideoTracks?.()[0];
    if (t) await t.applyConstraints({ advanced: [{ torch: on }] });
  }

  stop() {
    this.stopped = true;
    this.stream?.getTracks().forEach(t => t.stop());
    this.stream = null;
    if (this.video) this.video.srcObject = null;
  }
}

let actx = null;
export function beep() {
  try {
    actx ||= new (window.AudioContext || window.webkitAudioContext)();
    const o = actx.createOscillator(), g = actx.createGain();
    o.frequency.value = 1320; g.gain.value = 0.08;
    o.connect(g).connect(actx.destination);
    o.start(); g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + 0.12); o.stop(actx.currentTime + 0.13);
  } catch { /* audio unavailable */ }
  try { navigator.vibrate?.(30); } catch { /* not on iOS */ }
}
