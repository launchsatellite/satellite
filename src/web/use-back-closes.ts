import { useEffect, useRef, useSyncExternalStore } from "react";
import type { WebPlaces } from "./web-places.ts";

export const phone = "(width < 700px), (height < 500px)";

function onResize(listener: () => void): () => void {
  window.addEventListener("resize", listener);
  return () => {
    window.removeEventListener("resize", listener);
  };
}

export function useIsPhone(): boolean {
  return useSyncExternalStore(onResize, () => matchMedia(phone).matches);
}

export function useBackCloses(places: WebPlaces, isOpen: boolean, onClose: () => void): void {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  const isPhone = useIsPhone();
  useEffect(() => {
    if (!isOpen || !isPhone) return;
    places.cover();
    const stop = places.subscribe(() => {
      if (!places.isCovered()) close.current();
    });
    return () => {
      stop();
      places.uncover();
    };
  }, [places, isOpen, isPhone]);
}
