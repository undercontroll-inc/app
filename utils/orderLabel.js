import { formatAppliance, formatUserName } from "./orders";
import { qrSvg } from "./qr";

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function orderLabelHtml(order, trackingUrl) {
  const firstName = formatUserName(order?.user).split(" ")[0];
  const device = formatAppliance(order?.appliances?.[0]);
  return `<!doctype html><html><head><meta charset="utf-8"/>
<style>
@page { size: 62mm 29mm; margin: 0; }
* { box-sizing: border-box; }
body { margin: 0; font-family: -apple-system, Helvetica, Arial, sans-serif; color: #092542; }
.label { width: 62mm; height: 29mm; padding: 2mm; display: flex; align-items: center; gap: 2.5mm; }
.qr svg { width: 25mm; height: 25mm; display: block; }
.info { flex: 1; min-width: 0; }
.os { font-size: 16pt; font-weight: 800; line-height: 1; }
.name { font-size: 9pt; font-weight: 700; margin-top: 1.5mm; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.device { font-size: 7.5pt; margin-top: 0.8mm; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.brand { font-size: 6.5pt; color: #ef7f19; font-weight: 700; margin-top: 1.2mm; letter-spacing: 0.3pt; }
</style></head><body>
<div class="label">
  <div class="qr">${qrSvg(trackingUrl, { size: 95 })}</div>
  <div class="info">
    <div class="os">OS #${escapeHtml(order?.id)}</div>
    <div class="name">${escapeHtml(firstName)}</div>
    <div class="device">${escapeHtml(device)}</div>
    <div class="brand">PELLUCI · ACOMPANHE PELO QR</div>
  </div>
</div>
</body></html>`;
}
