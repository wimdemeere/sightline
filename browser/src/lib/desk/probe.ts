export function probeVideo(url: string, fallbackDuration = 0, timeoutMs = 0) {
  return new Promise<{ duration: number; width: number; height: number }>((resolve, reject) => {
    const video = document.createElement("video");
    video.preload = "auto";
    video.muted = true;
    video.playsInline = true;
    let settled = false;
    const stop = () => {
      video.onerror = null;
      video.onloadedmetadata = null;
      video.onloadeddata = null;
      video.removeAttribute("src");
      video.load();
    };
    const finish = (duration: number) => {
      if (settled) return;
      if (!video.videoWidth || !video.videoHeight) {
        settled = true;
        stop();
        reject(new Error("Could not read that video."));
        return;
      }
      settled = true;
      resolve({ duration, width: video.videoWidth, height: video.videoHeight });
    };
    const fail = () => {
      if (settled) return;
      settled = true;
      stop();
      reject(new Error("Could not read that video."));
    };
    if (timeoutMs > 0) {
      window.setTimeout(() => {
        if (!video.videoWidth) fail();
      }, timeoutMs);
    }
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
    const readDuration = (done: (duration: number) => void) => {
      if (Number.isFinite(video.duration) && video.duration > 0 && video.duration !== Infinity) {
        done(video.duration);
        return;
      }
      const onSeeked = () => {
        video.removeEventListener("seeked", onSeeked);
        const duration = Number.isFinite(video.currentTime) ? video.currentTime : fallbackDuration;
        done(duration || fallbackDuration);
      };
      video.addEventListener("seeked", onSeeked);
      window.setTimeout(() => {
        video.removeEventListener("seeked", onSeeked);
        done(fallbackDuration);
      }, 1200);
      try {
        video.currentTime = 1e10;
      } catch {
        done(fallbackDuration);
      }
    };
    video.src = url;
  });
}