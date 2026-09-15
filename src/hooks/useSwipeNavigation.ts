import { useEffect } from "react";

export function useSwipeNavigation(
  onBack: () => void,
  onForward: () => void,
) {
  useEffect(() => {
    let startX = 0;
    let startY = 0;
    let isTracking = false;

    const handleWheel = (event: WheelEvent) => {
      // Track only predominantly horizontal wheel/touchpad movement.
      if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) {
        return;
      }

      if (!isTracking) {
        startX = event.deltaX;
        startY = event.deltaY;
        isTracking = true;
      }

      const horizontalMovement = event.deltaX;

      if (horizontalMovement > 40) {
        onBack();
        isTracking = false;
      } else if (horizontalMovement < -40) {
        onForward();
        isTracking = false;
      }
    };

    const resetTracking = () => {
      isTracking = false;
    };

    window.addEventListener("wheel", handleWheel, {
      passive: true,
    });

    window.addEventListener("mouseup", resetTracking);

    return () => {
      window.removeEventListener("wheel", handleWheel);
      window.removeEventListener("mouseup", resetTracking);
    };
  }, [onBack, onForward]);
}