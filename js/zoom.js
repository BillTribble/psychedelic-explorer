// Smooth zoom-and-pan interpolation of van Wijk & Nuij, "Smooth and efficient zooming and panning" (InfoVis 2003) —
// the algorithm behind d3.interpolateZoom. A view is [cx, cy, size]: the centre in map units and the extent of the
// viewport in map units. The path zooms out while it travels and back in as it arrives, so long moves feel like flying.
window.PX = window.PX || {};

/**
 * interpolateZoom([ux0, uy0, w0], [ux1, uy1, w1], rho = √2) → f(t) for t in [0, 1] returning [cx, cy, size].
 * f.S is the path length in "zoom units"; f.duration is the natural duration in ms (d3's convention).
 */
PX.interpolateZoom = function (p0, p1, rho) {
  rho = rho || Math.SQRT2;
  const rho2 = rho * rho, rho4 = rho2 * rho2, EPS = 1e-12;
  const cosh = (x) => ((x = Math.exp(x)) + 1 / x) / 2;
  const sinh = (x) => ((x = Math.exp(x)) - 1 / x) / 2;
  const tanh = (x) => ((x = Math.exp(2 * x)) - 1) / (x + 1);
  const [ux0, uy0, w0] = p0, [ux1, uy1, w1] = p1;
  const dx = ux1 - ux0, dy = uy1 - uy0, d2 = dx * dx + dy * dy;
  let f, S;
  if (d2 < EPS) {
    // Same centre: a pure exponential zoom.
    S = Math.log(w1 / w0) / rho;
    f = (t) => [ux0 + t * dx, uy0 + t * dy, w0 * Math.exp(rho * t * S)];
  } else {
    const d1 = Math.sqrt(d2);
    const b0 = (w1 * w1 - w0 * w0 + rho4 * d2) / (2 * w0 * rho2 * d1);
    const b1 = (w1 * w1 - w0 * w0 - rho4 * d2) / (2 * w1 * rho2 * d1);
    const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0);
    const r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1);
    S = (r1 - r0) / rho;
    f = (t) => {
      const s = t * S, coshr0 = cosh(r0);
      const u = (w0 / (rho2 * d1)) * (coshr0 * tanh(rho * s + r0) - sinh(r0));
      return [ux0 + u * dx, uy0 + u * dy, (w0 * coshr0) / cosh(rho * s + r0)];
    };
  }
  f.S = Math.abs(S);
  f.duration = (f.S * 1000 * rho) / Math.SQRT2;
  return f;
};
