// ==UserScript==
// @name         DragonScape local level 99
// @namespace    https://github.com/madisparn/dragonscape-gameplay
// @version      1.6.0
// @downloadURL  https://raw.githubusercontent.com/madisparn/temp_json/main/scratch/DragonScape-Level99.user.js
// @updateURL    https://raw.githubusercontent.com/madisparn/temp_json/main/scratch/DragonScape-Level99.user.js
// @description  Preview level 99 and simulate +100M gold and +10K diamonds in the game tab. Export current save or skill XP. Raise gold to 10 million or skills to level 99 in the local browser save after confirmation.
// @match        https://dragonscapeidle.com/*
// @run-at       document-start
// @inject-into  content
// @noframes
// @grant        none
// ==/UserScript==

(() => {
  'use strict';
  if (self !== top || location.origin !== 'https://dragonscapeidle.com') return;
  const key = 'idle_skiller_final_v1';
  const request = 'ds-level99-request-v2';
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
  const goldTarget = 10000000;
  function canRaiseGold(gold) {
    return Number.isFinite(gold) && gold >= 0 && gold < goldTarget;
  }
  function describeEdit(mode,save,below) {
    if (mode === 'gold' && canRaiseGold(save.state.gold))
      return 'Raise gold from '+save.state.gold.toLocaleString('en-US')+' to 10,000,000 without changing skills';
    if (mode === 'levels' && below.length) return 'Raise '+below.length+' skills to 99 without changing gold';
    throw Error('No eligible change. Refresh the preview.');
  }
  function apply() {
    const pending = sessionStorage.getItem(request);
    if (!pending) return '';
    sessionStorage.removeItem(request);
    const {userId,at,mode} = JSON.parse(pending);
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
    if (mode === 'gold') save.state.gold = goldTarget;
    else for (const k of below) xp[k] = target;
    const updated = JSON.stringify(save);
    localStorage.setItem(key,updated);
    if (localStorage.getItem(key) !== updated) throw Error('Could not verify the local change.');
    if (mode === 'gold') return 'Local gold set to 10,000,000. Check after sync.';
    return 'Updated '+below.length+' local skills. Check levels after sync.';
  }
  let message;
  try { message = apply(); } catch (e) { message = 'Level 99: '+e.message; }
  // Match the offline tracker, including the linear steps beyond level 600.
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

  function simulatedBalances({gold,gems}) {
    const total = (value,bonus) => {
      if (!Number.isFinite(value) || value < 0 || value + bonus > Number.MAX_SAFE_INTEGER)
        throw Error('Balance unavailable');
      return (value + bonus).toLocaleString('en-US',{maximumFractionDigits:8});
    };
    return 'Gold '+total(gold,100000000)+' · Diamonds '+total(gems,10000);
  }
  let stopSimulation;
  function simulate(owner) {
    stopSimulation?.();
    const bar = document.createElement('button');
    bar.type = 'button';
    bar.style.cssText = 'position:fixed;bottom:calc(12vh + env(safe-area-inset-bottom,0px));left:50%;transform:translateX(-50%);z-index:2147483647;width:max-content;max-width:96vw;padding:9px 14px;background:#11232c;color:#ffda8b;border:1px solid #769e9a;border-radius:12px;white-space:pre-line;font:600 14px/1.5 system-ui';
    let timer;
    function stop() {
      clearInterval(timer);
      bar.remove();
      stopSimulation = null;
    }
    function update() {
      try {
        const {save} = read();
        if (save.userId !== owner) throw Error('Account changed');
        const text = 'Simulation · Tap to dismiss\n'+simulatedBalances(save.state);
        if (bar.textContent !== text) bar.textContent = text;
        return true;
      } catch {
        stop();
        return false;
      }
    }
    if (!update()) return false;
    bar.onclick = stopSimulation = stop;
    document.body.append(bar);
    timer = setInterval(update,3000);
    return true;
  }

  function showPreview(requestEdit) {
    const dialog = document.createElement('dialog');
    dialog.setAttribute('aria-label','Level 99 preview');
    dialog.style.cssText = 'background:#11232c;color:#f5faf9;width:min(94vw,480px);max-width:96vw;max-height:86dvh;overflow:auto;box-sizing:border-box;border:1px solid #769e9a;border-radius:16px;padding:0;margin:auto;font:14px/1.45 system-ui;text-align:left';
    function add(parent,tag,text,style='') {
      const node = document.createElement(tag);
      node.textContent = text;
      node.style.cssText = style;
      parent.append(node);
      return node;
    }
    const header = add(dialog,'div','','position:sticky;top:0;background:#183642;padding:12px;display:flex;align-items:center;gap:8px');
    add(header,'strong','Level 99 preview','flex:1;font-size:17px');
    const btn = 'background:#27505b;color:white;border:0;border-radius:8px;padding:10px;font:14px system-ui';
    const refresh = add(header,'button','Refresh',btn);
    const close = add(header,'button','Close',btn);
    refresh.type = close.type = 'button';
    const body = add(dialog,'div','','padding:12px');
    function render() {
      body.replaceChildren();
      try {
        const {save,xp,below} = read();
        const rows = projectSkills(xp);
        const sum = field => rows.reduce((total,row)=>total+row[field],0);
        const fmt = n => Math.ceil(n).toLocaleString('en-US');
        add(body,'div','Total level  '+fmt(sum('level'))+' → '+fmt(sum('projected')),'font-size:20px;color:#99dfbf;font-weight:700');
        add(body,'div',fmt(sum('gap'))+' XP needed · '+rows.filter(r=>r.gap>0).length+' skills below 99','color:#ffda8b');
        const panel = add(body,'div','','background:#183642;border-radius:10px;padding:10px;margin:12px 0');
        add(panel,'strong','Currency simulation · Display only');
        try {
          add(panel,'p',simulatedBalances(save.state),'color:#ffda8b;margin:6px 0');
          const start = add(panel,'button','Simulate +100M gold & +10K diamonds',btn+';width:100%;background:#14674c');
          start.type = 'button';
          start.onclick = () => {
            if (simulate(save.userId)) dialog.close();
            else render();
          };
        } catch {
          add(panel,'p','Waiting for valid gold and diamond balances.');
        }
        add(body,'strong','Local save edits');
        const gold = save.state.gold;
        const valid = Number.isFinite(gold) && gold >= 0;
        add(body,'div',valid ? 'Gold  '+gold.toLocaleString('en-US')+' → '+Math.max(gold,goldTarget).toLocaleString('en-US') : 'Gold unavailable','margin:10px 0;color:#ffda8b;font-size:17px');
        if (canRaiseGold(gold)) {
          const cash = add(body,'button','Apply 10M gold only',btn+';width:100%;background:#ffda8b;color:#13262e;font-weight:700');
          cash.type = 'button';
          cash.onclick = () => requestEdit(save.userId,'gold');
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
    dialog.onclose = () => dialog.remove();
    render();
    document.body.append(dialog);
    dialog.showModal();
  }

  function mount() {
    if (document.getElementById('ds-99')) return;
    const b = document.createElement('button');
    b.id = 'ds-99';
    b.type = 'button';
    b.style.cssText = 'position:fixed;right:6px;bottom:30%;z-index:2147483647;background:#fde4a0;color:#242014;border-radius:10px;padding:12px;font:14px system-ui;max-width:210px';
    document.body.append(b);
    const current = document.createElement('button');
    current.type = 'button';
    current.id = 'ds-current-export';
    current.textContent = 'Export current save';
    current.style.cssText = b.style.cssText + ';bottom:auto;top:36%;background:#14674c;color:white';
    if (document.getElementById('ds-local-export')) current.style.top = '45%';
    document.body.append(current);
    const preview = document.createElement('button');
    preview.type = 'button';
    preview.id = 'ds-level-preview';
    preview.textContent = 'Level 99 preview';
    preview.style.cssText = b.style.cssText + ';bottom:auto;top:36%;transform:translateY(calc(-100% - 6px));background:#235475;color:white';
    preview.onclick = () => showPreview(requestEdit);
    document.body.append(preview);
    current.onclick = () => {
      try {
        const {raw,xp} = read();
        const dialog = document.createElement('dialog');
        dialog.style.cssText = 'background:#13262e;color:white;max-width:min(86vw,410px);border:1px solid #99dfbf;border-radius:14px;padding:20px;margin:auto;font:16px/1.5 system-ui';
        const values = Object.fromEntries(skills.filter(k => Number.isFinite(xp[k])).map(k => [k,xp[k]]));
        const count = Object.values(values).filter(v => v >= target).length;
        dialog.textContent = 'Current local save · v1.6.0 — ' + count + ' of ' + skills.length +
          ' skills at level 99 or higher. Share only the XP report. Keep the full save private.';
        const urls = [];
        function add(label, filename, data) {
          const a = document.createElement('a');
          a.textContent = label;
          a.href = URL.createObjectURL(new Blob([data],{type:'application/json'}));
          urls.push(a.href);
          a.download = 'DragonScape-' + filename + '-' + Date.now() + '.json';
          a.style.cssText = 'display:block;background:#99dfbf;color:#13262e;padding:12px;margin:12px 0;border-radius:8px;text-align:center';
          dialog.append(a);
        }
        add('Download XP only','XP',JSON.stringify({xp:values},null,2));
        add('Download current save','current',raw);
        const close = document.createElement('button');
        close.type = 'button';
        close.textContent = 'Close';
        close.style.cssText = 'padding:10px;color:white;background:transparent;font:16px system-ui';
        close.onclick = () => dialog.close();
        dialog.append(close);
        dialog.onclose = () => {
          dialog.remove();
          setTimeout(() => urls.forEach(url => URL.revokeObjectURL(url)),30000);
        };
        document.body.append(dialog);
        dialog.showModal();
      } catch (e) { alert('Current save: '+e.message); }
    };
    function show() {
      b.textContent = message || 'Edit save · v1.6.0';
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
        if (!confirm(note+'Close other game tabs and export your original save first. Reload to review this change? '+edit+'.')) return;
        sessionStorage.setItem(request,JSON.stringify({userId:save.userId,mode,at:Date.now()}));
        location.reload();
      } catch (e) { alert('Level 99: '+e.message); }
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',mount,{once:true});
  else mount();
})();
