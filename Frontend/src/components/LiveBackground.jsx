import { useEffect, useRef } from "react";
import "./LiveBackground.css";

// Interactive canvas behind the describe and review steps: drifting nodes that
// link up near each other, swirl away from the cursor, and ripple on click.
// Colours come from CSS variables, so it follows the light/dark theme.
export default function LiveBackground() {
  const canvasRef = useRef(null);
  const glowRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const glow = glowRef.current;
    const ctx = canvas.getContext("2d");
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    let w = 0;
    let h = 0;
    let nodes = [];
    let ripples = [];
    let raf = 0;
    const mouse = { x: -9999, y: -9999, active: false };

    const palette = () => {
      const css = getComputedStyle(document.documentElement);
      return {
        dot: css.getPropertyValue("--lb-dot").trim() || "rgba(10,10,10,0.35)",
        line: css.getPropertyValue("--lb-line").trim() || "10,10,10",
        hot: css.getPropertyValue("--lb-hot").trim() || "13,122,95",
        rest: parseFloat(css.getPropertyValue("--lb-rest")) || 0.14,
      };
    };
    let colors = palette();

    const resize = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.round(Math.min(110, (w * h) / 14000));
      nodes = Array.from({ length: count }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        vx: (Math.random() - 0.5) * 0.35,
        vy: (Math.random() - 0.5) * 0.35,
        r: Math.random() * 1.6 + 0.8,
      }));
    };

    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      const linkDist = 130;

      for (const n of nodes) {
        // Swirl around the cursor: push away and add a tangential spin.
        const dx = n.x - mouse.x;
        const dy = n.y - mouse.y;
        const d2 = dx * dx + dy * dy;
        if (mouse.active && d2 < 200 * 200) {
          const d = Math.sqrt(d2) || 1;
          const f = (1 - d / 200) * 0.9;
          n.vx += (dx / d) * f * 0.35 + (-dy / d) * f * 0.25;
          n.vy += (dy / d) * f * 0.35 + (dx / d) * f * 0.25;
        }
        for (const rp of ripples) {
          const rx = n.x - rp.x;
          const ry = n.y - rp.y;
          const rd = Math.sqrt(rx * rx + ry * ry) || 1;
          if (Math.abs(rd - rp.r) < 24) {
            n.vx += (rx / rd) * 1.4 * rp.life;
            n.vy += (ry / rd) * 1.4 * rp.life;
          }
        }
        n.vx *= 0.965;
        n.vy *= 0.965;
        n.vx += (Math.random() - 0.5) * 0.02;
        n.vy += (Math.random() - 0.5) * 0.02;
        n.x += n.vx;
        n.y += n.vy;
        if (n.x < -20) n.x = w + 20;
        if (n.x > w + 20) n.x = -20;
        if (n.y < -20) n.y = h + 20;
        if (n.y > h + 20) n.y = -20;
      }

      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d < linkDist) {
            const mx = (a.x + b.x) / 2 - mouse.x;
            const my = (a.y + b.y) / 2 - mouse.y;
            const near = mouse.active && mx * mx + my * my < 180 * 180;
            const alpha = (1 - d / linkDist) * (near ? 0.8 : colors.rest);
            ctx.strokeStyle = `rgba(${near ? colors.hot : colors.line},${alpha})`;
            ctx.lineWidth = near ? 1.2 : 0.8;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
      }

      ctx.fillStyle = colors.dot;
      for (const n of nodes) {
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
        ctx.fill();
      }

      ripples = ripples.filter((rp) => rp.life > 0.02);
      for (const rp of ripples) {
        ctx.strokeStyle = `rgba(${colors.hot},${rp.life * 0.6})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
        ctx.stroke();
        rp.r += 6;
        rp.life *= 0.94;
      }
    };

    const loop = () => {
      draw();
      raf = requestAnimationFrame(loop);
    };

    const onMove = (e) => {
      mouse.x = e.clientX;
      mouse.y = e.clientY;
      mouse.active = true;
      glow.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0)`;
      glow.style.opacity = "1";
    };
    const onLeave = () => {
      mouse.active = false;
      glow.style.opacity = "0";
    };
    const onDown = (e) => {
      if (e.target.closest("button, a, input, textarea, select, label")) return;
      ripples.push({ x: e.clientX, y: e.clientY, r: 4, life: 1 });
    };
    const onVisibility = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden && !reduce) raf = requestAnimationFrame(loop);
    };
    const themeWatch = new MutationObserver(() => {
      colors = palette();
      if (reduce) draw();
    });

    resize();
    if (reduce) draw();
    else raf = requestAnimationFrame(loop);

    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerleave", onLeave);
    window.addEventListener("pointerdown", onDown, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("pointerdown", onDown);
      document.removeEventListener("visibilitychange", onVisibility);
      themeWatch.disconnect();
    };
  }, []);

  return (
    <div className="live-bg" aria-hidden="true">
      <canvas ref={canvasRef} />
      <div ref={glowRef} className="live-glow" />
    </div>
  );
}
