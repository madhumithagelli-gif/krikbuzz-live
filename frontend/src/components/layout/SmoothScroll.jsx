import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigationType } from "react-router-dom";
import { ReactLenis } from "lenis/react";

function readReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export default function SmoothScroll({ children }) {
  const lenisRef = useRef(null);
  const positions = useRef(new Map());
  const location = useLocation();
  const navigationType = useNavigationType();
  const [reducedMotion, setReducedMotion] = useState(readReducedMotion);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updatePreference = () => setReducedMotion(media.matches);
    media.addEventListener("change", updatePreference);
    return () => media.removeEventListener("change", updatePreference);
  }, []);

  useEffect(() => {
    const savedPositions = positions.current;
    const lenis = lenisRef.current?.lenis;
    const savedPosition = savedPositions.get(location.key);
    const destination =
      navigationType === "POP" && Number.isFinite(savedPosition)
        ? savedPosition
        : location.hash
          ? document.getElementById(location.hash.slice(1))
          : 0;

    if (destination) {
      lenis?.scrollTo(destination, { immediate: reducedMotion });
    } else {
      lenis?.scrollTo(0, { immediate: true });
    }

    return () => {
      savedPositions.set(location.key, window.scrollY);
    };
  }, [location.key, location.hash, navigationType, reducedMotion]);

  return (
    <ReactLenis
      root
      ref={lenisRef}
      options={{
        autoRaf: true,
        smoothWheel: !reducedMotion,
        syncTouch: false,
        lerp: reducedMotion ? 1 : 0.1,
      }}
    >
      {children}
    </ReactLenis>
  );
}
