// Download the complete compressed sequence before enabling any interaction.
// Keep decoded bitmaps bounded separately: all 721 full-HD bitmaps would use GBs.
export async function preloadWalk(manifest, base, signal, onProgress, fetcher = fetch) {
  const total = manifest.packs.reduce((sum, pack) => sum + pack.offsets.at(-1), 0);
  const received = manifest.packs.map(() => 0);
  const packs = new Map();
  let cursor = 0;
  const report = () => onProgress(received.reduce((sum, bytes) => sum + bytes, 0), total);
  report();
  async function worker() {
    while (cursor < manifest.packs.length) {
      const index = cursor++, pack = manifest.packs[index], expected = pack.offsets.at(-1);
      let complete = false;
      for (let attempt = 0; attempt < 2 && !complete; attempt++) {
        try {
          const response = await fetcher(`${base}${pack.file}`, {signal, cache: 'force-cache'});
          if (!response.ok) throw new Error('Film download failed');
          const bytes = new Uint8Array(expected);
          let offset = 0;
          if (response.body?.getReader) {
            const reader = response.body.getReader();
            try {
              while (true) {
                const {done, value} = await reader.read();
                if (done) break;
                if (offset + value.length > expected) throw new Error('Invalid frame pack size');
                bytes.set(value, offset); offset += value.length;
                received[index] = offset; report();
              }
            } finally { reader.releaseLock(); }
          } else {
            const buffer = await response.arrayBuffer();
            if (buffer.byteLength !== expected) throw new Error('Incomplete frame pack');
            bytes.set(new Uint8Array(buffer)); offset = buffer.byteLength;
          }
          if (offset !== expected) throw new Error('Incomplete frame pack');
          for (let n = 0; n < pack.count; n++) {
            const start = pack.offsets[n], end = pack.offsets[n + 1];
            const view = new DataView(bytes.buffer, start, end - start);
            if (view.getUint32(0) !== 0x52494646 || view.getUint32(8) !== 0x57454250 ||
                view.getUint32(4, true) + 8 !== end - start) throw new Error('Invalid packed WebP');
          }
          received[index] = expected; report();
          packs.set(index, bytes.buffer); complete = true;
        } catch (error) {
          received[index] = 0;
          if (signal.aborted || attempt === 1) throw error;
        }
      }
    }
  }
  await Promise.all(Array.from({length: Math.min(3, manifest.packs.length)}, worker));
  return packs;
}
