/* eslint-disable no-console */
// Hospital system (HIS / CRM) simulator for development and demos.
//
// Stands in for a hospital's own information system: receives the HL7 FHIR R4 bundles that
// MedShift360 pushes (POST /fhir), verifies their HMAC signature, and shows each incoming
// patient live on an intake screen (GET /). No dependencies; data is kept in memory only.
//
// Usage:
//   node tools/hospital-his-simulator/server.js
//   HIS_SECRET=whsec_... HIS_NAME="Meta Hospital HIS" PORT=4100 node tools/hospital-his-simulator/server.js
// Then, in the MedShift360 staff dashboard -> Hospital system, set the endpoint to
//   http://localhost:4100/fhir   and paste the secret shown there into HIS_SECRET.
const http = require('node:http');
const crypto = require('node:crypto');

const PORT = Number(process.env.PORT || 4100);
const SECRET = process.env.HIS_SECRET || '';
const NAME = process.env.HIS_NAME || 'Hospital Information System';
const MAX_KEPT = 50;
const MAX_SKEW_SECONDS = 300;

const received = [];
const clients = new Set();

function verify(headers, body) {
  if (!SECRET) return { ok: null, reason: 'No HIS_SECRET set; signature not checked' };
  const timestamp = Number(headers['x-medshift-timestamp']);
  const given = String(headers['x-medshift-signature'] || '').replace(/^sha256=/, '');
  if (!timestamp || Math.abs(Date.now() / 1000 - timestamp) > MAX_SKEW_SECONDS) return { ok: false, reason: 'Stale or missing timestamp' };
  const expected = crypto.createHmac('sha256', SECRET).update(`${timestamp}.${body}`).digest('hex');
  const ok = given.length === expected.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
  return { ok, reason: ok ? 'Signature verified' : 'Signature mismatch' };
}

/** Pulls the fields the intake screen shows out of a FHIR bundle. */
function summarise(bundle) {
  const of = (type) => (bundle.entry || []).map((e) => e.resource).filter((r) => r && r.resourceType === type);
  const patient = of('Patient')[0] || {};
  const encounter = of('Encounter')[0] || {};
  const ext = (url) => (encounter.extension || []).find((x) => x.url.endsWith(url));
  const birth = patient.birthDate ? new Date(patient.birthDate) : null;
  return {
    patient: {
      name: patient.name?.[0]?.text || 'Unknown',
      gender: patient.gender || null,
      age: birth ? Math.floor((Date.now() - birth.getTime()) / (365.25 * 86400000)) : null,
      phone: patient.telecom?.find((t) => t.system === 'phone')?.value || null,
      bloodGroup: patient.extension?.find((x) => x.url.endsWith('blood-group'))?.valueString || null,
      abha: patient.identifier?.find((i) => i.system.includes('abdm'))?.value || null,
      contacts: (patient.contact || []).map((c) => `${c.name?.text} (${c.relationship?.[0]?.text}) ${c.telecom?.[0]?.value || ''}`),
    },
    encounter: {
      reference: encounter.identifier?.[0]?.value || null,
      type: encounter.class?.display || null,
      priority: encounter.priority?.text || encounter.priority?.coding?.[0]?.display || null,
      status: encounter.status || null,
      reason: encounter.reasonCode?.[0]?.text || null,
      bed: encounter.location?.[0]?.location?.display || null,
      eta: ext('eta-minutes')?.valueInteger ?? null,
      pickup: ext('pickup-location')?.valueString || null,
    },
    findings: of('Observation').map((o) => ({ text: o.code?.text, value: o.valueBoolean })),
    conditions: of('Condition').map((c) => c.code?.text),
    allergies: of('AllergyIntolerance').map((a) => a.code?.text),
    medications: of('MedicationStatement').map((m) => [m.medicationCodeableConcept?.text, m.dosage?.[0]?.text].filter(Boolean).join(' · ')),
    documents: of('DocumentReference').map((d) => ({
      title: d.description,
      type: d.type?.text,
      url: d.content?.[0]?.attachment?.url,
      contentType: d.content?.[0]?.attachment?.contentType,
      size: d.content?.[0]?.attachment?.size,
    })),
    resourceCount: (bundle.entry || []).length,
  };
}

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${NAME} (simulator)</title>
<style>
:root{--bg:#f4f6f9;--card:#fff;--ink:#0f172a;--muted:#64748b;--line:#e2e8f0;--accent:#0f766e;--red:#dc2626}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
header{background:#0f172a;color:#fff;padding:14px 24px;display:flex;align-items:center;gap:12px}
header h1{font-size:17px;margin:0}header .sim{font-size:11px;background:#f59e0b;color:#111;border-radius:99px;padding:2px 8px;font-weight:700}
header .live{margin-left:auto;font-size:12px;color:#6ee7b7}
main{max-width:1100px;margin:0 auto;padding:20px 24px}
.empty{color:var(--muted);text-align:center;padding:60px}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:18px;margin-bottom:16px;animation:in .5s ease}
.card.new{box-shadow:0 0 0 3px #99f6e4}
@keyframes in{from{opacity:0;transform:translateY(-8px)}to{opacity:1}}
.top{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.pill{font-size:11px;font-weight:700;border-radius:99px;padding:3px 9px;background:#e2e8f0}
.EM{background:var(--red);color:#fff}.UR{background:#f97316;color:#fff}
.ok{background:#dcfce7;color:#166534}.bad{background:#fee2e2;color:#991b1b}
.time{margin-left:auto;color:var(--muted);font-size:12px}
h2{font-size:18px;margin:10px 0 2px}.sub{color:var(--muted)}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:14px;margin-top:14px}
.box{border:1px solid var(--line);border-radius:10px;padding:10px 12px}.box b{display:block;font-size:12px;color:var(--muted);font-weight:600;margin-bottom:4px;text-transform:uppercase;letter-spacing:.03em}
.allergy{color:var(--red);font-weight:700}
.docs a{display:flex;justify-content:space-between;gap:8px;padding:6px 0;border-top:1px dashed var(--line);color:var(--accent);text-decoration:none;font-weight:600}
.docs a:first-of-type{border-top:0}
details{margin-top:12px}summary{cursor:pointer;color:var(--muted);font-size:12px}
pre{background:#0f172a;color:#e2e8f0;border-radius:10px;padding:12px;overflow:auto;max-height:320px;font-size:11.5px}
</style></head><body>
<header><h1>${NAME} · Emergency &amp; admissions intake</h1><span class="sim">SIMULATOR</span><span class="live" id="live">● connecting</span></header>
<main><div id="list"><p class="empty">Waiting for patients from MedShift360…</p></div></main>
<script>
const list=document.getElementById('list');let first=true;
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const kb=n=>n?Math.max(1,Math.round(n/1024))+' KB':'';
function render(m,isNew){const s=m.summary,e=s.encounter,p=s.patient;
const pri=(e.priority||'').toLowerCase().includes('emerg')||e.priority==='Critical'?'EM':(e.priority||'').toLowerCase().includes('urg')||e.priority==='Serious'?'UR':'';
const sig=m.verification.ok===true?'<span class="pill ok">✓ '+esc(m.verification.reason)+'</span>':m.verification.ok===false?'<span class="pill bad">✗ '+esc(m.verification.reason)+'</span>':'<span class="pill">'+esc(m.verification.reason)+'</span>';
const el=document.createElement('div');el.className='card'+(isNew?' new':'');
el.innerHTML='<div class="top"><span class="pill">'+esc(m.event)+'</span>'+(e.priority?'<span class="pill '+pri+'">'+esc(e.priority)+'</span>':'')+'<span class="pill">'+esc(e.type||'')+'</span>'+sig+'<span class="time">'+new Date(m.at).toLocaleTimeString()+' · '+s.resourceCount+' FHIR resources</span></div>'+
'<h2>'+esc(p.name)+'</h2><div class="sub">'+[p.age!=null?p.age+' y':'',p.gender,p.bloodGroup?'Blood '+p.bloodGroup:'',p.phone,p.abha?'ABHA '+p.abha:''].filter(Boolean).map(esc).join(' · ')+'</div>'+
'<div class="grid">'+
'<div class="box"><b>Request '+esc(e.reference||'')+'</b>'+esc(e.reason||'')+(e.bed?'<br>'+esc(e.bed):'')+(e.eta!=null?'<br>Arriving in ~'+e.eta+' min':'')+(e.pickup?'<br><a href="https://maps.google.com/?q='+encodeURIComponent(e.pickup.split(' ')[0])+'" target="_blank">Pickup location</a>':'')+'</div>'+
(s.findings.length?'<div class="box"><b>Triage</b>'+s.findings.map(f=>esc(f.text)+': <strong>'+(f.value?'Yes':'No')+'</strong>').join('<br>')+'</div>':'')+
'<div class="box"><b>Conditions</b>'+(s.conditions.map(esc).join(', ')||'None shared')+'</div>'+
'<div class="box"><b>Allergies</b><span class="allergy">'+(s.allergies.map(esc).join(', ')||'')+'</span>'+(s.allergies.length?'':'None shared')+'</div>'+
'<div class="box"><b>Medicines</b>'+(s.medications.map(esc).join('<br>')||'None shared')+'</div>'+
'<div class="box docs"><b>Reports ('+s.documents.length+')</b>'+(s.documents.map(d=>'<a href="'+esc(d.url)+'" target="_blank">'+esc(d.title)+' <span>'+esc(d.type)+' · '+kb(d.size)+'</span></a>').join('')||'None shared')+'</div>'+
(p.contacts.length?'<div class="box"><b>Emergency contacts</b>'+p.contacts.map(esc).join('<br>')+'</div>':'')+
'</div><details><summary>Raw FHIR bundle</summary><pre>'+esc(JSON.stringify(m.bundle,null,2))+'</pre></details>';
if(first){list.innerHTML='';first=false}list.prepend(el);setTimeout(()=>el.classList.remove('new'),6000)}
fetch('/received').then(r=>r.json()).then(all=>all.reverse().forEach(m=>render(m,false)));
const es=new EventSource('/stream');es.onopen=()=>document.getElementById('live').textContent='● live';
es.onmessage=ev=>render(JSON.parse(ev.data),true);es.onerror=()=>document.getElementById('live').textContent='● reconnecting';
</script></body></html>`;

http
  .createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/fhir') {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        let bundle;
        try {
          bundle = JSON.parse(body);
        } catch {
          res.writeHead(400, { 'Content-Type': 'application/json' }).end('{"error":"invalid JSON"}');
          return;
        }
        const verification = verify(req.headers, body);
        if (verification.ok === false) {
          res.writeHead(401, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: verification.reason }));
          return;
        }
        const message = { at: new Date().toISOString(), event: req.headers['x-medshift-event'] || 'unknown', verification, summary: summarise(bundle), bundle };
        received.push(message);
        if (received.length > MAX_KEPT) received.shift();
        for (const c of clients) c.write(`data: ${JSON.stringify(message)}\n\n`);
        console.log(`[${message.at}] ${message.event}: ${message.summary.patient.name} (${message.summary.resourceCount} resources) - ${verification.reason}`);
        res.writeHead(200, { 'Content-Type': 'application/fhir+json' }).end(JSON.stringify({ resourceType: 'OperationOutcome', issue: [{ severity: 'information', code: 'informational', diagnostics: 'Received' }] }));
      });
      return;
    }
    if (req.url === '/stream') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write(': connected\n\n');
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    // Clears the inbox (handy before a demo)
    if (req.method === 'POST' && req.url === '/reset') {
      received.length = 0;
      res.writeHead(204).end();
      return;
    }
    if (req.url === '/received') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(received));
      return;
    }
    if (req.url === '/' || req.url === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(PAGE);
      return;
    }
    res.writeHead(404).end();
  })
  .listen(PORT, () => console.log(`${NAME} simulator on http://localhost:${PORT}  (FHIR endpoint: http://localhost:${PORT}/fhir)`));
