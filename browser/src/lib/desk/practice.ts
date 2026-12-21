function limb(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, width: number) {
  ctx.strokeStyle = "#f4f0e6";
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function drawFrame(ctx: CanvasRenderingContext2D, width: number, height: number, progress: number) {
  const bend = Math.sin(progress * Math.PI);
  ctx.fillStyle = "#141311";
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = "#2a2723";
  ctx.lineWidth = 1;
  for (let x = 80; x < width; x += 80) {
    ctx.beginPath();
    ctx.moveTo(x, 40);
    ctx.lineTo(x, height - 40);
    ctx.stroke();
  }
  ctx.strokeStyle = "#e0a34a";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(48, height - 70);
  ctx.lineTo(width - 48, height - 70);
  ctx.stroke();

  const ankleX = 560;
  const ankleY = height - 78;
  const kneeX = 520 - bend * 36;
  const kneeY = ankleY - 120 + bend * 48;
  const hipX = 470 - bend * 20;
  const hipY = kneeY - 130 + bend * 10;
  const shoulderX = hipX + 8;
  const shoulderY = hipY - 150;
  const headX = shoulderX + 6;
  const headY = shoulderY - 48;
  const handX = shoulderX + 90;
  const handY = shoulderY + 70 + bend * 20;

  limb(ctx, ankleX, ankleY, kneeX, kneeY, 10);
  limb(ctx, kneeX, kneeY, hipX, hipY, 12);
  limb(ctx, hipX, hipY, shoulderX, shoulderY, 14);
  limb(ctx, shoulderX, shoulderY, handX, handY, 8);
  ctx.fillStyle = "#f4f0e6";
  ctx.beginPath();
  ctx.arc(headX, headY, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#a39c90";
  ctx.font = "600 22px Instrument Sans, sans-serif";
  ctx.fillText("Practice clip", 48, 64);
}

export async function makePracticeClip() {
  const width = 960;
  const height = 540;
  const fps = 30;
  const frames = fps * 4;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not draw the practice clip.");
  const stream = canvas.captureStream(fps);
  const mime = MediaRecorder.isTypeSupported("video/webm;codecs=vp8")
    ? "video/webm;codecs=vp8"
    : "video/webm";
  const recorder = new MediaRecorder(stream, { mimeType: mime });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size) chunks.push(event.data);
  };
  const stopped = new Promise<Blob>((resolve) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType || "video/webm" }));
  });
  recorder.start();
  for (let frame = 0; frame < frames; frame += 1) {
    drawFrame(ctx, width, height, frame / (frames - 1));
    await new Promise((resolve) => window.setTimeout(resolve, 1000 / fps));
  }
  recorder.stop();
  const blob = await stopped;
  return { blob, duration: 4, width, height, fps };
}
