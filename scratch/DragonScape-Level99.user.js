// ==UserScript==
// @name         DragonScape local level 99
// @namespace    https://github.com/madisparn/dragonscape-gameplay
// @version      1.9.38
// @downloadURL  https://raw.githubusercontent.com/madisparn/temp_json/main/scratch/DragonScape-Level99.user.js?v=1.9.38
// @updateURL    https://raw.githubusercontent.com/madisparn/temp_json/main/scratch/DragonScape-Level99.user.js?v=1.9.38
// @description  Choose local skill, combat, farming and exploring speed and preview level 99. Add 1 billion gold or raise skills to level 99 in the local browser save after confirmation.
// @match        https://dragonscapeidle.com/*
// @run-at       document-start
// @inject-into  page
// @noframes
// @grant        none
// ==/UserScript==

(() => {
  'use strict';
  if (self !== top || location.origin !== 'https://dragonscapeidle.com') return;
  const key = 'idle_skiller_final_v1';
  const request = 'ds-level99-request-v3';
  // Never move or delete the original shared key. Only its owner may use it.
  const legacyKey = 'ds-level99-original-v1';
  const backupKey = id => 'ds-level99-original-v2:' + encodeURIComponent(id);
  function backupFor(id) {
    const own = localStorage.getItem(backupKey(id));
    if (own !== null) {
      if (JSON.parse(own)?.userId !== id) throw Error('Backup owner mismatch.');
      return own;
    }
    const previous = localStorage.getItem(legacyKey);
    if (previous === null) return null;
    const owner = JSON.parse(previous)?.userId;
    if (!owner || typeof owner !== 'string') throw Error('Cannot identify the previous backup owner.');
    return owner === id ? previous : null;
  }
  const skills = 'fishing woodcutting cooking mining smithing firemaking crafting fletching thieving exploring melee ranged magic hitpoints runecrafting farming prayer brewing pets'.split(' ');
  const target = 13500000;
  function read() {
    const raw = localStorage.getItem(key);
    const save = JSON.parse(raw);
    const xp = save?.state?.xp;
    if (typeof save?.userId !== 'string' || !save.userId.trim() || save.userId === 'guest' ||
        !xp || Array.isArray(xp) || !skills.some(k => Number.isFinite(xp[k])) ||
        skills.some(k => k in xp && (!Number.isFinite(xp[k]) || xp[k] < 0))) {
      throw Error('Wait for a valid signed-in browser save.');
    }
    const below = skills.filter(k => (xp[k] ?? 0) < target);
    return {raw,save,xp,below};
  }
  const goldBonus = 1_000_000_000;
  const goldLimit = 100_000_000_000; // Local save limit
  function canRaiseGold(gold) {
    return Number.isFinite(gold) && gold >= 0 && gold <= goldLimit - goldBonus;
  }
  function describeEdit(mode,save,below) {
    if (mode === 'gold' && canRaiseGold(save.state.gold))
      return 'Add 1,000,000,000 gold ('+save.state.gold.toLocaleString('en-US')+' → '+
        (save.state.gold+goldBonus).toLocaleString('en-US')+') without changing skills';
    if (mode === 'levels' && below.length) return 'Raise '+below.length+' skills to 99 without changing gold';
    throw Error('No eligible change. Refresh the preview.');
  }
  function apply() {
    const pending = sessionStorage.getItem(request);
    if (!pending) return '';
    sessionStorage.removeItem(request);
    const {userId,at,mode} = JSON.parse(pending);
    if (mode!=='levels' && mode!=='gold') return 'Cancelled unsupported edit.';
    const {raw,save,xp,below} = read();
    if (userId !== save.userId) return 'Cancelled: different local account. Verify your character.';
    const elapsed = Date.now() - at;
    if (!Number.isFinite(at) || elapsed < 0 || elapsed > 30000) {
      return 'Cancelled: reload outside the 30-second window. Tap to dismiss.';
    }
    const phase = document.readyState;
    const earlyBoot = phase === 'interactive' &&
      document.querySelector('#root > #boot-screen') &&
      performance.getEntriesByType('navigation')[0]?.domContentLoadedEventStart === 0;
    if (phase !== 'loading' && !earlyBoot) {
      return 'Cancelled: Firefox started the script too late (' + phase + '). Check document-start in Violentmonkey.';
    }
    const edit = describeEdit(mode,save,below);
    if (!confirm(edit+' in this browser save? The game may sync or replace the edit. Your account and leaderboard may be affected.')) return 'Cancelled.';
    // Preserve the first backup even if a cloud sync reverted a previous edit.
    const original = backupFor(save.userId);
    const backup = original === null ? backupKey(save.userId)
      : 'ds-level99-latest-v1:' + encodeURIComponent(save.userId);
    const previous = localStorage.getItem(backup);
    if (previous !== null && JSON.parse(previous)?.userId !== save.userId)
      throw Error('Backup owner mismatch.');
    if (localStorage.getItem(key) !== raw) throw Error('Save changed. No edit made.');
    localStorage.setItem(backup,raw);
    if (localStorage.getItem(backup) !== raw || localStorage.getItem(key) !== raw) {
      throw Error('Backup failed or save changed. No edit made.');
    }
    if (mode === 'gold') save.state.gold += goldBonus;
    else for (const k of below) xp[k] = target;
    const updated = JSON.stringify(save);
    localStorage.setItem(key,updated);
    if (localStorage.getItem(key) !== updated) throw Error('Could not verify the local change.');
    if (mode === 'gold') return 'Local gold now '+save.state.gold.toLocaleString('en-US')+'. Check after sync.';
    return 'Updated '+below.length+' local skills. Check levels after sync.';
  }
  let message;
  try { message = apply(); } catch (e) { message = 'Level 99: '+e.message; }
  // Keep only the opening balance and account identity in this tab.
  let openingGold;
  try {
    const {save} = read();
    openingGold = {owner:save.userId,value:save.state.gold};
  } catch {}
  // Keep short, filtered diagnostics in memory only. Do not retain response objects.
  const cloudReports=[];
  const rewardWarnings=[];
  let reportSequence=0;
  const knownErrorCodes=new Set(['not-found','failed-precondition','permission-denied',
    'unauthenticated','deadline-exceeded','unavailable','resource-exhausted',
    'internal','unknown','aborted','cancelled','invalid-argument','already-exists',
    'out-of-range','unimplemented','data-loss']);

  function reportedCode(error) {
    if (typeof error?.code!=='string') return '';
    const code=error.code.replace(/^(functions|firestore)\//,'');
    return knownErrorCodes.has(code)?code:'';
  }

  function recordReport(history,limit,label,lines) {
    const time=new Date().toLocaleTimeString(undefined,{
      hour:'numeric',minute:'2-digit',second:'2-digit',fractionalSecondDigits:3
    });
    const title=time+' · '+label;
    history.unshift({order:++reportSequence,title,context:'',body:lines.join('\n')});
    if (history.length>limit) history.pop();
  }

  function recentReports() {
    return [...cloudReports,...rewardWarnings].sort((a,b)=>b.order-a.order);
  }

  function warningText(value) {
    if (typeof value!=='string') return '';
    const text=value.slice(0,1200).replace(/\s+/g,' ').trim();
    if (/[{}[\]@]|https?:|[\\/]|(?:\b(?:uid|email|bearer|password|token|secret|authorization|cookie|session|userId|accountId|playerId|apiKey)\b)|[\w-]{24,}|\d{9,}/i.test(text))
      return '[private or structured text hidden]';
    return text.slice(0,240);
  }
  function errorDetails(error,code) {
    const lines=[];
    const details=error?.details;
    const status=[error?.response?.status,error?.httpStatus,details?.httpStatus,error?.status]
      .find(value=>Number.isInteger(value) && value>=100 && value<=599);
    if (status!==undefined) lines.push('Reported HTTP status · '+status);
    const message=warningText(error?.message ?? error);
    if (message) lines.push('Message · '+message);
    if (typeof details==='string' && warningText(details)!==message && details.trim())
      lines.push('Details · '+warningText(details));
    if (details && typeof details==='object') {
      for (const [field,label] of Object.entries({
        reason:'Reason',code:'Detail code',status:'Status',message:'Detail message',
        errorCode:'Error code',cause:'Cause',description:'Description'
      })) {
        const value=warningText(details[field]);
        if (value && value!==message) lines.push(label+' · '+value);
      }
      if (typeof details.retryable==='boolean') lines.push('Retryable · '+(details.retryable?'yes':'no'));
      for (const [field,unit] of [['retryAfterMs','ms'],['retryAfterSeconds','s']]) {
        const delay=details[field];
        if (Number.isFinite(delay) && delay>=0 && delay<=86400000)
          lines.push('Retry after · '+delay+' '+unit);
      }
    }
    if (!lines.length || (lines.length===1 && message.toLowerCase()===code))
      lines.push('No further error details available.');
    return lines;
  }
  // Page-local observations only. A silent periodic save may produce no signal.
  const cloud={xpGap:'',retryAt:0,pending:'No status yet',success:'None observed',failure:'None observed'};
  const observed=label=>label+' · '+new Date().toLocaleTimeString();
  window.addEventListener('app:cloud-sync-status',event=>{
    const pending=event.detail?.intentUnsynced;
    if (typeof pending!=='boolean') return;
    const status=pending?'Changes pending':'Pending changes cleared';
    cloud.pending=observed(status);
    recordReport(cloudReports,8,'Sync status · '+status,['Game status event']);
    if (!pending) {
      cloud.xpGap='';
      cloud.retryAt=0;
      cloud.success=observed('Sync confirmed');
    }
  });
  function cloudMessage(prefix,error) {
    if (typeof prefix!=='string') return;
    if (prefix==='[Sync] Background cloud save completed.' ||
        prefix==='[Sync] Immediate cloud save successful. New version:') {
      cloud.xpGap='';
      cloud.retryAt=0;
      const label=prefix.includes('Background')?'Background save':'Immediate save';
      cloud.success=observed(label);
      recordReport(cloudReports,8,label+' completed',['Save completion reported by the game']);
      return;
    }
    const hold=/^\[CloudSave\] (.+) \(retry in (\d{1,3}) s\)$/.exec(prefix);
    if (hold) {
      const message=hold[1];
      // The game rounds attempted total XP minus the cloud's clockXp.
      // Keep the observation tied to this attempt, never to a later local autosave.
      const match=/^\[XpClock\] STUCK: a gain of (\d+) XP is more than a day of credit; save held until an admin raises clockXp$/.exec(message);
      const gain=match ? Number(match[1]) : NaN;
      cloud.xpGap=Number.isSafeInteger(gain) && gain>0
        ? observed('Blocked save vs cloud XP record · +'+gain.toLocaleString('en-US')+' XP (rounded)')
        : 'XP difference unavailable for this attempt';
      const detail=message.startsWith('[XpClock] no server time')?'Server time unavailable for XP check':
        message.startsWith('[XpClock] STUCK:')?'XP gain exceeds one day of credit. Game reports admin action required.':
        message.startsWith('[XpClock] this gain needs the clock at ')?'XP gain is ahead of server time':
        message.startsWith('[GemCap] cap unreadable')?'Could not read the diamond limit':
        /^\[GemCap\] \d+ gems pass the cap/.test(message)?'Diamond balance exceeds the limit':
        'Unrecognized save hold';
      cloud.retryAt=Date.now()+Number(hold[2])*1000;
      cloud.failure=observed('Save delayed · '+detail+' ('+hold[2]+' s)');
      recordReport(cloudReports,8,'Cloud save held',[
        'Game save warning',detail,'Retry interval · '+hold[2]+' s',cloud.xpGap
      ]);
      return;
    }
    const reason=prefix.startsWith('[CloudSave] Firestore refused the save.')?'Save refused until reload':
      prefix.startsWith('[CloudSave] CURSOR CONFLICT:')?'Save cursor conflict':
      prefix.startsWith('[CloudSave] CONFLICT:')?'Cloud state conflict':
      prefix.startsWith('[CloudSave] LEASE FENCE:')?'Session ownership conflict':
      prefix.startsWith('[CloudSave] REFUSED:')?'Save refused':
      prefix.startsWith('[CloudSave] save threw for users/')?'Cloud save error':

      prefix==='Periodic cloud save failed:'?'Periodic save failed':
      prefix==='[Sync] Immediate cloud save failed:'?'Immediate save failed':
      prefix==='[Sync] Background cloud save failed:'?'Background save failed':'';
    if (!reason) return;
    const code=reportedCode(error);
    const label=reason+(code?' · '+code:'');
    cloud.failure=observed(label);
    recordReport(cloudReports,8,label,errorDetails(error,code));
  }
  for (const method of ['log','error','warn']) {
    try {
      const original=console[method];
      if (typeof original!=='function') continue;
      console[method]=function(...args) {
        try {
          const [prefix,error]=args;
          cloudMessage(prefix,error);
          const kind=prefix==='[GameReward] claim failed, will retry:' ? 'Reward request' :
            prefix==='[Inbox] reclaim receipt not stamped:' ? 'Inbox receipt' : '';
          if (method==='warn' && kind) {
            const code=reportedCode(error)||'unspecified';
            recordReport(rewardWarnings,3,kind+' · '+code,errorDetails(error,code));
          }
        } catch {}
        return Reflect.apply(original,console,args);
      };
    } catch {}
  }
  let localSaveFailing=false;
  window.addEventListener('app:local-save-status',event=>{
    localSaveFailing=event.detail?.failing===true;
  });
  function goldStatus(save) {
    const format = value => Number.isFinite(value) && value>=0
      ? value.toLocaleString('en-US') : 'unavailable';
    const current = save.state.gold;
    const start = openingGold?.owner===save.userId ? openingGold.value : undefined;
    const baseline = start===undefined ? 'Gold · ' : 'Gold at startup '+format(start)+' · ';
    const warning = current===0 && Number.isFinite(start) && start>0
      ? ' · Local save dropped to zero since startup.' : '';
    return baseline+'Saved now '+format(current)+warning;
  }
  // Include the linear steps beyond level 600.
  function projectSkills(xp) {
    const thresholds = [0,0];
    const scale = target / (2 ** (98 / 6.75) - 1);
    const step = scale * (2 ** (98 / 6.75) - 2 ** (97 / 6.75));
    const growth = 1.03;
    for (let i=2; i<=99; i++)
      thresholds[i] = Math.round(scale * (2 ** ((i-1)/6.75) - 1));
    for (let i=100; i<=600; i++)
      thresholds[i] = Math.round(target + step * growth * (growth ** (i-99)-1) / (growth-1));
    for (let i=601; i<=999; i++)
      thresholds[i] = thresholds[i-1] + (thresholds[600]-thresholds[599]);
    return skills.map(skill => {
      const value = xp[skill] ?? 0;
      let level = 1;
      while (level < 999 && value >= thresholds[level+1]) level++;
      return {skill,level,projected:Math.max(99,level),gap:Math.max(0,target-value)};
    });
  }

  function showPreview(requestEdit) {
    const browsing=typeof requestEdit!=='function';
    const heading=browsing?'Saved progress':'Level 99 preview';
    const dialog = document.createElement('dialog');
    dialog.setAttribute('aria-label',heading);
    dialog.style.cssText = 'background:#11232c;color:#f5faf9;width:min(94vw,480px);max-width:96vw;max-height:86dvh;overflow:auto;box-sizing:border-box;border:1px solid #769e9a;border-radius:16px;padding:0;margin:auto;font:14px/1.45 system-ui;text-align:left';
    function add(parent,tag,text,style='') {
      const node = document.createElement(tag);
      node.textContent = text;
      node.style.cssText = style;
      parent.append(node);
      return node;
    }
    const header = add(dialog,'div','','position:sticky;top:0;background:#183642;padding:12px;display:flex;align-items:center;gap:8px');
    add(header,'strong',heading,'flex:1;font-size:17px');
    const btn = 'background:#27505b;color:white;border:0;border-radius:8px;padding:10px;font:14px system-ui';
    const refresh = add(header,'button','Refresh',btn);
    const close = add(header,'button','Close',btn);
    refresh.type = close.type = 'button';
    const body = add(dialog,'div','','padding:12px');
    let updateSync=()=>{},section='Overview';
    const tabs=[];
    if (browsing) {
      const nav=document.createElement('nav');
      nav.style.cssText='display:grid;grid-template-columns:1fr 1fr;gap:6px;padding:8px 12px';
      dialog.insertBefore(nav,body);
      for (const name of ['Overview','Skills','Inventory','Diagnostics']) {
        const tab=add(nav,'button',name,btn+';min-height:44px');
        tab.type='button';
        tab.onclick=()=>{ section=name; render(); dialog.scrollTop=0; };
        tabs.push(tab);
      }
    }
    function browseSave() {
      const {save,xp}=read();
      const state=save.state;
      const number=n=>Number.isFinite(n)?n.toLocaleString('en-US'):'Unavailable';
      const row=(name,value,parent=body)=>{
        const item=add(parent,'div','','display:flex;justify-content:space-between;gap:10px;padding:9px 0;border-bottom:1px solid #304851;overflow-wrap:anywhere');
        add(item,'span',name);
        add(item,'strong',value,'color:#99dfbf;text-align:right');
      };
      add(body,'small','Read-only · Refresh reads the latest local save.','color:#ccdade');
      if (section==='Overview') {
        row('Gold',number(state.gold));
        row('Diamonds',number(state.gems));
        row('Achievement tiers claimed',number(Object.values(state.achievementsClaimed??{}).reduce((n,v)=>Number.isSafeInteger(v)&&v>0?n+v:n,0)));
        row('Saved XP',number([...skills,'slayer'].reduce((n,key)=>n+(Number.isFinite(xp[key])?xp[key]:0),0)));
      } else if (section==='Skills') {
        for (const {skill,level} of projectSkills(xp)) {
          const label=({hitpoints:'Health',runecrafting:'Spellcrafting'})[skill]??skill[0].toUpperCase()+skill.slice(1);
          row(label+' · Lv '+level,number(xp[skill]??0)+' XP');
        }
        if (Number.isFinite(xp.slayer)) row('Slayer',number(xp.slayer)+' XP');
      } else {
        const items=Object.entries(state.inventory??{}).filter(([,n])=>Number.isFinite(n)&&n>0).sort(([a],[b])=>a.localeCompare(b));
        if (!items.length) { add(body,'p','No item counts available in this save.'); return; }
        const search=add(body,'input','','display:block;width:100%;box-sizing:border-box;margin:10px 0;padding:10px;font-size:16px');
        search.type='search';
        search.placeholder='Find an item';
        search.setAttribute('aria-label','Find an item');
        const list=add(body,'div','');
        const filter=()=>{
          list.replaceChildren();
          const query=search.value.trim().toLowerCase();
          for (const [id,n] of items) {
            const name=id.replaceAll('_',' ');
            if (name.toLowerCase().includes(query)) row(name,number(n),list);
          }
          if (!list.childElementCount) add(list,'p','No matching items.');
        };
        search.oninput=filter;
        filter();
      }
    }
    function render() {
      body.replaceChildren();
      updateSync=()=>{};
      for (const tab of tabs) {
        const selected=tab.textContent===section;
        tab.setAttribute('aria-pressed',String(selected));
        tab.style.background=selected?'#347864':'#27505b';
      }
      if (browsing && section!=='Diagnostics') {
        try { browseSave(); } catch { add(body,'p','No readable local character save. Diagnostics are still available.'); }
        return;
      }
      const sync=add(body,'div','','background:#183642;border-radius:10px;padding:12px;margin-bottom:10px;user-select:text');
      add(sync,'strong','Cloud saves · since page load','color:#99dfbf');
      const pending=add(sync,'div','');
      const confirmation=add(sync,'div','');
      const problem=add(sync,'div','');
      const gap=add(sync,'div','','color:#ffda8b;font-weight:600;overflow-wrap:anywhere');
      const countdown=add(sync,'div','','color:#ffda8b;font-variant-numeric:tabular-nums');
      add(sync,'small','Some saves are silent.','color:#ccdade');
      const setText=(node,value)=>{
        if (node.textContent!==value) node.textContent=value;
      };
      updateSync=()=>{
        setText(pending,cloud.pending);
        setText(confirmation,'Last confirmation · '+cloud.success);
        setText(problem,'Last problem · '+cloud.failure);
        setText(gap,cloud.xpGap);
        const seconds=Math.ceil((cloud.retryAt-Date.now())/1000);
        setText(countdown,!cloud.retryAt?'':seconds<=0?'Retry window open · No confirmation observed':
          'Retry possible in '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')+
          ' · Around '+new Date(cloud.retryAt).toLocaleTimeString());
      };
      updateSync();
      const copy=add(sync,'button','Copy diagnostics',btn+';display:block;margin-top:8px');
      copy.type='button';
      const notice=add(sync,'div','','color:#99dfbf');
      notice.setAttribute('role','status');
      const snapshot=add(sync,'textarea','','display:none;width:100%;box-sizing:border-box;font:16px system-ui;user-select:text;-webkit-user-select:text');
      snapshot.setAttribute('aria-label','Diagnostics to copy');
      snapshot.readOnly=true;
      snapshot.rows=6;
      copy.onclick=async()=>{
        updateSync();
        const report=[pending.textContent,confirmation.textContent,problem.textContent,gap.textContent,countdown.textContent,
          ...recentReports().map(entry=>[entry.title,entry.context,entry.body].join('\n'))
        ].filter(Boolean).join('\n');
        snapshot.style.display='none';
        notice.textContent='';
        try {
          await navigator.clipboard.writeText(report);
          notice.textContent='Diagnostics copied';
        } catch {
          snapshot.value=report;
          snapshot.style.display='block';
          notice.textContent='Long-press the text and choose Copy.';
          snapshot.focus();
          snapshot.select();
        }
      };
      const reports=add(body,'section','','background:#183642;border-radius:10px;padding:12px;margin-bottom:12px;overflow-wrap:anywhere;user-select:text');
      add(reports,'strong','Save and response history','color:#99dfbf');
      add(reports,'p','Shows save and game response reports. HTTP status appears when supplied by the game. Tap Refresh for new entries. Reloading clears this history.','color:#ccdade;margin:6px 0 10px');
      const entries=recentReports();
      if (!entries.length) add(reports,'div','No save or reward reports recorded.','color:#ccdade');
      for (const [index,entry] of entries.entries()) {
        const block=add(reports,'details','','margin-top:7px');
        block.open=index===0;
        add(block,'summary',entry.title+' · '+entry.context,'color:#ffda8b');
        add(block,'div',entry.body,'white-space:pre-wrap;margin:4px 0 10px');
      }
      if (browsing) return;
      try {
        const {save,xp,below} = read();
        const rows = projectSkills(xp);
        const sum = field => rows.reduce((total,row)=>total+row[field],0);
        const fmt = n => Math.ceil(n).toLocaleString('en-US');
        add(body,'div','Total level  '+fmt(sum('level'))+' → '+fmt(sum('projected')),'font-size:20px;color:#99dfbf;font-weight:700');
        add(body,'div',fmt(sum('gap'))+' XP needed · '+rows.filter(r=>r.gap>0).length+' skills below 99','color:#ffda8b');
        if (localSaveFailing)
          add(body,'p','The game reports a local save failure. Check browser storage before claiming rewards.','color:#ffb6a3');
        const claims=Object.values(save.state.achievementsClaimed ?? {}).reduce(
          (sum,n)=>Number.isSafeInteger(n) && n>0 ? sum+n : sum,0);
        add(body,'div','Saved achievement tiers claimed · '+fmt(claims),'margin-top:10px');
        const gold = save.state.gold;
        add(body,'div',goldStatus(save),'margin:10px 0;color:#ffda8b;font-size:17px');
        add(body,'p','Gold in this browser only. Refresh reads the latest autosave.','color:#ccdade');
        if (canRaiseGold(gold)) {
          const cash = add(body,'button','Add 1B gold only',btn+';width:100%;background:#ffda8b;color:#13262e;font-weight:700');
          cash.type = 'button';
          cash.onclick = () => requestEdit(save.userId,'gold');
        } else if (Number.isFinite(gold) && gold > goldLimit - goldBonus) {
          add(body,'p','Adding 1B would exceed the 100B gold limit.');
        }
        add(body,'p','Gold and skills apply separately. Apply to game raises lower skills to 99 in your local save. Higher levels stay unchanged. Cloud sync may replace or upload the edit.','margin:8px 0;color:#ccdade');
        if (below.length) {
          const applyButton = add(body,'button','Apply to game',btn+';width:100%;background:#ffda8b;color:#13262e;font-weight:700');
          applyButton.type = 'button';
          applyButton.onclick = () => requestEdit(save.userId);
        } else {
          add(body,'strong','All skills are already at least 99.');
        }
        const table = add(body,'table','','width:100%;border-collapse:collapse;font:clamp(12px,3.55vw,15px) system-ui;font-variant-numeric:tabular-nums');
        const names = {hitpoints:'Health',runecrafting:'Spellcrafting'};
        function line(values,tag) {
          const tr = table.insertRow();
          values.forEach((v,i)=>add(tr,tag,v,'padding:8px 1px;border-bottom:1px solid #304851;text-align:'+(i?'right':'left')+';color:'+(i===2?'#99dfbf':'inherit')));
        }
        line(['Skill','Now','Preview','XP needed'],'th');
        for (const r of rows) {
          const label = names[r.skill] ?? r.skill[0].toUpperCase()+r.skill.slice(1);
          line([label,r.level,r.projected,fmt(r.gap)],'td');
        }
        add(body,'p','Missing skills start at level 1. XP gaps are rounded up. Refresh reads the latest local autosave.','color:#ccdade');
      } catch {
        add(body,'p','No readable account save yet. Check your character, wait for an autosave and tap Refresh.');
      }
    }
    refresh.onclick = render;
    close.onclick = () => dialog.close();

    render();
    document.body.append(dialog);
    dialog.showModal();
    const timer=setInterval(()=>{
      const selection=window.getSelection?.();
      if (selection && !selection.isCollapsed && dialog.contains(selection.anchorNode)) return;
      if (document.activeElement?.tagName==='TEXTAREA') return;
      updateSync();
    },1000);
    dialog.onclose=()=>{ clearInterval(timer); dialog.remove(); };
  }

  // The field display and the harvest checks use separate growth calculations.
  // Leave crop definitions, planting timestamps and harvest rewards untouched.
  function rareFactor(speed) {
    return speed===100000 ? 1000 : speed===1000 ? 10 : 1;
  }
  // Keep combat intervals above the browser's ~25-35ms tick/render cycle so
  // player:monster attack ratios and displayed DPS remain accurate.
  function combatFactor(speed) {
    return speed===100000 ? 60 : speed===1000 ? 40 : 1;
  }
  // Capture the original weights once so repeated speed changes cannot compound.
  function rareTables(data,findBonus) {
    const rows=new Map();
    function add(row,key='chance',limit=1) {
      if (!row || rows.has(row)) return;
      const desc=Object.getOwnPropertyDescriptor(row,key);
      if (desc?.writable && Number.isFinite(desc.value) && desc.value>0 && desc.value<=limit)
        rows.set(row,{key,base:desc.value});
    }
    const monsters=[...data.k,...data.aG,...data.aH].flatMap(area=>area.monsters)
      .concat(data.D.flatMap(dungeon=>dungeon.waves));
    for (const enemy of monsters) {
      const table=enemy.lootTable;
      const drops=table ? [...table.possibleDrops??[],...table.hiddenDrops??[]] : enemy.drops??[];
      for (const drop of drops) add(drop,'chance',0.01);
    }
    for (const table of [...data.T.map(target=>target.dropTable),...data.as]) {
      for (const key of ['rareDrops','npcUniqueDrops','areaUniqueDrops'])
        for (const drop of table[key]??[]) add(drop);
    }
    for (const area of data.ar) {
      const bonus=findBonus(area.id);
      if (bonus?.rare) add(bonus);
    }
    for (const pool of Object.values(data.p)) {
      if (pool.every(row=>typeof row.chance==='number')) {
        for (const row of pool) add(row,'chance',0.05);
      } else {
        const total=pool.reduce((sum,row)=>sum+row.pool,0);
        for (const row of pool) if (row.pool/total<0.05) add(row,'pool',total);
      }
    }
    if (!rows.size) throw Error('No supported rare drops');
    return factor=>{
      for (const [row,{key,base}] of rows)
        row[key]=key==='chance' ? Math.min(1,base*factor) : base*factor;
    };
  }

  function combatTables(data) {
    const entries=[];
    const seen=new Set();
    function add(obj) {
      if (!obj || typeof obj!=='object' || seen.has(obj)) return;
      seen.add(obj);
      const desc=Object.getOwnPropertyDescriptor(obj,'attackSpeed');
      if (desc) {
        if (desc.writable && Number.isFinite(desc.value) && desc.value>0)
          entries.push({obj,hasOwn:true,base:desc.value});
      } else {
        entries.push({obj,hasOwn:false,base:2.4});
      }
    }
    for (const area of [...data.k,...data.aG,...data.aH])
      for (const monster of area.monsters??[]) add(monster);
    for (const monster of [...data.aJ??[],...data.cd??[]]) add(monster);
    for (const dungeon of data.D??[])
      for (const wave of dungeon.waves??[]) add(wave);
    for (const item of Object.values(data.U??{})) {
      if (item?.bonus && typeof item.bonus.attackSpeed==='number' && item.bonus.attackSpeed>0) add(item.bonus);
      else if (item && typeof item.attackSpeed==='number' && item.attackSpeed>0) add(item);
    }
    return factor=>{
      const scale=combatFactor(factor);
      for (const {obj,hasOwn,base} of entries) {
        if (scale<=1) {
          if (hasOwn) obj.attackSpeed=base;
          else delete obj.attackSpeed;
        } else {
          obj.attackSpeed=base/scale;
        }
      }
    };
  }

  // 2.170.0 stores startCycle as a React callback followed by the active
  // cycle key ref. Only accept the game's survey timer for a matching key.
  function mountedSurveyCycle(hook) {
    const pair=hook.memoizedState;
    if (!Array.isArray(pair) || typeof pair[0]!=='function' || !Array.isArray(pair[1])) return;
    const [startCycle,deps]=pair;
    const current=deps[2]?.current;
    if (current?.activeSkill!=='exploring' || current.currentActivityId==null ||
        hook.next?.memoizedState?.current!=='exploring-'+current.currentActivityId) return;
    const source=Function.prototype.toString.call(startCycle);
    if (source.includes('actionProgressKey') && source.includes('actionProgressMs') &&
        source.includes('Action watchdog triggered')) return startCycle;
  }

  function connectSkillModifiers(events,crops,getSpeed) {
    const modifiers=typeof events?.getAggregatedModifiers==='function'
      ? events.getAggregatedModifiers : null;
    const growth=crops?.calculateCropGrowth;
    if (typeof modifiers!=='function' || typeof growth!=='function') return false;
    // Previously mounted handlers may hold the unscaled event multiplier.
    // Mark scaled values so the harvest check never applies the speed twice.
    class FarmRate extends Number {
      constructor(base,rate) { super(base*rate); this.base=base; }
    }
    const wrapped=new WeakSet();
    function applySpeedGetters(result) {
      if (!result || typeof result!=='object' || !result.skillSpeedMultipliers || wrapped.has(result))
        return result;
      wrapped.add(result);
      // The game adds this bonus before rolling the silver/gold split.
      for (const key of ['clueDropMultiplier','birdNestChanceMultiplier']) {
        const original=result[key];
        Object.defineProperty(result,key,{enumerable:true,configurable:true,get(){
          const factor=rareFactor(getSpeed());
          return factor===1 ? original : (original??1)*factor;
        }});
      }
      const originalBonus=result.preciousNodeChanceBonus;
      Object.defineProperty(result,'preciousNodeChanceBonus',{
        configurable:true,enumerable:true,
        get() {
          const speed=getSpeed();
          const extra=speed===100000 ? 0.50 : speed===1000 ? 0.10 : 0;
          return extra ? Math.min(1,(originalBonus ?? 0)+extra) : originalBonus;
        }
      });
      const originalStealth=result.thievingStealthBonus;
      Object.defineProperty(result,'thievingStealthBonus',{
        configurable:true,enumerable:true,
        get() {
          const speed=getSpeed();
          const extra=speed===100000 ? 500 : speed===1000 ? 200 : 0;
          return extra ? (originalStealth ?? 0)+extra : originalStealth;
        }
      });
      const speeds=result.skillSpeedMultipliers;
      // Capture event bonuses once, then expose every skill through a getter
      // so a cached modifier object still follows later speed changes.
      const names=new Set([...skills,...Object.keys(speeds)]);
      const bases={};
      for (const skill of names) bases[skill]=speeds[skill];
      for (const skill of names) {
        const initial=bases[skill];
        if (skill==='farming') {
          const base=initial || 1;
          let cached;
          Object.defineProperty(speeds,skill,{
            configurable:true,enumerable:true,
            get() {
              const multiplier=getSpeed();
              if (multiplier===1) return initial;
              if (!cached || Number(cached)!==base*multiplier) cached=new FarmRate(base,multiplier);
              return cached;
            }
          });
        } else {
          Object.defineProperty(speeds,skill,{
            configurable:true,enumerable:true,
            get() {
              const multiplier=getSpeed();
              return multiplier===1 ? initial : (initial || 1)*multiplier;
            }
          });
        }
      }
      return result;
    }
    function isModifiers(value) {
      return !!value && typeof value==='object' &&
        typeof value.skillSpeedMultipliers==='object' && value.skillSpeedMultipliers!==null &&
        typeof value.skillOutputMultipliers==='object' && value.skillOutputMultipliers!==null &&
        'clueDropMultiplier' in value && 'foodHealingMultiplier' in value;
    }
    function isCombatBonuses(value) {
      return !!value && typeof value==='object' &&
        typeof value.weaponAttackSpeed==='number' && typeof value.speedBonus==='number' &&
        'ammoDamageMultiplier' in value;
    }
    function applyCombatSpeedGetter(bonuses) {
      if (!isCombatBonuses(bonuses) || wrapped.has(bonuses)) return;
      if (bonuses.weaponSpeedFromGear && getSpeed()>1) return;
      wrapped.add(bonuses);
      const base=bonuses.weaponAttackSpeed;
      Object.defineProperty(bonuses,'weaponAttackSpeed',{
        configurable:true,enumerable:true,
        get() {
          const scale=combatFactor(getSpeed());
          return scale<=1 ? base : base/scale;
        }
      });
    }
    function wrapCombatRef(ref) {
      if (!ref || typeof ref!=='object' || wrapped.has(ref)) return;
      wrapped.add(ref);
      let current=ref.current;
      applyCombatSpeedGetter(current);
      try {
        Object.defineProperty(ref,'current',{
          configurable:true,enumerable:true,
          get() { return current; },
          set(next) { applyCombatSpeedGetter(next); current=next; }
        });
      } catch {}
    }
    function wrapStunRef(ref) {
      if (!ref || typeof ref!=='object' || wrapped.has(ref)) return;
      wrapped.add(ref);
      let current=ref.current;
      try {
        Object.defineProperty(ref,'current',{
          configurable:true,enumerable:true,
          get() { return current; },
          set(next) { current = getSpeed()>1 && typeof next==='number' && next>1 ? 1 : next; }
        });
      } catch {}
    }
    function upgradeMountedModifiers(findSurvey=false) {
      let survey;
      try {
        const root=document.getElementById('root');
        if (!root) return;
        const containerKey=Object.keys(root).find(k=>k.startsWith('__reactContainer$')||k.startsWith('__reactFiber$'));
        if (!containerKey) return;
        const start=root[containerKey]?.stateNode?.current || root[containerKey];
        if (!start || typeof start!=='object') return;
        const stack=[start];
        const visited=new Set();
        while (stack.length && visited.size<2500) {
          const fiber=stack.pop();
          if (!fiber || typeof fiber!=='object' || visited.has(fiber)) continue;
          visited.add(fiber);
          if (isModifiers(fiber.memoizedProps?.aggregatedModifiers))
            applySpeedGetters(fiber.memoizedProps.aggregatedModifiers);
          let hook=fiber.memoizedState;
          let prev1=null, prev2=null, steps=0;
          while (hook && typeof hook==='object' && steps++<1200) {
            const state=hook.memoizedState;
            if (findSurvey && !survey) survey=mountedSurveyCycle(hook);
            if (isModifiers(state)) applySpeedGetters(state);
            else if (Array.isArray(state) && isModifiers(state[0])) applySpeedGetters(state[0]);
            else if (state && typeof state==='object' && isModifiers(state.current)) {
              applySpeedGetters(state.current);
              if (prev2 && typeof prev2==='object' && prev2.current===0 &&
                  prev1 && typeof prev1==='object' && isCombatBonuses(prev1.current))
                wrapStunRef(prev2);
            }
            else if (isCombatBonuses(state)) applyCombatSpeedGetter(state);
            else if (Array.isArray(state) && isCombatBonuses(state[0])) applyCombatSpeedGetter(state[0]);
            else if (state && typeof state==='object' && isCombatBonuses(state.current)) wrapCombatRef(state);
            prev2=prev1; prev1=state;
            hook=hook.next;
          }
          if (fiber.sibling) stack.push(fiber.sibling);
          if (fiber.child) stack.push(fiber.child);
        }
        return survey;
      } catch {}
    }
    onUpgradeMounted=upgradeMountedModifiers;
    function withSpeed(...args) {
      return applySpeedGetters(modifiers.apply(this,args));
    }
    function check(field,now,fast,multiplier=1,gear) {
      const base=multiplier instanceof FarmRate ? multiplier.base : multiplier;
      const factor=getSpeed();
      const result=growth.call(this,field,now,fast,base*factor,gear);
      // The notification scheduler divides remaining work by its own multiplier.
      const ratio=Number(multiplier)/(base*factor);
      return ratio===1 || !Number.isFinite(ratio) ? result : {...result,remainingMs:result.remainingMs*ratio};
    }
    try {
      events.getAggregatedModifiers=withSpeed;
      crops.calculateCropGrowth=check;
      if (events.getAggregatedModifiers===withSpeed && crops.calculateCropGrowth===check) {
        upgradeMountedModifiers();
        return true;
      }
    } catch {}
    if (events.getAggregatedModifiers===withSpeed) events.getAggregatedModifiers=modifiers;
    if (crops.calculateCropGrowth===check) crops.calculateCropGrowth=growth;
    return false;
  }

  // Match the live main bundle, but require verified exports before acceleration.
  const build = {
    version:'2.170.0', events:'e4', crops:'cl', duration:'ex'
  };
  // The game's conflict review is a separate overlay in 2.168.0.
  const recoverySelector='div.fixed.inset-0[class~="z-[420]"]';
  // Yield on game dialogs, pause/update alertdialogs and conflict recovery.
  const modalSelector='[role="dialog"][aria-modal="true"],[role="alertdialog"][aria-modal="true"],'+recoverySelector;
  let speed=1, modal=false, skillsReady=false, hookFailed=false, setRare=null, setCombat=null, entryScript=null;
  let appliedSpeed=1;
  let onHookChange=()=>{}, onUpgradeMounted=()=>{};
  const rate=()=>modal ? 1 : speed;
  function syncSpeed(next=speed) {
    const active=document.hidden || modal ? 1 : next;
    // A survey snapshots its interval at start, including when a dialog
    // opens or the tab is hidden. Re-arm it once on returning to fast mode.
    // startCycle cancels the old timer and applies the game's own 100ms floor.
    const startCycle=skillsReady && active>1 && appliedSpeed===1 ? onUpgradeMounted(true) : null;
    speed=next;
    appliedSpeed=skillsReady ? active : 1;
    if (setRare) setRare(rareFactor(active));
    if (setCombat) setCombat(active);
    document.documentElement.classList.toggle('ds-quiet-feed',active>1);
    syncFeedNoise(active>1);
    if (startCycle) startCycle();
  }
  function isQuietToastText(text) {
    return /^\s*(?:action failed|(?:starfall strike|bonus shot|double shot|first shot|max hit|double cast)!?)(?:\s*[×x]\s*\d+)?\s*$/i.test(text) ||
      /\+\s*[\d,.\s]+\s+(?:.*\bXP|GP)\b/i.test(text) ||
      /^\s*(?:killed\s+|auto-?ate\b|consumed\s+|grave's refusal saved\b|auto-(?:buy|bait)\b|(?:ammo|runes|herbs) saved\b|lucky socks saved\b)/i.test(text);
  }
  function syncFeedNoise(quiet=!(document.hidden) && rate()>1) {
    for (const toast of document.querySelectorAll('[data-testid="gain-toast"]')) {
      const chip=toast.querySelector('[data-testid="gain-chip"]');
      const text=(chip?.textContent||toast.textContent||'').trim();
      toast.hidden=quiet && isQuietToastText(text);
    }
  }
  {
    const originalTimeout=window.setTimeout;
    const source=Function.prototype.toString;
    function scheduleRespawn(callback,delay,...args) {
      if (rate()>1 && delay===1000 && typeof callback==='function') {
        try {
          const text=source.call(callback);
          if (text.length<100 && text.includes('combatState') && text.includes('FIGHTING'))
            return originalTimeout.call(window,callback,Math.max(1,Math.ceil(delay/rate())),...args);
        } catch {}
      }
      return Reflect.apply(originalTimeout,window,arguments);
    }
    try { window.setTimeout=scheduleRespawn; } catch {}
  }
  const findEntry=()=>Array.from(document.querySelectorAll('script[type="module"][src]')).find(script=>{
    const url=new URL(script.src);
    return url.origin===location.origin && /^\/assets\/main-[^.]+\.js$/i.test(url.pathname);
  });
  function connectEntry(script) {
    if (entryScript) return;
    entryScript=script;
    import(script.src).then(module=>{
      const events=module[build.events];
      const crops=module[build.crops];
      const duration=module[build.duration];
      if (typeof duration!=='function') { hookFailed=true; skillsReady=false; onHookChange(); return; }
      skillsReady=connectSkillModifiers(events,crops,()=>document.hidden ? 1 : rate());
      if (!skillsReady) { hookFailed=true; onHookChange(); return; }
      if (speed>1) syncSpeed();
      import(new URL('./gamedata-CMsLBquv.js',script.src).href).then(data=>{
        setRare=rareTables(data,module.eu);
        setCombat=combatTables(data);
        syncSpeed();
        onHookChange();
      }).catch(()=>{setRare=null; setCombat=null; onHookChange();});
      onHookChange();
    }).catch(()=>{hookFailed=true; skillsReady=false; onHookChange();});
  }
  {
    const initialEntry=findEntry();
    if (initialEntry) connectEntry(initialEntry);
    else if (document.readyState==='loading') {
      const headObserver=new MutationObserver(()=>{
        const found=findEntry();
        if (!found) return;
        headObserver.disconnect();
        connectEntry(found);
      });
      headObserver.observe(document.documentElement||document,{subtree:true,childList:true});
      document.addEventListener('DOMContentLoaded',()=>{
        headObserver.disconnect();
        const found=findEntry();
        if (found) connectEntry(found);
        else if (!entryScript) { hookFailed=true; onHookChange(); }
      },{once:true});
    } else {
      hookFailed=true;
    }
  }
  // Use the game's modifier hooks without accelerating performance.now(),
  // so 2.169 playPace stays at 1x real time and never triggers pace pauses.
  function mountTicks(style,controls) {
    const button = document.createElement('button');
    button.type = 'button';
    button.id = 'ds-ticks';
    button.style.cssText = style + ';bottom:auto;top:36%;background:#26433f;color:#c0f7df';
    const speeds=[1,1000,100000];
    const formatSpeed=value=>value===100000 ? '100K×' : value+'×';
    button.title='Skill, combat, farming, exploring and mining speed · '+speeds.map(formatSpeed).join(' / ')+' · '+build.version;
    const visibilityKey='ds-controls-collapsed-v1';
    let collapsed=false;
    try { collapsed=localStorage.getItem(visibilityKey)==='1'; } catch {}
    const toggle=document.createElement('button');
    toggle.type='button';
    toggle.id='ds-controls-toggle';
    toggle.style.cssText='position:fixed;right:0;top:max(4px,calc(36% - 98px));z-index:2147483647;width:36px;height:44px;padding:0;border:1px solid #90bcb9;border-right:0;border-radius:12px 0 0 12px;color:white;background:#14343c;font:26px/1 system-ui';
    const floating=[...controls,button];
    for (const control of [...floating,toggle]) {
      control.style.opacity='0.5';
      control.style.transition='opacity 120ms';
      control.style.touchAction='manipulation';
      const brighten=()=>{ control.style.opacity='1'; };
      const dim=()=>{ control.style.opacity='0.5'; };
      control.addEventListener('pointerenter',brighten);
      control.addEventListener('pointerdown',brighten);
      for (const event of ['pointerleave','pointerup','pointercancel','blur'])
        control.addEventListener(event,dim);
    }
    function displayControls() {
      toggle.hidden=modal;
      toggle.textContent=collapsed ? '‹' : '›';
      toggle.title=collapsed ? 'Show userscript buttons' : 'Hide userscript buttons';
      toggle.setAttribute('aria-label',toggle.title);
      toggle.setAttribute('aria-expanded',String(!collapsed));
      for (const control of floating) control.hidden=modal || collapsed;
    }
    toggle.onclick=()=>{
      collapsed=!collapsed;
      displayControls();
      try { localStorage.setItem(visibilityKey,collapsed ? '1' : '0'); } catch {}
    };
    displayControls();
    document.body.append(toggle);
    function updateModal() {
      const open=!!document.querySelector(modalSelector);
      if (open===modal) return;
      modal=open;
      syncSpeed();
      displayControls();
    }
    const observer=new MutationObserver(records=>{
      let checkFeed=false;
      for (const record of records) {
        if (record.type==='attributes') { updateModal(); return; }
        for (const nodes of [record.addedNodes,record.removedNodes]) {
          for (const node of nodes) {
            if (node.nodeType===1 && (node.matches(modalSelector)||node.querySelector(modalSelector))) {
              updateModal();
              return;
            }
          }
        }
        if (!document.hidden && rate()>1) checkFeed=true;
      }
      if (checkFeed) syncFeedNoise();
    });
    observer.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['aria-modal','role']});
    if (!document.getElementById('ds-quiet-feed-style')) {
      const feedStyle=document.createElement('style');
      feedStyle.id='ds-quiet-feed-style';
      feedStyle.textContent='html.ds-quiet-feed .skill-gain-float{opacity:0!important;visibility:hidden!important}html.ds-quiet-feed [data-testid="gain-toast"][hidden]{display:none!important}';
      (document.head||document.documentElement).append(feedStyle);
    }
    updateModal();
    function label() {
      if (hookFailed) { button.textContent='Speed · unsupported build'; return; }
      if (!skillsReady) { button.textContent='Speed '+formatSpeed(speed)+(speed===1 ? '' : ' · waiting'); return; }
      const status=setRare ? 'rare '+rareFactor(speed)+'×' : 'farm/ore/explore';
      button.textContent='Speed '+formatSpeed(speed)+(speed===1 ? '' : ' · '+status);
    }
    onHookChange=label;
    button.onclick=()=>{
      if (!entryScript || hookFailed) return;
      syncSpeed(speeds[(speeds.indexOf(speed)+1)%speeds.length]);
      label();
    };
    document.addEventListener('visibilitychange',()=>syncSpeed());
    window.addEventListener('pagehide',()=>{syncSpeed(1); label();});
    label();
    document.body.append(button);
  }

  function mount() {
    if (document.getElementById('ds-controls-toggle')) return;
    const b = document.createElement('button');
    b.id = 'ds-99';
    b.type = 'button';
    b.style.cssText = 'position:fixed;right:6px;bottom:30%;z-index:2147483647;background:#fde4a0;color:#242014;border-radius:10px;padding:12px;font:14px system-ui;max-width:210px';
    document.body.append(b);
    const preview = document.createElement('button');
    preview.type = 'button';
    preview.id = 'ds-level-preview';
    preview.textContent = 'Level 99 preview';
    preview.style.cssText = b.style.cssText + ';bottom:auto;top:36%;transform:translateY(calc(-100% - 6px));background:#235475;color:white';
    preview.onclick = () => showPreview(requestEdit);
    document.body.append(preview);
    mountTicks(b.style.cssText,[b,preview]);
    function show() {
      b.textContent = message || 'Edit save · v1.9.38';
      try {
        if (!message && backupFor(read().save.userId) !== null) { b.remove(); return; }
      } catch {}
      if (!b.isConnected) document.body.append(b);
    }
    show();
    window.addEventListener('storage', event => {
      if (event.key === key || event.key === legacyKey || event.key?.startsWith('ds-level99-original-v2:')) show();
    });
    b.onclick = () => requestEdit();
    function requestEdit(previewOwner,mode='levels') {
      try {
        if (!previewOwner && message) { message = ''; show(); return; }
        const {save,below} = read();
        if (previewOwner && previewOwner !== save.userId)
          return alert('Account changed. Refresh the preview and verify your character.');
        const repeat = backupFor(save.userId) !== null;
        const edit = describeEdit(mode,save,below);
        const note = repeat ? 'Your original backup stays intact. The latest pre-edit backup will be replaced. ' : '';
        if (!confirm(note+'Close other game tabs first. Reload to review this change? '+edit+'.')) return;
        sessionStorage.setItem(request,JSON.stringify({userId:save.userId,mode,at:Date.now()}));
        location.reload();
      } catch (e) { alert('Level 99: '+e.message); }
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',mount,{once:true});
  else mount();
})();
