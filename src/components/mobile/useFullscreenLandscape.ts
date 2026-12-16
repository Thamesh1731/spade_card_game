"use client";

import { useCallback, useEffect, useState } from "react";

export function useFullscreenLandscape() {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isMobilePortrait, setIsMobilePortrait] = useState(false);
  const [fallbackHint, setFallbackHint] = useState<string | null>(null);

  useEffect(() => {
    const checkOrientation = () => {
      const width = window.innerWidth;
      const height = window.innerHeight;
      const isPortrait = height > width;
      const isMobileSized = Math.min(width, height) < 768;
      setIsMobilePortrait(isMobileSized && isPortrait);
    };

    const handleFullscreenChange = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element };
      setIsFullscreen(
        Boolean(document.fullscreenElement || doc.webkitFullscreenElement)
      );
    };

    checkOrientation();
    handleFullscreenChange();

    window.addEventListener("resize", checkOrientation);
    window.addEventListener("orientationchange", checkOrientation);
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    document.addEventListener("webkitfullscreenchange", handleFullscreenChange);

    return () => {
      window.removeEventListener("resize", checkOrientation);
      window.removeEventListener("orientationchange", checkOrientation);
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      document.removeEventListener(
        "webkitfullscreenchange",
        handleFullscreenChange
      );
    };
  }, []);

  const enterFullscreenAndLandscape = useCallback(async () => {
    setFallbackHint(null);
    let entered = false;

    try {
      const el = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void>;
      };
      if (el.requestFullscreen) {
        await el.requestFullscreen();
        entered = true;
      } else if (el.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
        entered = true;
      }
    } catch {
      entered = false;
    }

    try {
      const orientation = screen.orientation as ScreenOrientation & {
        lock?: (type: string) => Promise<void>;
      };
      if (orientation?.lock) {
        await orientation.lock("landscape");
      }
    } catch {
      if (!entered) {
        setFallbackHint(
          "Full-screen or auto-rotate is not supported on this browser. Please rotate your phone sideways manually."
        );
      } else {
        setFallbackHint(
          "Full-screen enabled. Please rotate your phone sideways for landscape view."
        );
      }
    }
  }, []);

  const exitFullscreen = useCallback(async () => {
    try {
      const doc = document as Document & {
        webkitExitFullscreen?: () => Promise<void>;
      };
      if (document.exitFullscreen) {
        await document.exitFullscreen();
      } else if (doc.webkitExitFullscreen) {
        await doc.webkitExitFullscreen();
      }
    } catch {
      // Ignore if already exited
    }
  }, []);

  return {
    isFullscreen,
    isMobilePortrait,
    fallbackHint,
    enterFullscreenAndLandscape,
    exitFullscreen,
  };
}
