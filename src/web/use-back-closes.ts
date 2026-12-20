import { useEffect, useRef } from "react";
import type { WebPlaces } from "./web-places.ts";

export const phone = "(width < 700px), (height < 500px)";

export function useBackCloses(places: WebPlaces, isOpen: boolean, onClose: () => void): void {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  useEffect(() => {
    if (!isOpen || !matchMedia(phone).matches) return;
    places.cover();
    const stop = places.subscribe(() => {
      if (!places.isCovered()) close.current();
    });
    return () => {
      stop();
      places.uncover();
    };
  }, [places, isOpen]);
}
