/* Draws a QR code as a PNG. WhatsApp only accepts 8-bit RGB or RGBA pictures: no SVG, no greyscale. */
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

export async function qrPng(text, scale = 8) {
    const qr = qrcode(0, "M");
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    const quiet = 4;                       // white border scanners need
    const size = (n + quiet * 2) * scale;
    const rowBytes = 1 + size * 3;         // a filter byte, then red, green, blue for each pixel
    const raw = new Uint8Array(rowBytes * size);
    for (let y = 0; y < size; y += scale) {
        const start = y * rowBytes;
        raw.fill(255, start + 1, start + rowBytes);
        const my = y / scale - quiet;
        if (my >= 0 && my < n) for (let mx = 0; mx < n; mx++) {
            if (!qr.isDark(my, mx)) continue;
            const from = start + 1 + (mx + quiet) * scale * 3;
            raw.fill(0, from, from + scale * 3);
        }
        // The rest of this row of squares: filter 2 with zeros means "same as the line above".
        for (let k = 1; k < scale; k++) raw[start + k * rowBytes] = 2;
    }
    const packed = new Uint8Array(await new Response(
        new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
    const head = new Uint8Array(13);
    const v = new DataView(head.buffer);
    v.setUint32(0, size); v.setUint32(4, size);
    head[8] = 8; head[9] = 2;              // 8-bit RGB
    return new Uint8Array(await new Blob([
        new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
        chunk("IHDR", head), chunk("IDAT", packed), chunk("IEND", new Uint8Array(0))
    ]).arrayBuffer());
}
