import { mulberry32 } from './random';

/** Small flat pizza for the collection card. */
export function paintPizzaIcon(ctx: CanvasRenderingContext2D, size: number) {
  const rand = mulberry32(0x4a4f4a4f);
  const c = size / 2;
  const r = size * 0.46;
  ctx.clearRect(0, 0, size, size);

  ctx.fillStyle = '#e2a04a';
  ctx.beginPath();
  ctx.arc(c, c, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#d4533a';
  ctx.beginPath();
  ctx.arc(c, c, r * 0.84, 0, Math.PI * 2);
  ctx.fill();

  const cheese = ctx.createRadialGradient(c - r * 0.15, c - r * 0.18, r * 0.1, c, c, r * 0.78);
  cheese.addColorStop(0, '#ffe6ad');
  cheese.addColorStop(1, '#f0c85c');
  ctx.fillStyle = cheese;
  ctx.beginPath();
  ctx.arc(c, c, r * 0.76, 0, Math.PI * 2);
  ctx.fill();

  for (let i = 0; i < 8; i += 1) {
    const angle = rand() * Math.PI * 2;
    const dist = rand() * r * 0.45;
    ctx.fillStyle = 'rgba(150, 82, 28, 0.8)';
    ctx.beginPath();
    ctx.arc(c + Math.cos(angle) * dist, c + Math.sin(angle) * dist, r * 0.035, 0, Math.PI * 2);
    ctx.fill();
  }
}
