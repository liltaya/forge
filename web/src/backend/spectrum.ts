/**
 * One-sided amplitude spectrum with a Hann window, scaled so that a sine reads its RMS
 * value. Matches forge/spectrum.py. The length must be a power of two.
 */
export function amplitudeSpectrum(signal: Float64Array, sampleRate: number) {
  const n = signal.length;
  const mean = signal.reduce((sum, value) => sum + value, 0) / n;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  let weight = 0;
  for (let i = 0; i < n; i += 1) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
    re[i] = (signal[i]! - mean) * w;
    weight += w;
  }
  transform(re, im);
  const count = n / 2 + 1;
  return {
    frequency: Array.from({ length: count }, (_, i) => (i * sampleRate) / n),
    amplitude: Array.from({ length: count }, (_, i) => (Math.hypot(re[i]!, im[i]!) / weight) * Math.SQRT2),
  };
}

// Radix-2 FFT in place.
function transform(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  if (n < 2 || (n & (n - 1)) !== 0) throw new Error('the length must be a power of two');
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2;
    for (let k = 0; k < half; k += 1) {
      const angle = (-2 * Math.PI * k) / size;
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      for (let a = k; a < n; a += size) {
        const b = a + half;
        const x = re[b]! * c - im[b]! * s;
        const y = re[b]! * s + im[b]! * c;
        re[b] = re[a]! - x;
        im[b] = im[a]! - y;
        re[a] = re[a]! + x;
        im[a] = im[a]! + y;
      }
    }
  }
}
