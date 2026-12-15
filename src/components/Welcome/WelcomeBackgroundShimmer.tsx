import { useEffect, useRef } from "react";
import type { WelcomeBackgroundMotion } from "../../services/appSettings";

const SHIMMER_LAYERS = [0, 1, 2, 3];

function randomBetween(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

export default function WelcomeBackgroundShimmer({ motion }: { motion: WelcomeBackgroundMotion }) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || motion === "off") return;

    const animations = new Set<Animation>();

    function startPulse(layer: HTMLElement, delay: number) {
      layer.style.setProperty("--welcome-cluster-x", `${randomBetween(0, 100)}%`);
      layer.style.setProperty("--welcome-cluster-y", `${randomBetween(0, 100)}%`);
      const pulse = layer.animate(
        [
          { opacity: 0, easing: "ease-in-out" },
          { opacity: randomBetween(0.24, 0.95), offset: randomBetween(0.35, 0.65), easing: "ease-in-out" },
          { opacity: 0 },
        ],
        { duration: randomBetween(2700, 6700), delay },
      );
      animations.add(pulse);
      void pulse.finished.then(() => {
        if (animations.delete(pulse)) startPulse(layer, randomBetween(250, 2300));
      }, () => {
        animations.delete(pulse);
      });
    }

    container.querySelectorAll<HTMLElement>(".welcome-shimmer-cluster").forEach((layer, index) => {
      startPulse(layer, randomBetween(100, 850) * index);
    });
    return () => {
      for (const pulse of animations) pulse.cancel();
      animations.clear();
    };
  }, [motion]);

  if (motion === "off") return null;

  return (
    <div ref={containerRef} className="welcome-shimmer" aria-hidden="true">
      {SHIMMER_LAYERS.map((layer) => <div key={layer} className="welcome-shimmer-cluster" />)}
    </div>
  );
}
