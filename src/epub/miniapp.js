(function(){
'use strict';

// ── State ──────────────────────────────────────────────────────────────────
var LS_KEY = 'bookjelly_cfg';
var cfg = {};
try { cfg = JSON.parse(localStorage.getItem(LS_KEY)||'{}'); } catch(e){}
function saveCfg(){ localStorage.setItem(LS_KEY, JSON.stringify(cfg)); }

var currentBook = null;
var currentAudio = null;

// ── TTS ────────────────────────────────────────────────────────────────────
function stopAudio(){
  if(currentAudio){ currentAudio.pause(); currentAudio.src=''; currentAudio=null; }
  if(window.speechSynthesis) speechSynthesis.cancel();
}
function playBlob(blob){
  return new Promise(function(res){
    var url = URL.createObjectURL(blob);
    var a = new Audio(url);
    currentAudio = a;
    a.onended = a.onerror = function(){ URL.revokeObjectURL(url); currentAudio=null; res(); };
    a.play().catch(res);
  });
}
function playBase64(b64, mime){
  mime = mime||'audio/mpeg';
  var bytes = atob(b64), arr = new Uint8Array(bytes.length);
  for(var i=0;i<bytes.length;i++) arr[i]=bytes.charCodeAt(i);
  return playBlob(new Blob([arr],{type:mime}));
}
async function ttsSpeak(text){
  stopAudio();
  if(!text || !text.trim()) return;
  var rate = parseFloat(cfg.ttsRate)||1;
  var provider = cfg.ttsProvider||'browser';
  if(provider==='browser'||!provider){
    var u = new SpeechSynthesisUtterance(text);
    u.rate = rate;
    speechSynthesis.speak(u);
    return;
  }
  if(provider==='openai'){
    var r = await fetch('https://api.openai.com/v1/audio/speech',{
      method:'POST', headers:{'Authorization':'Bearer '+cfg.openaiKey,'Content-Type':'application/json'},
      body: JSON.stringify({model:'tts-1',input:text.slice(0,4096),voice:cfg.openaiVoice||'nova',speed:rate})
    });
    if(!r.ok) throw new Error('OpenAI TTS '+r.status);
    await playBlob(await r.blob()); return;
  }
  if(provider==='azure'){
    var region = cfg.azureRegion||'eastus';
    var voice = cfg.azureVoice||'en-US-JennyNeural';
    var xmlEsc = function(s){ return s.replace(/[<>&"]/g,function(c){return{'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;'}[c]||c;}); };
    var ssml = "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'>"
             + "<voice name='"+voice+"'><prosody rate='"+rate+"'>"+xmlEsc(text)+"</prosody></voice></speak>";
    var r2 = await fetch('https://'+region+'.tts.speech.microsoft.com/cognitiveservices/v1',{
      method:'POST',
      headers:{
        'Ocp-Apim-Subscription-Key':cfg.azureKey,
        'Content-Type':'application/ssml+xml',
        'X-Microsoft-OutputFormat':'audio-24khz-96kbitrate-mono-mp3'
      },
      body: ssml
    });
    if(!r2.ok) throw new Error('Azure TTS '+r2.status);
    await playBlob(await r2.blob()); return;
  }
  if(provider==='gemini'){
    var r3 = await fetch('https://texttospeech.googleapis.com/v1/text:synthesize?key='+cfg.geminiKey,{
      method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({input:{text:text.slice(0,5000)},voice:{languageCode:'en-US',name:cfg.geminiVoice||'en-US-Wavenet-D'},audioConfig:{audioEncoding:'MP3',speakingRate:rate}})
    });
    if(!r3.ok) throw new Error('Gemini TTS '+r3.status);
    var d = await r3.json();
    await playBase64(d.audioContent); return;
  }
}

// ── LLM ────────────────────────────────────────────────────────────────────
async function llmSummarize(text, targetEl){
  var provider = cfg.llmProvider||'openai';
  var key = cfg.llmKey||'';
  if(!key){ targetEl.textContent='(No API key — open Settings ⚙)'; return; }
  targetEl.textContent='Summarizing…';
  try {
    var body, url, headers;
    if(provider==='anthropic'){
      url='https://api.anthropic.com/v1/messages';
      headers={'x-api-key':key,'anthropic-version':'2023-06-01','content-type':'application/json'};
      body=JSON.stringify({model:cfg.llmModel||'claude-haiku-4-5-20251001',max_tokens:500,
        system:'Summarize the following book excerpt in 80-140 words. Plain prose, no preamble.',
        messages:[{role:'user',content:text.slice(0,8000)}]});
    } else {
      url=cfg.llmBase||'https://api.openai.com/v1/chat/completions';
      headers={'Authorization':'Bearer '+key,'Content-Type':'application/json'};
      body=JSON.stringify({model:cfg.llmModel||'gpt-4o-mini',max_tokens:500,
        messages:[
          {role:'system',content:'Summarize the following book excerpt in 80-140 words. Plain prose, no preamble.'},
          {role:'user',content:text.slice(0,8000)}
        ]});
    }
    var res = await fetch(url,{method:'POST',headers:headers,body:body});
    if(!res.ok) throw new Error(res.status+' '+await res.text());
    var d = await res.json();
    var result = provider==='anthropic'
      ? (d.content&&d.content[0]&&d.content[0].text)
      : (d.choices&&d.choices[0]&&d.choices[0].message&&d.choices[0].message.content);
    targetEl.textContent = result||'(empty response)';
  } catch(e){ targetEl.textContent='Error: '+e.message; }
}

// ── ZIP / EPUB parser ───────────────────────────────────────────────────────
async function unzip(buf){
  var v = new DataView(buf);
  var eocd=-1;
  for(var i=buf.byteLength-22;i>=0;i--){
    if(v.getUint32(i,true)===0x06054b50){eocd=i;break;}
  }
  if(eocd<0) throw new Error('Not a ZIP file');
  var cdOff = v.getUint32(eocd+16,true);
  var cdCount = v.getUint16(eocd+8,true);
  var entries={};
  var pos=cdOff;
  var td = new TextDecoder();
  for(var n=0;n<cdCount;n++){
    if(v.getUint32(pos,true)!==0x02014b50) break;
    var comp=v.getUint16(pos+10,true);
    var csz=v.getUint32(pos+20,true);
    var usz=v.getUint32(pos+24,true);
    var nl=v.getUint16(pos+28,true);
    var el=v.getUint16(pos+30,true);
    var cl=v.getUint16(pos+32,true);
    var loff=v.getUint32(pos+42,true);
    var name=td.decode(new Uint8Array(buf,pos+46,nl));
    var lnl=v.getUint16(loff+26,true), lel=v.getUint16(loff+28,true);
    var dataOff=loff+30+lnl+lel;
    var compData=new Uint8Array(buf,dataOff,csz);
    (function(comp2,compData2,usz2){
      entries[name]=async function(){
        if(comp2===0) return new Uint8Array(buf,dataOff,usz2);
        if(comp2===8){
          var ds=new DecompressionStream('deflate-raw');
          var w=ds.writable.getWriter(), r=ds.readable.getReader();
          w.write(compData2); w.close();
          var chunks=[], out2;
          while(true){var tmp=await r.read();if(tmp.done)break;chunks.push(tmp.value);}
          out2=new Uint8Array(usz2);var o=0;
          for(var k=0;k<chunks.length;k++){out2.set(chunks[k],o);o+=chunks[k].length;}
          return out2;
        }
        throw new Error('Unsupported ZIP compression: '+comp2);
      };
    })(comp,compData,usz);
    pos+=46+nl+el+cl;
  }
  return entries;
}

async function parseEpub(buf){
  var zip = await unzip(buf);
  var td = new TextDecoder();
  async function getStr(path){
    var getter=zip[path]||zip[path.replace(/^\//,'')];
    if(!getter) return null;
    return td.decode(await getter());
  }
  var containerXml = await getStr('META-INF/container.xml');
  if(!containerXml) throw new Error('No container.xml');
  var opfPath = (containerXml.match(/full-path="([^"]+)"/) || [])[1];
  if(!opfPath) throw new Error('No OPF path');
  var opfDir = opfPath.includes('/') ? opfPath.split('/').slice(0,-1).join('/') : '';
  var opfXml = await getStr(opfPath);
  if(!opfXml) throw new Error('No OPF content');

  var title=(opfXml.match(/[<]dc:title[^>]*>([^<]+)/) || ['','Untitled'])[1].trim();
  var creator=(opfXml.match(/[<]dc:creator[^>]*>([^<]+)/) || ['',''])[1].trim();

  var manifest={};
  var mMatch, mRe=/[<]item\s[^>]*\bid="([^"]+)"[^>]*\bhref="([^"]+)"/g;
  while((mMatch=mRe.exec(opfXml))!==null) manifest[mMatch[1]]=mMatch[2];

  var spine=[];
  var sMatch, sRe=/[<]itemref\s[^>]*\bidref="([^"]+)"/g;
  while((sMatch=sRe.exec(opfXml))!==null)
    if(manifest[sMatch[1]]) spine.push(manifest[sMatch[1]]);

  var chapters=[];
  for(var si=0;si<spine.length;si++){
    var href=spine[si];
    var path2 = opfDir ? opfDir+'/'+href : href;
    var html = await getStr(path2)||await getStr(href)||'';
    var titleM = html.match(/[<]h[1-6][^>]*>([^<]+)/)||html.match(/[<]title[^>]*>([^<]+)/);
    var chTitle = titleM ? titleM[1].replace(/[<][^>]+>/g,'').trim() : href;
    var body=(html.match(/[<]body[^>]*>([\s\S]*?)[<]\/body>/i)||['',html])[1];
    chapters.push({title:chTitle, html:body, href:href});
  }
  return {title:title, creator:creator, chapters:chapters};
}

// ── Renderer ───────────────────────────────────────────────────────────────
function renderBook(book){
  currentBook = book;
  var toc=document.getElementById('toc-list');
  toc.innerHTML='';
  book.chapters.forEach(function(ch,i){
    var li=document.createElement('li');
    var a=document.createElement('a');
    a.textContent=ch.title||('Chapter '+(i+1));
    a.href='#';
    a.onclick=function(idx){ return function(e){e.preventDefault();goChapter(idx);}; }(i);
    li.appendChild(a);
    toc.appendChild(li);
  });
  renderChapter(0);
  document.getElementById('book-title').textContent=book.title;
  document.getElementById('book-author').textContent=book.creator||'';
  document.getElementById('drop-screen').style.display='none';
  document.getElementById('reader').style.display='flex';
}

function renderChapter(idx){
  if(!currentBook||idx<0||idx>=currentBook.chapters.length) return;
  var ch=currentBook.chapters[idx];
  document.querySelectorAll('#toc-list a').forEach(function(a,i){ a.classList.toggle('active',i===idx); });
  var main=document.getElementById('chapter-content');
  var tmp=document.createElement('div');
  tmp.innerHTML=ch.html;
  tmp.querySelectorAll('script,style').forEach(function(el){el.remove();});
  var paras=[].slice.call(tmp.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,blockquote,pre'))
    .filter(function(el){return el.textContent.trim();});
  main.innerHTML='';

  var h=document.createElement('h2');
  h.textContent=ch.title;
  main.appendChild(h);

  var sumSlot=document.createElement('div');
  sumSlot.className='ai-slot';
  var sumBtn=document.createElement('button');
  sumBtn.className='llm-btn';
  sumBtn.textContent='✦ Summarize chapter';
  sumBtn.onclick=function(){
    sumBtn.disabled=true;
    var sumText=document.createElement('p');
    sumText.className='ai-result';
    sumSlot.appendChild(sumText);
    var allText=[].slice.call(tmp.querySelectorAll('p')).map(function(p){return p.textContent;}).join('\n\n');
    llmSummarize(allText,sumText).catch(function(){});
    sumBtn.style.display='none';
  };
  sumSlot.appendChild(sumBtn);
  main.appendChild(sumSlot);

  if(paras.length===0){
    var d=document.createElement('div');
    d.innerHTML=ch.html;
    d.querySelectorAll('script,style').forEach(function(el){el.remove();});
    main.appendChild(d);
  } else {
    paras.forEach(function(para){
      var wrap=document.createElement('div');
      wrap.className='para-wrap';
      var pEl=para.cloneNode(true);
      wrap.appendChild(pEl);
      var ttsBtn=document.createElement('button');
      ttsBtn.className='para-tts'; ttsBtn.title='Read aloud'; ttsBtn.textContent='🔊';
      ttsBtn.onclick=function(){
        ttsBtn.textContent='⏹';
        ttsSpeak(para.textContent).catch(function(e){alert(e.message);}).finally(function(){ttsBtn.textContent='🔊';});
      };
      var llmBtn=document.createElement('button');
      llmBtn.className='para-llm'; llmBtn.title='Explain'; llmBtn.textContent='✦';
      llmBtn.onclick=function(){
        var slot=wrap.querySelector('.ai-result');
        if(slot){slot.remove();return;}
        slot=document.createElement('p');
        slot.className='ai-result';
        wrap.appendChild(slot);
        llmSummarize(para.textContent,slot).catch(function(){});
      };
      var btns=document.createElement('div');
      btns.className='para-btns';
      btns.appendChild(ttsBtn); btns.appendChild(llmBtn);
      wrap.appendChild(btns);
      main.appendChild(wrap);
    });
  }

  buildChNav(idx);
}

function goChapter(i){
  stopAudio();
  renderChapter(i);
  document.getElementById('chapter-content').scrollTop=0;
  if(window.innerWidth<768) document.getElementById('sidebar').classList.remove('open');
}

// ── Settings panel ──────────────────────────────────────────────────────────
function buildSettingsPanel(){
  var panel=document.getElementById('settings-panel');

  function addRow(label, input, id){
    var d=document.createElement('div');
    d.className='cfg-row';
    if(id) d.id=id;
    var l=document.createElement('label');
    l.textContent=label;
    d.appendChild(l);
    d.appendChild(input);
    panel.appendChild(d);
    return input;
  }

  function mkSel(key, opts, dflt){
    var s=document.createElement('select');
    opts.forEach(function(pair){
      var o=document.createElement('option');
      o.value=pair[0]; o.textContent=pair[1]; s.appendChild(o);
    });
    s.value=cfg[key]||dflt||opts[0][0];
    s.onchange=function(){cfg[key]=s.value;saveCfg();updateCfgViz();};
    return s;
  }

  function mkInp(key, ph, type){
    var i=document.createElement('input');
    i.type=type||'text'; i.placeholder=ph||'';
    i.value=cfg[key]||'';
    i.onchange=function(){cfg[key]=i.value;saveCfg();};
    return i;
  }

  function addH(txt){ var h=document.createElement('h3'); h.textContent=txt; panel.appendChild(h); }

  addH('LLM (summaries)');
  addRow('Provider', mkSel('llmProvider',[['openai','OpenAI'],['anthropic','Anthropic'],['deepseek','DeepSeek'],['custom','Custom']],'openai'));
  addRow('API Key', mkInp('llmKey','sk-…','password'));
  addRow('Model', mkInp('llmModel','gpt-4o-mini'));
  addRow('Base URL', mkInp('llmBase','https://api.openai.com/v1/chat/completions'), 'cfg-llm-base');

  addH('Text-to-Speech');
  addRow('TTS provider', mkSel('ttsProvider',[['browser','Browser (free)'],['openai','OpenAI TTS'],['azure','Azure'],['gemini','Google Cloud TTS']],'browser'));
  addRow('OpenAI key', mkInp('openaiKey','sk-…','password'), 'cfg-oai-key');
  addRow('Voice', mkSel('openaiVoice',[['nova','nova'],['alloy','alloy'],['echo','echo'],['fable','fable'],['onyx','onyx'],['shimmer','shimmer']],'nova'), 'cfg-oai-voice');
  addRow('Azure key', mkInp('azureKey','','password'), 'cfg-az-key');
  addRow('Region', mkInp('azureRegion','eastus'), 'cfg-az-reg');
  addRow('Voice name', mkInp('azureVoice','en-US-JennyNeural'), 'cfg-az-voice');
  addRow('Google key', mkInp('geminiKey','AIza…','password'), 'cfg-gm-key');
  addRow('Voice name', mkInp('geminiVoice','en-US-Wavenet-D'), 'cfg-gm-voice');

  var rateSlider=document.createElement('input');
  rateSlider.type='range'; rateSlider.min='0.5'; rateSlider.max='2'; rateSlider.step='0.1';
  rateSlider.value=cfg.ttsRate||'1';
  var rateLabel=document.createElement('span');
  rateLabel.textContent=(cfg.ttsRate||1)+'×';
  rateSlider.oninput=function(){cfg.ttsRate=rateSlider.value;saveCfg();rateLabel.textContent=rateSlider.value+'×';};
  var rr=document.createElement('div'); rr.className='cfg-row';
  var rl=document.createElement('label'); rl.textContent='Speed';
  rr.appendChild(rl); rr.appendChild(rateSlider); rr.appendChild(rateLabel);
  panel.appendChild(rr);

  function updateCfgViz(){
    var tp=cfg.ttsProvider||'browser';
    var lp=cfg.llmProvider||'openai';
    function show(id,vis){ var el=document.getElementById(id); if(el) el.style.display=vis?'':'none'; }
    show('cfg-llm-base', lp==='custom');
    show('cfg-oai-key', tp==='openai');
    show('cfg-oai-voice', tp==='openai');
    show('cfg-az-key', tp==='azure');
    show('cfg-az-reg', tp==='azure');
    show('cfg-az-voice', tp==='azure');
    show('cfg-gm-key', tp==='gemini');
    show('cfg-gm-voice', tp==='gemini');
  }
  window._updateCfgViz = updateCfgViz;
  updateCfgViz();
}

// ── File loading ────────────────────────────────────────────────────────────
async function loadFile(file){
  try{
    var buf = await file.arrayBuffer();
    var book = await parseEpub(buf);
    renderBook(book);
  }catch(e){
    alert('Could not open EPUB: '+e.message);
  }
}

// ── Embedded book rendering ─────────────────────────────────────────────────
function renderEmbeddedBook(data){
  if(!data||!data.chapters) return;
  currentBook = data;
  var toc=document.getElementById('toc-list');
  toc.innerHTML='';
  data.chapters.forEach(function(ch,i){
    var li=document.createElement('li');
    var a=document.createElement('a');
    a.textContent=ch.title||('Chapter '+(i+1));
    a.href='#';
    a.onclick=function(idx){return function(e){e.preventDefault();renderEmbeddedChapter(idx);if(window.innerWidth<768)document.getElementById('sidebar').classList.remove('open');};}(i);
    li.appendChild(a);
    toc.appendChild(li);
  });
  document.getElementById('book-title').textContent=data.meta.title;
  document.getElementById('book-author').textContent=data.meta.creator||'';
  document.getElementById('drop-screen').style.display='none';
  document.getElementById('reader').style.display='flex';
  renderEmbeddedChapter(0);
}

function mkVariantPanels(variants){
  if(!variants||!variants.length) return null;
  var wrap=document.createElement('div');
  wrap.className='ai-panels';
  variants.forEach(function(v){
    var det=document.createElement('details');
    det.className='ai';
    var sum=document.createElement('summary');
    var lbl=document.createElement('span');
    lbl.className='ai-label'; lbl.textContent=v.label;
    sum.appendChild(lbl);
    det.appendChild(sum);
    var body=document.createElement('div');
    body.className='ai-body'; body.textContent=v.text;
    det.appendChild(body);
    wrap.appendChild(det);
  });
  return wrap;
}

function renderEmbeddedChapter(idx){
  var data=currentBook;
  if(!data||idx<0||idx>=data.chapters.length) return;
  var ch=data.chapters[idx];
  document.querySelectorAll('#toc-list a').forEach(function(a,i){ a.classList.toggle('active',i===idx); });
  var main=document.getElementById('chapter-content');
  main.innerHTML='';

  var h=document.createElement('h2');
  h.textContent=ch.title;
  main.appendChild(h);

  var panels=mkVariantPanels(ch.variants);
  if(panels) main.appendChild(panels);

  (ch.sections||[]).forEach(function(sec){
    var secEl=document.createElement('div');
    secEl.className='sec-block';
    if(sec.title){
      var sh=document.createElement('h3');
      sh.textContent=sec.title;
      secEl.appendChild(sh);
    }
    var sp=mkVariantPanels(sec.variants);
    if(sp) secEl.appendChild(sp);
    (sec.paras||[]).forEach(function(para){
      var wrap=document.createElement('div');
      wrap.className='para-wrap';
      var p=document.createElement('p');
      if(para.html) p.innerHTML=para.html; else p.textContent=para.text||'';
      wrap.appendChild(p);
      var pp=mkVariantPanels(para.variants);
      if(pp) wrap.appendChild(pp);
      var btns=document.createElement('div');
      btns.className='para-btns';
      var ttsBtn=document.createElement('button');
      ttsBtn.className='para-tts'; ttsBtn.textContent='🔊'; ttsBtn.title='Read aloud';
      ttsBtn.onclick=function(){
        ttsBtn.textContent='⏹';
        ttsSpeak(p.textContent).catch(function(e){alert(e.message);}).finally(function(){ttsBtn.textContent='🔊';});
      };
      var llmBtn=document.createElement('button');
      llmBtn.className='para-llm'; llmBtn.textContent='✦'; llmBtn.title='Ask LLM';
      llmBtn.onclick=function(){
        var slot=wrap.querySelector('.ai-result');
        if(slot){slot.remove();return;}
        slot=document.createElement('p'); slot.className='ai-result'; wrap.appendChild(slot);
        llmSummarize(p.textContent,slot).catch(function(){});
      };
      btns.appendChild(ttsBtn); btns.appendChild(llmBtn);
      wrap.appendChild(btns);
      secEl.appendChild(wrap);
    });
    main.appendChild(secEl);
  });

  buildChNav(idx);
}

function buildChNav(idx){
  var data=currentBook;
  var embedded = !!(data && data.meta);
  var nav=document.getElementById('ch-nav');
  nav.innerHTML='';
  if(idx>0){
    var b=document.createElement('button');
    b.textContent='← '+(data.chapters[idx-1].title||'Prev');
    b.onclick=function(){embedded?renderEmbeddedChapter(idx-1):goChapter(idx-1);};
    nav.appendChild(b);
  }
  var counter=document.createElement('span');
  counter.textContent='Chapter '+(idx+1)+' / '+data.chapters.length;
  nav.appendChild(counter);
  if(idx<data.chapters.length-1){
    var b2=document.createElement('button');
    b2.textContent=(data.chapters[idx+1].title||'Next')+' →';
    b2.onclick=function(){embedded?renderEmbeddedChapter(idx+1):goChapter(idx+1);};
    nav.appendChild(b2);
  }
  document.getElementById('chapter-content').scrollTop=0;
}

// ── Init ────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', function(){
  buildSettingsPanel();

  document.getElementById('cfg-btn').onclick=function(){
    var p=document.getElementById('settings-panel');
    p.hidden=!p.hidden;
    if(!p.hidden && window._updateCfgViz) window._updateCfgViz();
  };

  document.getElementById('open-btn').onclick=function(){
    document.getElementById('file-in').click();
  };

  document.getElementById('file-in').onchange=function(e){
    var f=e.target.files[0]; if(f) loadFile(f);
  };

  var drop=document.getElementById('drop-screen');
  drop.addEventListener('dragover',function(e){e.preventDefault();drop.classList.add('over');});
  drop.addEventListener('dragleave',function(){drop.classList.remove('over');});
  drop.addEventListener('drop',function(e){
    e.preventDefault(); drop.classList.remove('over');
    var f=e.dataTransfer.files[0]; if(f) loadFile(f);
  });

  document.getElementById('menu-btn').onclick=function(){
    document.getElementById('sidebar').classList.toggle('open');
  };

  var dataEl=document.getElementById('book-data');
  if(dataEl){
    try{
      var data=JSON.parse(dataEl.textContent);
      if(data && data.chapters) renderEmbeddedBook(data);
    }catch(e){ console.warn('Embedded book parse error',e); }
  }
});
})();
