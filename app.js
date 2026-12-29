'use strict';
const t=window.I18N.t;
const defaults={version:'V6',custom_mode:true,style:'',title:'',instrumental:false,vocal_gender:null,theme:'dark'};
const $=id=>document.getElementById(id);
const count=text=>[...text].length;
const bytes=text=>new TextEncoder().encode(text).length;
const tg=window.Telegram?.WebApp;
let revision=0,theme='dark',validSession=false,sent=false;
// Separate drafts prevent lyrics becoming a description when switching modes.
const drafts={lyrics:'',instrumental:''};
let activeDraft='lyrics';
let draftScope=null,hydrated=false,recovery=null,staleLaunch=false,storageProblem=false;
let draftNotice='draft_local';
const draftKey=()=>`studio:draft:v1:${draftScope}`;
// Section shortcuts open native disclosure panels without changing any draft.
const tabs=[...document.querySelectorAll('[data-section]')];
function selectTab(tab) {
  const panel=$(tab.dataset.section);
  panel.open=true;
  panel.scrollIntoView({block:'start'});
  panel.querySelector('summary').focus({preventScroll:true});
}
tabs.forEach((tab,index)=>{
  tab.addEventListener('click',()=>selectTab(tab));
  tab.addEventListener('keydown',event=>{
    let next;
    if(event.key==='ArrowRight') next=(index+1)%tabs.length;
    else if(event.key==='ArrowLeft') next=(index+tabs.length-1)%tabs.length;
    else if(event.key==='Home') next=0;
    else if(event.key==='End') next=tabs.length-1;
    else return;
    event.preventDefault(); selectTab(tabs[next]); tabs[next].focus();
  });
});
function renderErrorLinks(fields=[]) {
  const group=$('error-links'); group.replaceChildren();
  for(const id of [...new Set(fields)]) {
    const field=$(id),panel=field.closest('details.card');
    const button=document.createElement('button'); button.type='button'; button.className='tag';
    const label=id==='prompt'?$('prompt-label').textContent:id==='style'?t('tab_style'):t('title_label');
    button.textContent=t('go_to_field',{field:label});
    button.addEventListener('click',()=>{panel.open=true;field.focus();field.scrollIntoView({block:'center'});});
    group.append(button);
  }
  group.hidden=fields.length===0;
}
// Local drafts may contain unfinished, over-limit text; submission validation stays strict.
function validDraft(d) {
  const bounded=v=>typeof v==='string' && v.length<=100000;
  return d && d.schema===1 && Number.isSafeInteger(d.revision) && d.revision>=0 &&
    ['editing','submitted'].includes(d.state) && Number.isSafeInteger(d.updatedAt) &&
    d.settings && bounded(d.settings.style) && bounded(d.settings.title) &&
    valid({...d.settings,style:'',title:''}) && d.drafts &&
    Object.keys(d.drafts).sort().join()==='instrumental,lyrics' &&
    bounded(d.drafts.lyrics) && bounded(d.drafts.instrumental) &&
    d.activeDraft===(d.settings.instrumental?'instrumental':'lyrics');
}
function loadDraft() {
  if(!draftScope) return null;
  try {
    const raw=localStorage.getItem(draftKey());
    if(!raw) return null;
    if(raw.length>1000000) throw Error('oversize draft');
    const d=JSON.parse(raw);
    if(!validDraft(d)) throw Error('invalid draft');
    return d;
  } catch(_) { storageProblem=true; return null; }
}
function saveDraft(state='editing') {
  if(!hydrated || !draftScope || staleLaunch) return;
  drafts[activeDraft]=$('prompt').value;
  const d={schema:1,revision,settings:values(),drafts:{...drafts},activeDraft,state,updatedAt:Date.now()};
  try {
    if(!validDraft(d)) throw Error('oversize draft');
    localStorage.setItem(draftKey(),JSON.stringify(d));
    recovery=null;
    storageProblem=false;
    draftNotice='draft_local';
  } catch(_) { storageProblem=true; }
  renderDraftStatus();
}
function renderDraftStatus() {
  $('draft-status').textContent=t(staleLaunch?'draft_stale':storageProblem?'draft_unavailable':recovery?
    'draft_newer':
    !draftScope?'draft_legacy':draftNotice);
  $('draft-recover').hidden=!recovery || staleLaunch;
  $('draft-fresh').hidden=!recovery || staleLaunch;
}
function hydrate(s,texts={lyrics:'',instrumental:''}) {
  Object.assign(drafts,texts);
  activeDraft=s.instrumental?'instrumental':'lyrics';
  $('prompt').value=drafts[activeDraft];
  render(s);
}
function restoreDraft() {
  const d=loadDraft();
  if(d && d.revision>revision) { staleLaunch=true; recovery=d; }
  else if(d && d.revision<revision) {
    // Keep current server settings, but carry both local texts into the new task.
    recovery=d;
    hydrate(initial,d.drafts);
  }
  else if(d) {
    hydrate(d.settings,d.drafts);
    draftNotice=d.state==='submitted'?'draft_submitted':'draft_restored';
  }
  hydrated=true;
  refresh();
}
function valid(s) {
  return s && typeof s==='object' && Object.keys(s).sort().join()===Object.keys(defaults).sort().join() &&
    ['V6','V6_MINI','V6_WILD'].includes(s.version) && typeof s.custom_mode==='boolean' && typeof s.instrumental==='boolean' &&
    typeof s.style==='string' && count(s.style)<=1000 && typeof s.title==='string' && count(s.title)<=80 &&
    [null,'m','f'].includes(s.vocal_gender) && ['dark','light'].includes(s.theme);
}
function values() { return {version:$('version').value,custom_mode:true,style:$('style').value,title:$('title').value,instrumental:$('instrumental').checked,vocal_gender:$('vocal_gender').value||null,theme}; }
function payload(action='create',s=values()) { return JSON.stringify(action==='create'?{action,revision,settings:s,prompt:$('prompt').value}:{revision,settings:s}); }
function combinedStyle(s) { return [s.style,$('prompt').value].filter(Boolean).join(', '); }
function promptLimit(s) { return s.instrumental?1000:5000; }
function launchProblem() {
  if(!tg || tg.platform==='unknown' || typeof tg.sendData!=='function') return t('outside_telegram');
  if(!validSession) return t('bad_session');
  return '';
}
function refresh(persist=false) {
  const s=values();
  const locked=sent || staleLaunch;
  document.querySelectorAll('input,textarea,select').forEach(el=>{el.disabled=locked;});
  $('theme').disabled=locked;
  $('reset').disabled=sent || staleLaunch;
  const nextDraft=s.instrumental?'instrumental':'lyrics';
  if(activeDraft!==nextDraft) { drafts[activeDraft]=$('prompt').value; activeDraft=nextDraft; $('prompt').value=drafts[activeDraft]; }
  document.documentElement.dataset.theme=theme;
  $('theme').textContent=t(theme==='dark'?'theme_to_light':'theme_to_dark');
  $('more-summary').textContent=s.instrumental?t('instrumental'):t('vocal_summary',{value:$('vocal_gender').selectedOptions[0].textContent.toLowerCase()});
  $('vocal_gender').disabled=locked || s.instrumental;
  $('lyric-tags-wrap').hidden=s.instrumental;
  document.querySelectorAll('[data-lyric-tag],[data-lyric-plan]').forEach(button=>{button.disabled=locked;});
  $('title').setAttribute('aria-invalid',String(count(s.title)>80));
  const tokens=new Set(s.style.split(',').map(t=>t.trim().toLowerCase()));
  document.querySelectorAll('[data-style-tag]').forEach(button=>{button.setAttribute('aria-pressed',String(tokens.has(button.dataset.styleTag.toLowerCase())));button.disabled=locked;});
  $('save').disabled=locked || !valid(s) || bytes(payload('save'))>4096;
  $('prompt-label').textContent=t(s.instrumental?'music_description':'lyrics');
  $('prompt').placeholder=t(s.instrumental?'placeholder_instrumental':'placeholder_lyrics');
  $('prompt-help').textContent=t(s.instrumental?'help_instrumental':'help_lyrics');
  const length=count($('prompt').value),limit=promptLimit(s),size=bytes(payload());
  const combinedOverflow=s.instrumental && count(combinedStyle(s))>1000;
  $('prompt-count').textContent=`${length} / ${limit}`;
  $('style-count').textContent=`${count(s.style)} / 1000`;
  $('prompt').setAttribute('aria-invalid',String(length>limit || combinedOverflow));
  $('style').setAttribute('aria-invalid',String(count(s.style)>1000 || combinedOverflow));
  $('payload-count').hidden=size<=3200;
  $('payload-count').textContent=t('payload_size',{size});
  // Без вокала текст не нужен: достаточно описания или стилей. С вокалом нужны слова.
  const hasContent=s.instrumental ? Boolean($('prompt').value.trim() || s.style.trim()) : Boolean($('prompt').value.trim());
  $('create').disabled=locked || !valid(s) || !hasContent || length>limit || combinedOverflow || size>4096;
  if(persist && !sent) saveDraft();
  renderDraftStatus();
  renderErrorLinks(locked?[]:count(s.title)>80 || count(s.style)>1000?
    [...(count(s.title)>80?['title']:[]),...(count(s.style)>1000?['style']:[])]:
    combinedOverflow?['prompt','style']:length>limit?['prompt']:size>4096?['prompt','style','title']:!hasContent?['prompt']:[]);
  if(sent) return;
  if(!valid(s)) $('feedback').textContent=t('err_limits');
  else if(combinedOverflow) $('feedback').textContent=t('err_combined');
  else if(length>limit) $('feedback').textContent=t('err_prompt_limit',{limit});
  else if(size>4096) $('feedback').textContent=t('err_payload_size');
  else $('feedback').textContent=launchProblem();
}
// Structure markers are Suno markup: inserted at the caret, never translated apart from the plan labels.
function insertLyrics(text) {
  const p=$('prompt'), start=p.selectionStart ?? p.value.length, end=p.selectionEnd ?? start;
  const before=p.value.slice(0,start), after=p.value.slice(end);
  const lead=!before ? '' : before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
  const head=before+lead+text;
  p.value=head+(after ? '\n'+after.replace(/^\n+/,'') : '');
  p.setSelectionRange(head.length,head.length); p.focus(); refresh(true);
}
function buildLyricTags() {
  const tags=['tag_intro','tag_verse','tag_chorus','tag_bridge','tag_outro'];
  const group=$('lyric-tags');
  for(const key of tags) {
    const button=document.createElement('button'); button.type='button'; button.className='tag';
    button.textContent=t(key); button.dataset.lyricTag=key;
    button.addEventListener('click',()=>{ if(!sent) insertLyrics(t(key)); });
    group.append(button);
  }
  const plan=document.createElement('button'); plan.type='button'; plan.className='tag'; plan.dataset.lyricPlan='1';
  plan.textContent=t('lyric_plan');
  plan.addEventListener('click',()=>{ if(sent) return; insertLyrics(tags.map(k=>t(k)+'\n...').join('\n\n')); });
  group.append(plan);
}
function render(s) { $('version').value=s.version; $('instrumental').checked=s.instrumental; ['style','title'].forEach(k=>$(k).value=s[k]); $('vocal_gender').value=s.vocal_gender||''; theme=s.theme; refresh(); }
// Style tag values are Suno terms: only the group labels are translated.
function buildSuggestions() {
  const suggestions=[['grp_hiphop',['HipHop','Trap','male vocals']],['grp_funk_pop',['Funk','Dance Pop','Groovy']],['grp_rock',['Classic Rock','Progressive']],['grp_acoustic',['Folk','Acoustic Guitar']],['grp_country',['Country','Americana']],['grp_pop_ballad',['Piano Pop Rock','Emotional','female vocals']],['grp_electronic',['EDM','Melodic','Euphoric']],['grp_soul',['Soul','Torch-Lounge']],['grp_dark_pop',['Pop','Dark','Minimal']],['grp_night_rnb',['RnB','Cinematic']],['grp_synthpop',['Synthpop','Analog Synths','Atmospheric']]];
  let category='',visibleLimit=8;
  const categoryButtons=[],styleButtons=[];
  function filter() {
    const query=$('tag-search').value.trim().toLowerCase();
    const matches=styleButtons.filter(button=>query?
      `${button.textContent} ${t(button.dataset.category)}`.toLowerCase().includes(query):
      !category || button.dataset.category===category);
    const visible=new Set(matches.slice(0,visibleLimit));
    styleButtons.forEach(button=>{button.hidden=!visible.has(button);});
    categoryButtons.forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.category===category)));
    $('tag-empty').hidden=matches.length>0;
    $('style-more').hidden=matches.length<=8;
    $('style-more').textContent=t(visibleLimit>8?'show_less':'show_more');
    $('style-more').setAttribute('aria-expanded',String(visibleLimit>8));
  }
  for(const key of ['',...suggestions.map(([key])=>key)]) {
    const button=document.createElement('button'); button.type='button'; button.className='tag';
    button.textContent=t(key || 'all_styles'); button.dataset.category=key;
    button.addEventListener('click',()=>{
      category=key; visibleLimit=8; $('tag-search').value=''; filter();
      button.scrollIntoView({block:'nearest',inline:'nearest'});
    });
    categoryButtons.push(button); $('style-categories').append(button);
  }
  for(const [labelKey,tags] of suggestions) {
    for(const tag of tags) {
      const button=document.createElement('button'); button.type='button'; button.className='tag'; button.textContent=tag; button.dataset.styleTag=tag;
      button.addEventListener('click',()=>{
        if(sent) return;
        const s=values(),parts=s.style.split(','),selected=parts.some(t=>t.trim().toLowerCase()===tag.toLowerCase());
        const candidate=selected?parts.filter(t=>t.trim().toLowerCase()!==tag.toLowerCase()).join(',').trim():s.style.trim()?`${s.style.trim().replace(/,\s*$/,'')}, ${tag}`:tag;
        const next={...s,style:candidate};
        if(!selected && (count(candidate)>1000 || bytes(payload('create',next))>4096 || (s.instrumental && count(combinedStyle(next))>1000))) { $('feedback').textContent=t('err_tag_full'); return; }
        $('style').value=candidate; refresh(true);
      });
      button.dataset.category=labelKey;
      styleButtons.push(button); $('style-tags').append(button);
    }
  }
  $('tag-search').addEventListener('input',()=>{category='';visibleLimit=8;filter();});
  $('style-more').addEventListener('click',()=>{
    const collapsing=visibleLimit>8;
    visibleLimit=collapsing?8:Infinity;
    filter();
    $('style-more').focus({preventScroll:true});
    if(collapsing) $('style-more').scrollIntoView({block:'nearest'});
  });
  filter();
}
let initial={...defaults};
let lang='ru';
// Telegram appends ?tgWebAppPlatform=...&tgWebAppVersion=... to our encoded fragment.
// Split BEFORE decoding: question marks/ampersands inside settings are percent-encoded.
try {
  const settingsFragment=location.hash.slice(1).split(/[?&]/,1)[0];
  const data=JSON.parse(decodeURIComponent(settingsFragment));
  const keys=Object.keys(data).sort().join();
  if(!['lang,revision,settings','draft_scope,lang,revision,settings'].includes(keys) ||
    !Number.isSafeInteger(data.revision) || data.revision<0 || !valid(data.settings)) throw Error();
  if(keys.startsWith('draft_scope,') && (typeof data.draft_scope!=='string' || !/^[a-f0-9]{32}$/.test(data.draft_scope))) throw Error();
  initial=data.settings; revision=data.revision; draftScope=data.draft_scope||null;
  lang=window.I18N.LANGS.includes(data.lang)?data.lang:'ru'; validSession=true;
} catch(_) { /* Browser demo is never an authenticated launch. */ }
if(location.hash) history.replaceState(null,'',location.pathname+location.search);
window.I18N.setLang(lang);
window.I18N.applyStatic(document);
buildSuggestions();
buildLyricTags();
hydrate(initial);
restoreDraft();
$('settings').addEventListener('input',event=>refresh(event.target.id!=='tag-search'));
$('settings').addEventListener('change',event=>refresh(event.target.id!=='tag-search'));
$('theme').addEventListener('click',()=>{if(!sent && !staleLaunch){theme=theme==='dark'?'light':'dark';refresh(true);}});
$('reset').addEventListener('click',()=>{
  if(sent || staleLaunch)return;
  recovery=null; hydrate({...defaults}); saveDraft();
  $('feedback').textContent=t('form_cleared');
});
$('draft-recover').addEventListener('click',()=>{
  if(!recovery || staleLaunch || sent) return;
  const d=recovery; recovery=null;
  hydrate(d.settings,d.drafts); saveDraft();
});
$('draft-fresh').addEventListener('click',()=>{
  if(!recovery || staleLaunch || sent) return;
  recovery=null; hydrate(initial); saveDraft();
});
$('save').addEventListener('click',()=>send('save'));
function send(action) {
  refresh(); if($(action==='create'?'create':'save').disabled) return;
  const problem=launchProblem(); if(problem) { $('feedback').textContent=problem; return; }
  const data=payload(action);
  // Persist before Telegram can close the window. Delivery is not acknowledgement.
  saveDraft('submitted');
  sent=true; refresh();
  try { tg.sendData(data); document.querySelectorAll('input,textarea,select,button:not([data-section])').forEach(el=>el.disabled=true); $('feedback').textContent=t('draft_sent'); }
  catch(_) { sent=false; refresh(true); $('feedback').textContent=t('send_failed'); }
}
$('settings').addEventListener('submit',event=>{event.preventDefault();send('create');});
if(tg) { try { tg.ready(); tg.expand(); } catch(_) {} }
