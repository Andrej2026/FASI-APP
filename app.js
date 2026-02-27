const DB_NAME = 'fasi_begehung_db';
const DB_VERSION = 1;
const STORE = 'inspections';

let currentInspectionId = null;
let pendingPhotos = [];

function $(id){ return document.getElementById(id); }

function uuid(){
  return (crypto.randomUUID?.() || (Date.now() + '-' + Math.random().toString(16).slice(2)));
}

function openDB(){
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if(!db.objectStoreNames.contains(STORE)){
        db.createObjectStore(STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function dbPut(obj){
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(obj);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

async function dbGetAll(){
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function dbGet(id){
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).get(id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

async function dbDelete(id){
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

function show(el, yes=true){ el.style.display = yes ? '' : 'none'; }

function escapeHtml(s=''){
  return s.replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
}

function todayISO(){
  const d = new Date();
  const pad = (n)=> String(n).padStart(2,'0');
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
}

async function refreshList(){
  const list = await dbGetAll();
  // newest first
  list.sort((a,b)=> (b.date||'').localeCompare(a.date||'') || (b.createdAt||0)-(a.createdAt||0));
  const wrap = $('inspectionList');
  wrap.innerHTML = '';
  if(list.length === 0){
    wrap.innerHTML = `<div class="muted">Noch keine Begehungen.</div>`;
    return;
  }
  for(const i of list){
    const div = document.createElement('div');
    div.className = 'item';
    const actionsCount = i.actions?.length || 0;
    div.innerHTML = `
      <div style="display:flex; justify-content:space-between; gap:10px; flex-wrap:wrap;">
        <div>
          <div><strong>${escapeHtml(i.site || '(ohne Standort)')}</strong></div>
          <div class="muted">${escapeHtml(i.area || '')} • ${escapeHtml(i.date || '')} • Maßnahmen: ${actionsCount}</div>
        </div>
        <div class="btns" style="margin:0;">
          <button class="secondary" data-open="${i.id}">Öffnen</button>
        </div>
      </div>
    `;
    wrap.appendChild(div);
  }
  wrap.querySelectorAll('button[data-open]').forEach(btn=>{
    btn.addEventListener('click', async ()=> openInspection(btn.dataset.open));
  });
}

function resetInspectionForm(){
  $('site').value = '';
  $('area').value = '';
  $('date').value = todayISO();
  $('attendees').value = '';
  $('notes').value = '';
}

function resetActionForm(){
  $('actionText').value = '';
  $('category').value = 'Organisation';
  $('priority').value = 'mittel';
  $('owner').value = '';
  $('due').value = '';
  $('status').value = 'offen';
  $('photoInput').value = '';
  pendingPhotos = [];
  $('photoPreview').innerHTML = '';
}

async function openInspection(id){
  const ins = await dbGet(id);
  if(!ins) return;
  currentInspectionId = id;

  renderDetail(ins);
  show($('inspectionDetailCard'), true);
  show($('inspectionFormCard'), false);
  show($('actionFormCard'), false);
  window.scrollTo({top: document.body.scrollHeight, behavior:'smooth'});
}

function priorityRank(p){
  return p === 'hoch' ? 0 : p === 'mittel' ? 1 : 2;
}

function renderDetail(ins){
  const actions = (ins.actions || []).slice();
  actions.sort((a,b)=> priorityRank(a.priority) - priorityRank(b.priority));

  const head = `
    <div class="card" style="margin:10px 0;">
      <div><span class="pill"><strong>Standort</strong>: ${escapeHtml(ins.site||'')}</span></div>
      <div style="margin-top:6px;">
        <span class="pill"><strong>Bereich</strong>: ${escapeHtml(ins.area||'')}</span>
        <span class="pill"><strong>Datum</strong>: ${escapeHtml(ins.date||'')}</span>
      </div>
      <div style="margin-top:6px;" class="muted"><strong>Teilnehmende:</strong> ${escapeHtml(ins.attendees||'')}</div>
      <div style="margin-top:6px;" class="muted"><strong>Notizen:</strong><br>${escapeHtml(ins.notes||'').replace(/\n/g,'<br>')}</div>
    </div>
  `;

  const actionsHtml = actions.length ? actions.map(a=>{
    const photos = (a.photos || []).map(p=> `<img src="${p.dataUrl}" alt="Foto">`).join('');
    return `
      <div class="item" style="margin-top:10px;">
        <div>
          <span class="pill"><strong>Priorität</strong>: ${escapeHtml(a.priority)}</span>
          <span class="pill"><strong>Kategorie</strong>: ${escapeHtml(a.category)}</span>
          <span class="pill"><strong>Status</strong>: ${escapeHtml(a.status)}</span>
        </div>
        <div style="margin-top:8px;"><strong>Beschreibung</strong><br>${escapeHtml(a.text).replace(/\n/g,'<br>')}</div>
        <div class="muted" style="margin-top:6px;">
          <strong>Verantwortlich:</strong> ${escapeHtml(a.owner||'')} • <strong>Frist:</strong> ${escapeHtml(a.due||'')}
        </div>
        ${photos ? `<div class="photos">${photos}</div>` : ``}
        <div class="btns no-print">
          <button class="secondary" data-del-action="${a.id}">Maßnahme löschen</button>
        </div>
      </div>
    `;
  }).join('') : `<div class="muted">Noch keine Maßnahmen.</div>`;

  $('detailContent').innerHTML = head + `<h3 style="margin:14px 0 6px 0;">Maßnahmen</h3>` + actionsHtml;

  $('detailContent').querySelectorAll('button[data-del-action]').forEach(btn=>{
    btn.addEventListener('click', async ()=>{
      const id = btn.dataset.delAction;
      const updated = await dbGet(currentInspectionId);
      if(!updated) return;
      updated.actions = (updated.actions || []).filter(x=> x.id !== id);
      await dbPut(updated);
      renderDetail(updated);
      refreshList();
    });
  });
}

async function handlePhotoInput(files){
  const arr = Array.from(files || []);
  for(const f of arr){
    const dataUrl = await new Promise((resolve, reject)=>{
      const r = new FileReader();
      r.onload = ()=> resolve(r.result);
      r.onerror = ()=> reject(r.error);
      r.readAsDataURL(f);
    });
    pendingPhotos.push({ name: f.name, type: f.type, dataUrl });
  }
  const prev = $('photoPreview');
  prev.innerHTML = pendingPhotos.map(p=> `<img src="${p.dataUrl}" alt="Foto">`).join('');
}

function downloadJson(filename, obj){
  const blob = new Blob([JSON.stringify(obj, null, 2)], {type:'application/json'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(()=> URL.revokeObjectURL(a.href), 500);
}

async function init(){
  // Buttons
  $('newInspectionBtn').addEventListener('click', ()=>{
    resetInspectionForm();
    show($('inspectionFormCard'), true);
    show($('actionFormCard'), false);
    show($('inspectionDetailCard'), false);
    currentInspectionId = null;
    window.scrollTo({top:0, behavior:'smooth'});
  });

  $('cancelInspectionBtn').addEventListener('click', ()=>{
    show($('inspectionFormCard'), false);
  });

  $('saveInspectionBtn').addEventListener('click', async ()=>{
    const ins = {
      id: uuid(),
      createdAt: Date.now(),
      site: $('site').value.trim(),
      area: $('area').value.trim(),
      date: $('date').value || todayISO(),
      attendees: $('attendees').value.trim(),
      notes: $('notes').value.trim(),
      actions: []
    };
    await dbPut(ins);
    show($('inspectionFormCard'), false);
    await refreshList();
    await openInspection(ins.id);
  });

  $('newActionBtn').addEventListener('click', ()=>{
    if(!currentInspectionId) return;
    resetActionForm();
    show($('actionFormCard'), true);
    window.scrollTo({top:0, behavior:'smooth'});
  });

  $('cancelActionBtn').addEventListener('click', ()=>{
    show($('actionFormCard'), false);
  });

  $('photoInput').addEventListener('change', (e)=> handlePhotoInput(e.target.files));

  $('addActionBtn').addEventListener('click', async ()=>{
    if(!currentInspectionId) return;
    const ins = await dbGet(currentInspectionId);
    if(!ins) return;

    const action = {
      id: uuid(),
      createdAt: Date.now(),
      text: $('actionText').value.trim(),
      category: $('category').value,
      priority: $('priority').value,
      owner: $('owner').value.trim(),
      due: $('due').value,
      status: $('status').value,
      photos: pendingPhotos.slice()
    };
    if(!action.text){
      alert('Bitte eine Beschreibung eingeben.');
      return;
    }

    ins.actions = ins.actions || [];
    ins.actions.push(action);
    await dbPut(ins);

    show($('actionFormCard'), false);
    renderDetail(ins);
    refreshList();
  });

  $('closeDetailBtn').addEventListener('click', ()=>{
    show($('inspectionDetailCard'), false);
    currentInspectionId = null;
  });

  $('deleteInspectionBtn').addEventListener('click', async ()=>{
    if(!currentInspectionId) return;
    if(!confirm('Begehung wirklich löschen?')) return;
    await dbDelete(currentInspectionId);
    currentInspectionId = null;
    show($('inspectionDetailCard'), false);
    refreshList();
  });

  $('exportBtn').addEventListener('click', ()=>{
    // print current view; user can "Save to PDF"
    window.print();
  });

  $('backupBtn').addEventListener('click', async ()=>{
    const all = await dbGetAll();
    downloadJson(`fasi-backup-${todayISO()}.json`, { exportedAt: new Date().toISOString(), inspections: all });
  });

  $('restoreBtn').addEventListener('click', ()=> $('restoreInput').click());

  $('restoreInput').addEventListener('change', async (e)=>{
    const f = e.target.files?.[0];
    if(!f) return;
    const text = await f.text();
    let data;
    try { data = JSON.parse(text); } catch { alert('Ungültiges JSON.'); return; }
    const list = data.inspections || [];
    for(const ins of list){
      if(ins?.id) await dbPut(ins);
    }
    alert('Import abgeschlossen.');
    refreshList();
    e.target.value = '';
  });

  // defaults
  $('date').value = todayISO();
  await refreshList();
}

init();