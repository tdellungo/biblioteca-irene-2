const { intercettaAccesso } = require('./accesso-mock.cjs');
const {chromium}=require('playwright');
const fs=require('fs/promises');const assert=require('node:assert/strict');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
(async()=>{
const b=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,timeout:15000});
try {
const c=await b.newContext({timezoneId:'Europe/Rome', hasTouch:true});const p=await c.newPage();
const errors=[];p.on('pageerror',e=>errors.push(e.message));
await p.route('**/*',async r=>{
 if (await intercettaAccesso(r)) return;
 const u=new URL(r.request().url());
 if(u.hostname==='irenus.test') {
 const path=u.pathname==='/'?'index.html':u.pathname.slice(1);
 try {const body=await fs.readFile(root+'/'+path);return r.fulfill({body,contentType:path.endsWith('.html')?'text/html':path.endsWith('.css')?'text/css':'text/javascript'});}catch{return r.fulfill({status:404,body:''});}
 }
 if(u.hostname==='www.gstatic.com') {
 const body=u.pathname.endsWith('firebase-app.js')?'export const initializeApp=()=>({});':`
 window.scritture=[]; window.letture=0;
 const copie=[
 {id:'a',titolo:'Positiva',stato:'ceduto',dataAcquisto:'2026-01-15',dataCessione:'2026-02-10',prezzoAcquisto:10,prezzoCessione:30},
 {id:'b',titolo:'Negativa',stato:'ceduto',dataAcquisto:'2026-02-03',dataCessione:'2026-02-11',prezzoAcquisto:20,prezzoCessione:5},
 {id:'c',titolo:'Gratuita',stato:'ceduto',dataAcquisto:'2026-02-12',dataCessione:'2026-02-13',prezzoAcquisto:0,prezzoCessione:10}];

 export const getFirestore=()=>({}); export const collection=()=>({});
 export const getDocsFromServer=async()=>{window.letture++;return ({docs:copie.map(copia=>({id:copia.id,data:()=>({...copia})}))});};
 export const doc=(...args)=>args;
 export const updateDoc=async(ref,dati)=>{window.scritture.push({tipo:'update',ref,dati});};
 export const addDoc=async(ref,dati)=>{window.scritture.push({tipo:'add',dati});await new Promise(r=>setTimeout(r,400));return {id:'nuova'};};`;
 return r.fulfill({body,contentType:'text/javascript'});
 }
 throw new Error('Richiesta esterna vietata: '+u.hostname);
});
await p.clock.install({time:new Date('2026-02-15T12:00:00Z')});
await p.goto('http://irenus.test/');await p.locator('.libro').first().waitFor();
const touch = await c.newCDPSession(p);
async function gesto(superficie, dx) {
 await superficie.scrollIntoViewIfNeeded();
 const box = await superficie.boundingBox();
 const x = Math.round(box.x + box.width / 2);
 const y = Math.round(box.y + box.height / 2);
 await touch.send('Input.dispatchTouchEvent', { type:'touchStart', touchPoints:[{ x, y }] });
 for (const passo of [0.35, 0.7, 1]) {
  await touch.send('Input.dispatchTouchEvent', { type:'touchMove', touchPoints:[{ x: x + dx * passo, y }] });
 }
 await touch.send('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] });
}
const riepilogo = p.locator('#riepilogo-ricavi');
await p.locator('#apri-ricavi').click();
assert.match(await riepilogo.innerText(), /febbraio 2026.*Hai venduto 3 copie.*45 €.*50 %/s);
await p.setViewportSize({ width: 390, height: 850 });
await gesto(riepilogo.locator('#apri-grafico-ricavi'), -75);
assert.match(await riepilogo.innerText(), /gennaio 2026.*Hai venduto 0 copie.*0 €.*Non calcolabile/s);
await riepilogo.locator('#apri-grafico-ricavi').click();
assert.equal(await p.locator('#andamento-economia svg').count(), 1);
assert.equal(await p.locator('#andamento-economia table').count(), 0);
assert.equal(await p.locator('#andamento-economia input[type="range"]').getAttribute('max'), '30');
await p.locator('#btn-indietro').click();
assert.match(await riepilogo.innerText(), /gennaio 2026/);
await p.locator('#btn-indietro').click();
await p.locator('#btn-inizio').click();
await p.getByRole('button',{name:'Cruscotto',exact:true}).click();
const card = k => p.locator(`[data-indicatore="${k}"]`);
const valore = k => card(k).locator('strong').innerText();
const apri = k => card(k).locator('.apri-dettaglio-economia').click();
const grafico = p.locator('#andamento-economia .grafico-economico');
const cursore = grafico.getByRole('slider');
const punti = grafico.locator('.dettagli-temporali button');
async function punto(indice) {
 await cursore.fill(String(indice));
 return punti.first().innerText();
}
const indietro = p.locator('#btn-indietro');
const letture = await p.evaluate(() => letture);
assert.equal(await p.locator('#indicatori-economia article:visible').count(), 5);
assert.equal(await p.locator('#dettaglio-economia').isVisible(), false);
assert.deepEqual(await Promise.all(['ricavi','acquisti','margine','roi','cassa'].map(valore)),
 ['45 €','20 €','15 €','50 %','25 €']);
assert.equal(await card('ricavi').locator('small').innerText(), '3 copie vendute');
assert.equal(await card('acquisti').locator('small').innerText(), '2 copie acquistate');

await apri('ricavi');
assert.equal(await p.locator('#titolo-dettaglio-economia').innerText(), 'Ricavi');
assert.equal(await p.locator('#riepilogo-economia').isVisible(), false);
assert.equal(await grafico.locator('svg path').count(), 2);
assert.equal(await cursore.getAttribute('max'), '14');
for (const [indice, importo] of [[9, '30'], [10, '35'], [11, '35'], [12, '45'], [14, '45']]) {
 assert.match(await punto(indice), new RegExp(` · ${importo} €$`));
}
await punto(10);
await punti.first().click();
assert.equal(await p.locator('.libro').count(), 2);
assert.equal(await p.locator('[data-campo="inizio"]').inputValue(), '2026-02-01');
assert.equal(await p.locator('[data-campo="fine"]').inputValue(), '2026-02-11');
await p.locator('[data-campo="fine"]').fill('2026-02-15');
assert.equal(await p.locator('.libro').count(), 3);
await p.getByRole('button',{name:'Cancella filtro economico'}).click();
await indietro.click();
assert.equal(await p.locator('#dettaglio-economia').isVisible(), true);
await indietro.click();
assert(await card('ricavi').locator('button').first().evaluate(el => el === document.activeElement));

for (const width of [1280,390,320]) {
 await p.setViewportSize({width,height:850});
 assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}
const superficie = card('ricavi').locator('.apri-dettaglio-economia');
await gesto(superficie, -60);
assert.match(await card('ricavi').innerText(), /gennaio 2026/);
assert.match(await card('acquisti').innerText(), /febbraio 2026/);
assert.equal(await p.locator('#dettaglio-economia').isVisible(), false);
assert.equal(await card('ricavi').locator('small').innerText(), '0 copie vendute');
await apri('ricavi');
assert.equal(await cursore.getAttribute('max'), '30');
assert.match(await p.locator('#andamento-economia').innerText(), /gennaio 2026/);
assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
await indietro.click();
await gesto(superficie, 60);
assert.match(await card('ricavi').innerText(), /febbraio 2026/);

await p.locator('#periodo-tipo').selectOption('anno');
assert.equal(await valore('acquisti'), '30 €');
await apri('acquisti');
assert.equal(await cursore.getAttribute('max'), '1');
assert.match(await punto(0), / · 10 €$/);
assert.match(await punto(1), / · 30 €$/);
await indietro.click();
await card('acquisti').getByRole('button',{name:'Periodo precedente per Acquisti'}).click();
assert.match(await card('acquisti').innerText(), /2025/);
assert.match(await card('ricavi').innerText(), /2026/);
await p.locator('#periodo-tipo').selectOption('mese');
await apri('cassa');
assert.match(await punto(8), / · -20 €$/);
assert.match(await punto(14), / · 25 €$/);
await indietro.click();
await apri('roi');
assert.match(await punto(14), / · 50 %$/);
await indietro.click();
await apri('margine');
assert.match(await punto(14), / · 15 €$/);
await indietro.click();

await p.evaluate(() => document.dispatchEvent(new CustomEvent('irenus:catalogo',{detail:[
 {id:'nota',stato:'ceduto',dataAcquisto:'2026-01-01',dataCessione:'2026-02-01',prezzoAcquisto:10,prezzoCessione:30},
 {id:'ignota',stato:'ceduto',dataAcquisto:'2026-01-01',dataCessione:'2026-02-01'}
]})));
assert.equal(await valore('ricavi'), 'Non calcolabile');
assert.equal(await card('ricavi').locator('small').innerText(), '2 copie vendute');
await p.locator('#periodo-tipo').selectOption('anno');
assert.equal(await valore('ricavi'), '30 € · parziale');
await apri('ricavi');
assert.match(await p.locator('#andamento-economia').innerText(),/Differenza: non calcolabile/);
assert.equal(await p.evaluate(() => scritture.length), 0);
assert.equal(await p.evaluate(() => letture), letture);
assert.deepEqual(errors,[]);
console.log('PASS Economia Chromium: cinque riquadri, quantità, swipe, periodi indipendenti, grafici cumulati, confronti, filtri, ritorno e dati parziali.');
}finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
