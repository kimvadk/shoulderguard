// Отчёт: сколько раз кто-то подглядывал и сколько секунд.
// На защиту не влияет, только считает.
import { createBlurTimer } from "./logic.js";

export function createPeekReport(config) {
  // «Подглядывание» определяется по тем же правилам, что и размытие:
  // посторонний смотрит дольше blurAfterMs
  const timer = createBlurTimer(config);
  let count = 0;
  let watchedMs = 0;
  let pendingMs = 0; // посторонний смотрит, но ещё недолго
  let quietMs = 0;
  let wasPeeking = false;
  let lastTime = null;

  return function update(strangerLooking, now) {
    // Если вкладка была свёрнута, этот промежуток не считаем целиком
    const passed = lastTime === null ? 0 : Math.min(now - lastTime, 500);
    lastTime = now;
    const peeking = timer(strangerLooking, now);

    if (strangerLooking) {
      pendingMs += passed;
      quietMs = 0;
    } else {
      quietMs += passed;
      if (!peeking && quietMs > config.ignoreGapMs) pendingMs = 0;
    }
    if (peeking) {
      if (!wasPeeking) count++;
      watchedMs += pendingMs;
      pendingMs = 0;
    }
    wasPeeking = peeking;
    return { peeking, count, seconds: watchedMs / 1000 };
  };
}
