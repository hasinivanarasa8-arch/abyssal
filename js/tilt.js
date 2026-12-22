/**
 * tilt.js — Smooth 3D pointer-tracking tilt & specular glare hover effect.
 * Applied selectively to cards and buttons (intentionally skipped on the calm Network Speed view).
 */
(function () {
  const prefersReducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const bound = new WeakSet();

  function bindElement(el) {
    if (!el || bound.has(el) || prefersReducedMotion) return;
    bound.add(el);

    const isCard = el.classList.contains('tilt-card');
    const maxDeg = Number(el.dataset.tiltStrength) || (isCard ? 7 : 10);
    const liftPx = isCard ? 6 : 4;
    let rafId = null;
    let targetRx = 0;
    let targetRy = 0;
    let currentRx = 0;
    let currentRy = 0;
    let targetLift = 0;
    let currentLift = 0;
    let hovering = false;

    const glare = el.querySelector('.card-glare, .btn-glare');

    function animate() {
      const ease = hovering ? 0.16 : 0.12;
      currentRx += (targetRx - currentRx) * ease;
      currentRy += (targetRy - currentRy) * ease;
      currentLift += (targetLift - currentLift) * ease;

      const scale = hovering ? (isCard ? 1.008 : 1.04) : 1;
      el.style.transform = `perspective(1100px) translateY(${(-currentLift).toFixed(2)}px) rotateX(${currentRx.toFixed(2)}deg) rotateY(${currentRy.toFixed(2)}deg) scale(${scale})`;

      const settled =
        Math.abs(targetRx - currentRx) < 0.03 &&
        Math.abs(targetRy - currentRy) < 0.03 &&
        Math.abs(targetLift - currentLift) < 0.05;

      if (!settled || hovering) {
        rafId = requestAnimationFrame(animate);
      } else {
        rafId = null;
        if (!hovering) {
          el.style.transform = '';
        }
      }
    }

    function ensureLoop() {
      if (rafId === null) {
        rafId = requestAnimationFrame(animate);
      }
    }

    el.addEventListener('pointerenter', () => {
      hovering = true;
      el.classList.add('is-hovered');
      targetLift = liftPx;
      ensureLoop();
    });

    el.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      const px = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
      const py = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));

      targetRy = (px - 0.5) * maxDeg * 2;
      targetRx = (0.5 - py) * maxDeg * 2;
      targetLift = liftPx;

      if (glare) {
        glare.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
        glare.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
      }

      el.style.setProperty('--px', `${(px * 100).toFixed(1)}%`);
      el.style.setProperty('--py', `${(py * 100).toFixed(1)}%`);
      ensureLoop();
    });

    el.addEventListener('pointerleave', () => {
      hovering = false;
      el.classList.remove('is-hovered');
      targetRx = 0;
      targetRy = 0;
      targetLift = 0;
      ensureLoop();
    });
  }

  function scan(root = document) {
    root.querySelectorAll('.tilt-card, .tilt-item').forEach(bindElement);
  }

  window.TiltFX = { scan, bind: bindElement };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => scan());
  } else {
    scan();
  }
})();
