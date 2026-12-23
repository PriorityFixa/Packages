/* Draws a QR code as a black and white PNG. WhatsApp does not accept SVG pictures. */
import qrcode from "qrcode-generator";

const CRC = new Uint32Array(256).map((_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n;
});
function crc32(bytes) {
    let c = 0xffffffff;
    for (const b of bytes) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length);
    out.set(new TextEncoder().encode(type), 4);
    out.set(data, 8);
    view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
}

export async function qrPng(text, scale = 10) {
    const qr = qrcode(0, "M");
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    const quiet = 4;                       // white border scanners need
    const size = (n + quiet * 2) * scale;
    const rowBytes = 1 + Math.ceil(size / 8);
    const raw = new Uint8Array(rowBytes * size);
    for (let y = 0; y < size; y += scale) {
        const row = raw.subarray(y * rowBytes, (y + 1) * rowBytes);
        row.fill(255, 1);
        const my = y / scale - quiet;
        if (my >= 0 && my < n) for (let mx = 0; mx < n; mx++) {
            if (!qr.isDark(my, mx)) continue;
            const x0 = (mx + quiet) * scale;
            for (let x = x0; x < x0 + scale; x++) row[1 + (x >> 3)] &= ~(128 >> (x & 7));
        }
        for (let k = 1; k < scale; k++) raw.set(row, (y + k) * rowBytes);
    }
    const packed = new Uint8Array(await new Response(
        new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
    const head = new Uint8Array(13);
    const v = new DataView(head.buffer);
    v.setUint32(0, size); v.setUint32(4, size);
    head[8] = 1;                           // 1 bit per pixel, greyscale
    return new Uint8Array(await new Blob([
        new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
        chunk("IHDR", head), chunk("IDAT", packed), chunk("IEND", new Uint8Array(0))
    ]).arrayBuffer());
}
