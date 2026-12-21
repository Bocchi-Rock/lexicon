// Theme transition effects, copied from your index.html
      const SWAP = 1000, END = 2400, VEIL = .92;
      const rand = (a, b) => a + Math.random() * (b - a);
      const pick = arr => arr[Math.random() * arr.length | 0];
      const clamp = x => Math.max(0, Math.min(1, x));
      const ease = x => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
      const fade = t => t < SWAP ? Math.pow(t / SWAP, 1.6) : clamp(1 - (t - SWAP - 150) / 1000);

      const COLS = {
        classic:  ["#2f5d8c", "#e0636b", "#a9c8e8", "#ffffff"],
  kraft:    ["#a9743f", "#d9b382", "#7a5230", "#f1dfc0"],
  chalkboard: ["#ffffff", "#ffe9a8", "#bfe3ff", "#ffc4cf"],
        midnight: ["#ffe9a8", "#ffd6e6", "#cdb8ff", "#ffffff"],
        wisteria: ["#b39cde", "#9675df", "#cdbbf5", "#e3d8fa"],
        tide:     ["#9bdce1", "#57b3c7", "#c8eef2", "#7cc6d4"],
        sage:     ["#a3c196", "#719b65", "#c1d8a8", "#8fb07e"]
      };

      // Shape painters: each draws around (0,0); `s` is the size.
      const SHAPES = {
        petal(c, s) {
          c.beginPath(); c.moveTo(0, s);
          c.bezierCurveTo(-s * .9, s * .3, -s * .7, -s * .9, -s * .12, -s * .9);
          c.lineTo(0, -s * .6); c.lineTo(s * .12, -s * .9);
          c.bezierCurveTo(s * .7, -s * .9, s * .9, s * .3, 0, s); c.fill();
        },
        heart(c, s) {
          s *= .9; c.beginPath(); c.moveTo(0, s * .8);
          c.bezierCurveTo(-s * 1.2, 0, -s * .7, -s * .9, 0, -s * .35);
          c.bezierCurveTo(s * .7, -s * .9, s * 1.2, 0, 0, s * .8); c.fill();
        },
        star(c, s) {
          c.beginPath(); c.moveTo(0, -s);
          c.quadraticCurveTo(s * .12, -s * .12, s, 0); c.quadraticCurveTo(s * .12, s * .12, 0, s);
          c.quadraticCurveTo(-s * .12, s * .12, -s, 0); c.quadraticCurveTo(-s * .12, -s * .12, 0, -s); c.fill();
        },
        bubble(c, s) {
          const a = c.globalAlpha; c.strokeStyle = c.fillStyle; c.lineWidth = 2;
          c.globalAlpha = a * .25; c.beginPath(); c.arc(0, 0, s * .8, 0, 6.283); c.fill();
          c.globalAlpha = a * .9; c.stroke();
          c.fillStyle = "#fff"; c.beginPath(); c.arc(-s * .3, -s * .3, s * .13, 0, 6.283); c.fill();
        },
        leaf(c, s) {
          c.beginPath(); c.moveTo(0, -s);
          c.quadraticCurveTo(s * .9, -s * .2, 0, s); c.quadraticCurveTo(-s * .9, -s * .2, 0, -s); c.fill();
          c.strokeStyle = "rgba(255,255,255,.45)"; c.lineWidth = 1.5;
          c.beginPath(); c.moveTo(0, -s * .9); c.lineTo(0, s * .9); c.stroke();
        }
      };
      const put = (c, shape, x, y, s, r, col, al = 1, sx = 1) => {
        c.save(); c.globalAlpha = al; c.fillStyle = col;
        c.translate(x, y); c.rotate(r); c.scale(sx, 1); SHAPES[shape](c, s); c.restore();
      };

      // Each effect gets (W, H, origin, bg, cols, small) and returns a draw(ctx, t) function.
      const FX = {
        // Midnight: the sky darkens, stars twinkle into place and shooting stars streak past.
        midnight(W, H, o, bg, cols, small) {
          const stars = Array.from({ length: small ? 60 : 110 }, () => ({
            x: rand(0, W), y: rand(0, H), b: rand(0, 900), s: rand(6, 22), ph: rand(0, 6.28), c: pick(cols)
          }));
          const shoots = [250, 500, 800, 1150].map(b => ({ b, x: rand(.35 * W, 1.1 * W), y: rand(-.1 * H, .35 * H) }));
          return (c, t) => {
            c.globalAlpha = clamp(fade(t)) * VEIL; c.fillStyle = bg; c.fillRect(0, 0, W, H);
            const out = clamp(1 - (t - SWAP - 200) / 900);
            for (const s of stars) {
              const a = clamp((t - s.b) / 250) * out * (.65 + .35 * Math.sin(t * .01 + s.ph));
              if (a > 0) put(c, "star", s.x, s.y, s.s * (.8 + .2 * Math.sin(t * .008 + s.ph)), 0, s.c, a);
            }
            for (const m of shoots) {
              const k = (t - m.b) / 1000; if (k < 0 || k > 1.2) continue;
              const hx = m.x - k * W * 1.1, hy = m.y + k * W * .6;
              const g = c.createLinearGradient(hx, hy, hx + 200, hy - 110);
              g.addColorStop(0, "rgba(255,255,255,.95)"); g.addColorStop(1, "rgba(255,255,255,0)");
              c.globalAlpha = 1; c.strokeStyle = g; c.lineWidth = 2.5; c.lineCap = "round";
              c.beginPath(); c.moveTo(hx, hy); c.lineTo(hx + 200, hy - 110); c.stroke();
            }
          };
        },

        // Wisteria: blossom-draped vines lower like a curtain, then lift away.
        wisteria(W, H, o, bg, cols, small) {
          const n = small ? 9 : 16, cw = W / n;
          const ss = Array.from({ length: n }, (_, i) => ({
            x: (i + .5) * cw, d: rand(0, 350), d2: rand(0, 350), ph: rand(0, 6.28),
            ps: Array.from({ length: 6 }, () => ({ o: rand(-18, 18), k: rand(0, 260), s: rand(10, 18), c: pick(cols), r: rand(-.8, .8) }))
          }));
          return (c, t) => {
            for (const s of ss) {
              const L = H * 1.15 * ease(clamp((t - s.d) / 650)) * (1 - ease(clamp((t - SWAP - 100 - s.d2) / 700)));
              if (L < 2) continue;
              const sw = Math.sin(t * .004 + s.ph) * 5;
              c.globalAlpha = VEIL; c.fillStyle = bg; c.fillRect(s.x - cw / 2, 0, cw + .6, L);
              c.globalAlpha = .5; c.strokeStyle = cols[1]; c.lineWidth = 2;
              c.beginPath(); c.moveTo(s.x + sw, 0); c.lineTo(s.x + sw, L); c.stroke();
              for (const p of s.ps) put(c, "petal", s.x + sw + p.o, L - p.k, p.s, p.r + Math.sin(t * .005 + p.k) * .3, p.c, .95);
            }
          };
        },

        // Tide: a wave rises from the bottom carrying bubbles, then recedes.
        tide(W, H, o, bg, cols, small) {
          const bubs = Array.from({ length: small ? 30 : 60 }, () => ({
            x: rand(0, W), b: rand(0, 700), sp: rand(.5, 1), s: rand(5, 16), ph: rand(0, 6.28)
          }));
          return (c, t) => {
            const rise = ease(clamp(t / SWAP)), drain = ease(clamp((t - SWAP - 100) / 1000));
            const lvl = t < SWAP + 100 ? H + 60 - rise * (H + 130) : -70 + drain * (H + 130);
            const surf = x => lvl + Math.sin(x * .012 + t * .006) * 18 + Math.sin(x * .021 - t * .004) * 8;
            c.globalAlpha = VEIL; c.fillStyle = bg; c.beginPath(); c.moveTo(0, H + 20);
            for (let x = 0; x <= W + 10; x += 10) c.lineTo(x, surf(x));
            c.lineTo(W + 10, H + 20); c.closePath(); c.fill();
            c.globalAlpha = .85; c.strokeStyle = cols[3]; c.lineWidth = 4; c.beginPath();
            for (let x = 0; x <= W + 10; x += 10) c[x ? "lineTo" : "moveTo"](x, surf(x));
            c.stroke();
            for (const b of bubs) {
              if (t < b.b) continue;
              const y = H + 20 - ((t - b.b) / 1000 * b.sp) * H * 1.3, x = b.x + Math.sin(t * .004 + b.ph) * 10;
              if (y > -20 && y > surf(x)) put(c, "bubble", x, y, b.s, 0, cols[1]);
            }
          };
        },

        // Sage: a gust of wind sweeps left to right, whirling leaves ahead of it.
        sage(W, H, o, bg, cols, small) {
          const lv = Array.from({ length: small ? 70 : 130 }, () => ({
            d: rand(0, 600), y: rand(-.05 * H, 1.05 * H), x0: rand(-.35 * W, 0), sp: rand(.9, 1.5) * W,
            s: rand(16, 40), ph: rand(0, 6.28), amp: rand(20, 70), r: rand(0, 6.28), vr: rand(-6, 6), c: pick(cols)
          }));
          const wav = (y, t) => Math.sin(y * .018 + t * .008) * 28;
          return (c, t) => {
            const lead = -80 + ease(clamp(t / SWAP)) * (W + 160);
            const trail = -80 + ease(clamp((t - SWAP - 100) / 1000)) * (W + 160);
            c.globalAlpha = VEIL; c.fillStyle = bg; c.beginPath(); c.moveTo(trail + wav(0, t), 0);
            for (let y = 0; y <= H + 14; y += 14) c.lineTo(trail + wav(y, t), y);
            for (let y = H + 14; y >= 0; y -= 14) c.lineTo(lead + wav(y + 40, t), y);
            c.closePath(); c.fill();
            const out = clamp((END - t) / 300);
            for (const l of lv) {
              const k = (t - l.d) / 1000, x = l.x0 + k * l.sp; if (k < 0 || x > W + 60) continue;
              put(c, "leaf", x, l.y + Math.sin(k * 5 + l.ph) * l.amp, l.s, l.r + k * l.vr, l.c, out,
                  .4 + .6 * Math.abs(Math.cos(k * 7 + l.ph)));
            }
          };
        }
      };
// Paper scraps (or chalk dust) rain down while the colour changes
const flurry = (dust) => (W, H, o, bg, cols, small) => {
  const bits = Array.from({ length: small ? 80 : 160 }, () => ({
    x: rand(0, W), y: rand(-H, 0), v: rand(.7, 1.5) * H, s: dust ? rand(2, 7) : rand(7, 18),
    r: rand(0, 6.28), c: pick(cols),
  }));
  return (c, t) => {
    c.globalAlpha = clamp(fade(t)) * VEIL;
    c.fillStyle = bg;
    c.fillRect(0, 0, W, H);
    c.globalAlpha = clamp((END - t) / 400);
    for (const b of bits) {
      c.save();
      c.translate(b.x, b.y + (b.v * t) / 1000);
      c.rotate(b.r + t * .004);
      c.fillStyle = b.c;
      if (dust) { c.beginPath(); c.arc(0, 0, b.s, 0, 6.283); c.fill(); }
      else c.fillRect(-b.s, -b.s * .6, b.s * 2, b.s * 1.2);
      c.restore();
    }
  };
};
FX.classic = flurry(false);
FX.kraft = flurry(false);
FX.chalkboard = flurry(true);

const BG = {
  classic: "#2f5d62", kraft: "#6b4a2f", chalkboard: "#5a3d28", midnight: "#150e13",
  wisteria: "#f4efff", tide: "#eaf7f8", sage: "#f1f5e9",
};

// Draw the effect over the page, and call apply() halfway, while the screen is covered
export function playFx(theme, origin, apply) {
  const isReduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const W = innerWidth, H = innerHeight, dpr = Math.min(2, devicePixelRatio || 1);
  const canvas = document.createElement("canvas");
  canvas.className = "fx-canvas";
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);
  document.body.append(canvas);

  const duration = isReduced ? 450 : END;
  const swapAt = isReduced ? duration * 0.5 : SWAP;
  const draw = isReduced
    ? (c, t) => {
        const p = Math.min(1, t / duration);
        const alpha = Math.sin(p * Math.PI) * 0.6;
        const grad = c.createRadialGradient(origin.x, origin.y, 0, origin.x, origin.y, Math.hypot(W, H));
        grad.addColorStop(0, BG[theme]);
        grad.addColorStop(1, COLS[theme]?.[0] || BG[theme]);
        c.globalAlpha = alpha;
        c.fillStyle = grad;
        c.fillRect(0, 0, W, H);
        c.globalAlpha = 1;
      }
    : FX[theme](W, H, origin, BG[theme], COLS[theme], W < 600);
  const start = performance.now();
  let applied = false;

  function frame(now) {
    const t = now - start;
    ctx.clearRect(0, 0, W, H);
    draw(ctx, t);
    if (!applied && t >= swapAt) { applied = true; apply(); }
    if (t > duration) return canvas.remove();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
