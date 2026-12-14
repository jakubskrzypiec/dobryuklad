import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const root=path.resolve('dist/wersja-2d');
const source=JSON.parse(fs.readFileSync('references/client-corrections-20261214.json','utf8'));
const team=JSON.parse(fs.readFileSync('references/client-materials-20261125.json','utf8')).team;
const context={window:{}};vm.runInNewContext(fs.readFileSync(path.join(root,'client-projects-data.js'),'utf8'),context);
const projects=context.window.CLIENT_PROJECTS,realizations=context.window.CLIENT_REALIZATIONS;
assert.equal(projects.length,23);assert.equal(new Set(projects.map(p=>p.id)).size,23);
assert.equal(team.length,10);
assert.deepEqual(Array.from(projects,p=>p.id),source.projects.map(p=>p.id));
assert.ok(source.projects.every((p,i)=>Number(p.sourceFolderName.match(/^\d+/)[0])===i+1),'Studio folder numbering determines order');
for(const [items,name]of [[projects,'projekty'],[realizations,'realizacje']]){
 const html=fs.readFileSync(path.join(root,name+'.html'),'utf8');
 assert.equal((html.match(/class="gallery-card client-gallery-card"/g)||[]).length,items.length);
 for(const p of items){assert.ok(p.images.length>0,p.title);assert.ok(p.cover>=0&&p.cover<p.images.length);assert.equal(new Set(p.images.map(f=>f.src)).size,p.images.length);assert.ok(html.includes('id='+p.id),p.title);}
}
for(const f of [...team,...projects.flatMap(p=>p.images),...realizations.flatMap(p=>p.images)]){
 assert.ok(f.src.startsWith('assets/client/'));
 const b=fs.readFileSync(path.join(root,f.src));assert.ok(b.length>1000);assert.equal(b.toString('ascii',8,12),'WEBP');assert.equal(b.readUInt32LE(4)+8,b.length,'Complete image file');assert.ok(f.width>0&&f.height>0&&Math.max(f.width,f.height)<=2400);
}
assert.ok(realizations.some(p=>p.id==='dom-ustka'));assert.ok(realizations.some(p=>p.id==='mieszkanie-ustka'));
for (const page of ['dist/projekt.html', 'dist/wersja-2d/projekt.html']) {
  const markup = fs.readFileSync(page, 'utf8');
  for (const control of ['prev', 'next', 'close']) {
    assert.match(markup, new RegExp('data-lightbox-' + control + ' [^>]*aria-label="[^"]+"[^>]*><svg '));
  }
}
const about=fs.readFileSync(path.join(root,'o-nas.html'),'utf8');assert.equal((about.match(/class="team-member"/g)||[]).length,8);
const home=fs.readFileSync(path.join(root,'index.html'),'utf8');
assert.equal((home.match(/class="project-slide client-project-slide"/g)||[]).length,18);
assert.equal(new Set(source.homepageFrames.map(f=>f.src)).size,9);assert.ok(!/Kurs jeden|Kurs dwa|Kurs trzy|Zdjęcie do uzupełnienia/.test(home));assert.ok(home.includes('WYBRANE PROJEKTY'));assert.ok(!home.includes('WYBRANE REALIZACJE'));
const slides=[...home.matchAll(/class="project-slide client-project-slide" href="([^"]+)"/g)].map(m=>m[1]);
assert.deepEqual(slides.slice(0,3),source.selectedProjectIds.map(id=>'projekt.html?id='+id));for(let i=3;i<slides.length;i+=3)assert.deepEqual(slides.slice(0,3),slides.slice(i,i+3));
assert.equal((home.match(/<blockquote>/g)||[]).length,4);assert.equal((home.match(/id="reviews-title"/g)||[]).length,1);assert.ok(!home.includes('Tu pojawi się')); assert.ok(home.indexOf('reviews-title')>home.indexOf('brief-compare-note'));
for(const kind of ['realization','visualization']){const p='assets/client/compare-'+kind+'-20261214.webp';assert.ok(home.includes(p));assert.ok(fs.existsSync(path.join(root,p)));}
assert.ok(!home.includes('Zdjęcie studia do uzupełnienia'));assert.ok(!home.includes('Wizualizacja studia do uzupełnienia'));
for(const n of ['index','o-nas','portfolio','projekty','realizacje','projekt']){const html=fs.readFileSync('dist/'+n+'.html','utf8');assert.ok(html.includes('<base href="./wersja-2d/">'));assert.ok(html.includes('client-materials.css?v=20261215'));assert.ok(html.includes('tel:+48663822027'));assert.ok(html.includes('mailto:biuro.dobryuklad@gmail.com'));assert.ok(!html.includes('dobryuklad.koszalin@gmail.com'));}
assert.ok(!/download_url|oaiusercontent|[?&]sig=/.test(JSON.stringify(source)),'No signed access links published');
assert.ok(!/sourceName|Jagoszewskiego|4A-10|15B-10|6-23/.test(JSON.stringify(realizations)),'Do not expose private source filenames');
console.log('PASS: '+projects.length+' projects, '+realizations.length+' realizations, selected projects, actual comparison pair, four supplied reviews, team and contact links.');
