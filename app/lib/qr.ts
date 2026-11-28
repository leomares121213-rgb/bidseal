/**
 * Pure client/server SVG QR code generator using `qrcode-generator`.
 */
import qrcode from "qrcode-generator";

export function createQrSvgDataUrl(text: string, cellSize = 4, margin = 2): string {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const svg = qr.createSvgTag({ cellSize, margin, scalable: true });
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
