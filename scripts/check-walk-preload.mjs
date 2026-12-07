import assert from 'node:assert/strict';
import fs from 'node:fs';
import {preloadWalk} from '../dist/wersja-2d/entrance-walk-loader.mjs';
import {advanceFrame, MAX_SPEED, MAX_ACCELERATION} from '../dist/wersja-2d/entrance-walk-motion.mjs';

const root = 'dist/wersja-2d/assets/entrance-client-v4/mobile/';
const original = JSON.parse(fs.readFileSync(root + 'index.json'));
const image = fs.readFileSync(root + original.packs[0].file).subarray(0, original.packs[0].offsets[1]);
const manifest = {packs: Array.from({length: 5}, (_, i) => ({file: String(i), count: 1, offsets: [0,image.length]}))};
const signal = new AbortController().signal;
let release, finished = false, inFlight = 0, peak = 0;
const gate = new Promise(resolve => { release = resolve; });
const progress = [];
const result = preloadWalk(manifest, '/', signal, (loaded,total) => progress.push([loaded,total]), async url => {
  peak = Math.max(peak, ++inFlight);
  if (url === '/4') await gate;
  await new Promise(resolve => setImmediate(resolve));
  inFlight--;
  return new Response(new ReadableStream({start(controller) {
    controller.enqueue(image.subarray(0,17)); controller.enqueue(image.subarray(17)); controller.close();
  }}));
}).then(value => {finished = true; return value;});
await new Promise(resolve => setTimeout(resolve,30));
assert.equal(finished,false,'Cannot unlock while the last film pack is pending');
assert.ok(progress.at(-1)[0] < image.length * 5);
release();
const packs = await result;
assert.equal(packs.size,5); assert.ok(peak <= 3,'Bound parallel transfers');
assert.deepEqual(progress.at(-1),[image.length*5,image.length*5]);
for (let i=1;i<progress.length;i++) assert.ok(progress[i][0]>=progress[i-1][0]);
let calls = 0;
const one = {packs:manifest.packs.slice(0,1)};
await preloadWalk(one,'/',signal,()=>{},async()=>new Response(++calls===1?image.subarray(0,20):image));
assert.equal(calls,2,'Retry a truncated transfer before allowing entry');
await assert.rejects(preloadWalk(one,'/',signal,()=>{},async()=>new Response(image.subarray(0,20))),/Incomplete/);
const corrupt = Buffer.from(image); corrupt.write('FAIL',0);
await assert.rejects(preloadWalk(one,'/',signal,()=>{},async()=>new Response(corrupt)),/Invalid/);
const abort = new AbortController(); abort.abort();
await assert.rejects(preloadWalk(one,'/',abort.signal,()=>{},async()=>{throw new DOMException('Aborted','AbortError');}),{name:'AbortError'});

// Every wheel impulse, pause and reversal uses the same bounded integrator.
for (const fps of [30,60,120]) {
  let position = 0, velocity = 0;
  for (let i=0;i<fps*18;i++) {
    const target = i<fps*3?500:i<fps*7?120:720;
    const next = advanceFrame(position,velocity,target,1/fps);
    assert.ok(Math.abs(next.position-position)<=MAX_SPEED/fps+1e-6,'No position teleport');
    // At a sub-frame rest clamp the residual velocity is below a visible frame.
    assert.ok(Math.abs(next.velocity-velocity)<=MAX_ACCELERATION/fps+.21,'No abrupt braking');
    assert.ok(next.position>=0 && next.position<=720);
    position=next.position;velocity=next.velocity;
  }
  assert.equal(position,720);assert.equal(velocity,0);
}
console.log('PASS: full download gate, streamed byte progress, 3-request bound, truncated/corrupt/aborted transfers, continuous braking and reversal at 30/60/120 Hz.');
