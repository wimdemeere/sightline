export function probeVideo(url: string, fallbackDuration = 0, timeoutMs = 0) {
  return new Promise<{ duration: number; width: number; height: number }>((resolve, reject) => {
    const video = document.createElement("video");
    video.preload = "auto";
    video.muted = true;
    video.playsInline = true;
    let settled = false;
    let readingDuration = false;
    let mainTimer = 0;
    let seekTimer = 0;
    let onSeekedRef: (() => void) | null = null;

    const stop = () => {
      if (mainTimer) {
        window.clearTimeout(mainTimer);
        mainTimer = 0;
      }
      if (seekTimer) {
        window.clearTimeout(seekTimer);
        seekTimer = 0;
      }
      if (onSeekedRef) {
        video.removeEventListener("seeked", onSeekedRef);
        onSeekedRef = null;
      }
      video.onerror = null;
      video.onloadedmetadata = null;
      video.onloadeddata = null;
      video.removeAttribute("src");
      video.load();
    };

    const finish = (duration: number) => {
      if (settled) return;
      const width = video.videoWidth;
      const height = video.videoHeight;
      settled = true;
      stop();
      if (!width || !height) {
        reject(new Error("Could not read that video."));
        return;
      }
      resolve({ duration, width, height });
    };

    const fail = () => {
      if (settled) return;
      settled = true;
      stop();
      reject(new Error("Could not read that video."));
    };

    if (timeoutMs > 0) {
      mainTimer = window.setTimeout(() => {
        if (!video.videoWidth) fail();
      }, timeoutMs);
    }

    const readDuration = (done: (duration: number) => void) => {
      if (settled || readingDuration) return;
      readingDuration = true;
      if (Number.isFinite(video.duration) && video.duration > 0 && video.duration !== Infinity) {
        done(video.duration);
        return;
      }
      const onSeeked = () => {
        if (onSeekedRef) {
          video.removeEventListener("seeked", onSeekedRef);
          onSeekedRef = null;
        }
        if (seekTimer) {
          window.clearTimeout(seekTimer);
          seekTimer = 0;
        }
        const duration = Number.isFinite(video.currentTime) ? video.currentTime : fallbackDuration;
        done(duration || fallbackDuration);
      };
      onSeekedRef = onSeeked;
      video.addEventListener("seeked", onSeeked);
      seekTimer = window.setTimeout(() => {
        if (onSeekedRef) {
          video.removeEventListener("seeked", onSeekedRef);
          onSeekedRef = null;
        }
        seekTimer = 0;
        done(fallbackDuration);
      }, 1200);
      try {
        video.currentTime = 1e10;
      } catch {
        done(fallbackDuration);
      }
    };

    video.onerror = fail;
    video.onloadedmetadata = () => {
      if (!video.videoWidth || !video.videoHeight) return;
      readDuration(finish);
    };
    video.onloadeddata = () => {
      if (!video.videoWidth || !video.videoHeight) {
        fail();
        return;
      }
      readDuration(finish);
    };
    video.src = url;
  });
}
