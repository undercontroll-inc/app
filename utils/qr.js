import QRCode from "qrcode";

export function qrMatrix(text) {
  const { modules } = QRCode.create(String(text), { errorCorrectionLevel: "M" });
  return { size: modules.size, isDark: (row, col) => Boolean(modules.get(row, col)) };
}

export function qrPath(text, margin = 2) {
  const { size, isDark } = qrMatrix(text);
  const parts = [];
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      if (isDark(row, col)) parts.push(`M${col + margin} ${row + margin}h1v1h-1z`);
    }
  }
  return { path: parts.join(""), viewBox: size + margin * 2 };
}

export function qrSvg(text, { color = "#092542", size = 120 } = {}) {
  const { path, viewBox } = qrPath(text);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${viewBox} ${viewBox}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#ffffff"/><path d="${path}" fill="${color}"/></svg>`;
}
