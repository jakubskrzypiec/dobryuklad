const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const source = process.argv[2];
if (!source || !fs.existsSync(source)) throw new Error('Pass the folder containing the selected generated PNGs.');
const manifestPath = process.argv[3] ? path.resolve(process.argv[3]) : path.resolve(__dirname,'../references/house-interludes-20261208.json');
const selection = JSON.parse(fs.readFileSync(manifestPath,'utf8'));
for (const image of selection.images) {
  const file = path.join(source,image.sourceName);
  const output = path.resolve(__dirname,'../dist/wersja-2d/assets',image.asset);
  const result = spawnSync('ffmpeg',['-hide_banner','-loglevel','error','-i',file,'-frames:v','1','-c:v','libwebp','-quality','90','-compression_level','6','-y',output],{stdio:'inherit'});
  if (result.status !== 0) throw new Error(`Failed to prepare ${image.asset}`);
  console.log(`${image.sourceName} → ${image.asset}`);
}
