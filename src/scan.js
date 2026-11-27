// Reads boarding-pass barcodes (PDF417 / Aztec / QR) from the camera or a
// picture. Uses the phone's built-in barcode reader when there is one
// (Android Chrome), otherwise the free ZXing library (iPhone, desktop).

const FORMATS = ['pdf417', 'aztec', 'qr_code', 'data_matrix'];
let zxingLoading = null;

function loadZXing() {
  if (window.ZXing) return Promise.resolve(window.ZXing);
  if (!zxingLoading) {
    zxingLoading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'vendor/zxing.min.js';
      s.onload = () => resolve(window.ZXing);
      s.onerror = () => reject(new Error('Could not load the barcode reader'));
      document.head.appendChild(s);
    });
  }
  return zxingLoading;
}

async function nativeDetector() {
  if (!('BarcodeDetector' in window)) return null;
  try {
    const supported = await window.BarcodeDetector.getSupportedFormats();
    const formats = FORMATS.filter((f) => supported.includes(f));
    if (!formats.includes('pdf417') && !formats.includes('aztec')) return null;
    return new window.BarcodeDetector({ formats });
  } catch {
    return null;
  }
}

function zxingReader(Z) {
  const hints = new Map();
  hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.PDF_417, Z.BarcodeFormat.AZTEC, Z.BarcodeFormat.QR_CODE, Z.BarcodeFormat.DATA_MATRIX]);
  hints.set(Z.DecodeHintType.TRY_HARDER, true);
  return new Z.BrowserMultiFormatReader(hints, 300);
}

// Starts the camera in <video>; calls onText(text) once a barcode is read. Returns stop().
export async function startCamera(video, onText) {
  const native = await nativeDetector();
  if (native) {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 } }, audio: false });
    video.srcObject = stream;
    video.setAttribute('playsinline', '');
    await video.play();
    let stopped = false;
    const tick = async () => {
      if (stopped) return;
      try {
        const codes = await native.detect(video);
        if (codes.length && codes[0].rawValue) { stopped = true; stop(); return onText(codes[0].rawValue); }
      } catch { /* keep trying */ }
      setTimeout(tick, 250);
    };
    const stop = () => { stopped = true; stream.getTracks().forEach((t) => t.stop()); };
    tick();
    return stop;
  }
  const Z = await loadZXing();
  const reader = zxingReader(Z);
  let done = false;
  await reader.decodeFromConstraints({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 } } }, video, (result) => {
    if (result && !done) { done = true; reader.reset(); onText(result.getText()); }
  });
  return () => reader.reset();
}

// Reads a barcode from a photo or screenshot. Returns the text or null.
export async function decodeImage(file) {
  const native = await nativeDetector();
  if (native) {
    try {
      const bmp = await createImageBitmap(file);
      const codes = await native.detect(bmp);
      if (codes.length) return codes[0].rawValue;
    } catch { /* fall back to ZXing */ }
  }
  const Z = await loadZXing();
  const url = URL.createObjectURL(file);
  try {
    const result = await zxingReader(Z).decodeFromImageUrl(url);
    return result.getText();
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
