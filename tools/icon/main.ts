// App icon: an S shape caught halfway through its half turn, over the dashed
// outline of where it will land. Render with: node tools/icon/shoot.ts
// (needs `npm run dev` on port 5350).

const c = document.getElementById('c') as HTMLCanvasElement;
const ctx = c.getContext('2d')!;
const S = 1024;
const params = new URLSearchParams(location.search);
const dark = params.get('dark') === '1';

const paper = dark ? '#19181e' : '#f3eee4';
const ink = dark ? '#ece4d6' : '#25222b';
const pink = dark ? '#c25d83' : '#ee8fb1';
const faint = dark ? 'rgba(236,228,214,0.10)' : 'rgba(37,34,43,0.10)';

ctx.fillStyle = paper;
ctx.fillRect(0, 0, S, S);

// Paper grain.
let seed = 9;
const img = ctx.getImageData(0, 0, S, S);
for (let i = 0; i < S * S; i++) {
  seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
  const v = ((seed >> 16) & 255) / 255;
  const d = (v - 0.5) * (dark ? 10 : 9);
  img.data[i * 4] += d;
  img.data[i * 4 + 1] += d;
  img.data[i * 4 + 2] += d;
}
ctx.putImageData(img, 0, 0);

const cell = 190;
const cols = 4;
const ox = (S - cell * cols) / 2;
const oy = (S - cell * cols) / 2;

// Faint grid.
ctx.strokeStyle = faint;
ctx.lineWidth = 6;
ctx.beginPath();
for (let i = 0; i <= cols; i++) {
  ctx.moveTo(ox + i * cell, oy);
  ctx.lineTo(ox + i * cell, oy + cols * cell);
  ctx.moveTo(ox, oy + i * cell);
  ctx.lineTo(ox + cols * cell, oy + i * cell);
}
ctx.stroke();

// The shape: a 2x2 middle with one arm out each side, symmetric about the board centre.
const cells: [number, number][] = [
  [1, 1],
  [2, 1],
  [1, 2],
  [2, 2],
  [0, 1],
  [3, 2],
];
const outline = (path: Path2D) => {
  const set = new Set(cells.map(([x, y]) => `${x},${y}`));
  const has = (x: number, y: number) => set.has(`${x},${y}`);
  for (const [x, y] of cells) {
    const X = ox + x * cell;
    const Y = oy + y * cell;
    if (!has(x - 1, y)) (path.moveTo(X, Y), path.lineTo(X, Y + cell));
    if (!has(x + 1, y)) (path.moveTo(X + cell, Y), path.lineTo(X + cell, Y + cell));
    if (!has(x, y - 1)) (path.moveTo(X, Y), path.lineTo(X + cell, Y));
    if (!has(x, y + 1)) (path.moveTo(X, Y + cell), path.lineTo(X + cell, Y + cell));
  }
};
const fillPath = new Path2D();
for (const [x, y] of cells) fillPath.rect(ox + x * cell, oy + y * cell, cell, cell);
const edge = new Path2D();
outline(edge);

const cx = S / 2;
const cy = S / 2;

// Where it lands: dashed.
ctx.save();
ctx.strokeStyle = ink;
ctx.globalAlpha = 0.45;
ctx.lineWidth = 12;
ctx.lineCap = 'round';
ctx.setLineDash([26, 30]);
ctx.stroke(edge);
ctx.restore();

// The shape itself, lifted and turned part of the way.
ctx.save();
ctx.translate(cx, cy);
ctx.rotate((-38 * Math.PI) / 180);
ctx.translate(-cx, -cy);
ctx.shadowColor = dark ? 'rgba(0,0,0,0.6)' : 'rgba(60,40,30,0.28)';
ctx.shadowBlur = 60;
ctx.shadowOffsetY = 26;
ctx.fillStyle = pink;
ctx.fill(fillPath);
ctx.shadowColor = 'transparent';
ctx.strokeStyle = ink;
ctx.lineWidth = 22;
ctx.lineCap = 'round';
ctx.lineJoin = 'round';
ctx.stroke(edge);
ctx.restore();

// The star it turns around.
ctx.beginPath();
ctx.arc(cx, cy, 44, 0, Math.PI * 2);
ctx.fillStyle = paper;
ctx.fill();
ctx.lineWidth = 18;
ctx.strokeStyle = ink;
ctx.stroke();

document.body.dataset.ready = '1';
