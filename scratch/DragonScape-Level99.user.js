// ==UserScript==
// @name         DragonScape local level 99
// @namespace    https://github.com/madisparn/dragonscape-gameplay
// @version      1.2.1
// @downloadURL  https://raw.githubusercontent.com/madisparn/temp_json/main/scratch/DragonScape-Level99.user.js
// @updateURL    https://raw.githubusercontent.com/madisparn/temp_json/main/scratch/DragonScape-Level99.user.js
// @description  Export current save or skill XP. Raise skills below level 99 in the local browser save once, after confirmation.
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
  const request = 'ds-level99-request-v1';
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
  function apply() {
    const pending = sessionStorage.getItem(request);
    if (!pending) return '';
    sessionStorage.removeItem(request);
    const {userId,at} = JSON.parse(pending);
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
    if (!below.length) return 'All skills are already at least 99.';
    if (!confirm('Raise '+below.length+' skills to 99 in this browser save? Higher levels stay unchanged. The game may sync or replace the edit. Your account and leaderboard may be affected.')) return 'Cancelled.';
    const backup = backupKey(save.userId);
    if (localStorage.getItem(key) !== raw) throw Error('Save changed. No edit made.');
    if (backupFor(save.userId) !== null) throw Error('An earlier backup exists. No changes made.');
    localStorage.setItem(backup,raw);
    if (localStorage.getItem(backup) !== raw || localStorage.getItem(key) !== raw) {
      throw Error('Backup failed or save changed. No edit made.');
    }
    for (const k of below) xp[k] = target;
    const updated = JSON.stringify(save);
    localStorage.setItem(key,updated);
    if (localStorage.getItem(key) !== updated) throw Error('Could not verify the local change.');
    return 'Updated '+below.length+' local skills. Check levels after sync.';
  }
  let message;
  try { message = apply(); } catch (e) { message = 'Level 99: '+e.message; }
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
    current.onclick = () => {
      try {
        const {raw,xp} = read();
        const dialog = document.createElement('dialog');
        dialog.style.cssText = 'background:#13262e;color:white;max-width:min(86vw,410px);border:1px solid #99dfbf;border-radius:14px;padding:20px;margin:auto;font:16px/1.5 system-ui';
        const values = Object.fromEntries(skills.filter(k => Number.isFinite(xp[k])).map(k => [k,xp[k]]));
        const count = Object.values(values).filter(v => v >= target).length;
        dialog.textContent = 'Current local save · v1.2.1 — ' + count + ' of ' + skills.length +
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
      b.textContent = message || 'Level 99 · v1.2.1';
      try {
        if (!message && backupFor(read().save.userId) !== null) b.textContent = 'Get original JSON';
      } catch {}
    }
    show();
    window.addEventListener('storage', event => {
      if (event.key === key || event.key === legacyKey || event.key?.startsWith('ds-level99-original-v2:')) show();
    });
    b.onclick = () => {
      try {
        if (message) { message = ''; show(); return; }
        const {save,below} = read();
        const original = backupFor(save.userId);
        if ((original !== null) !== (b.textContent === 'Get original JSON')) {
          show();
          return;
        }
        if (original !== null) {
          if (JSON.parse(original).userId !== save.userId) throw Error('Backup belongs to a different account.');
          const link = document.createElement('a');
          link.href = URL.createObjectURL(new Blob([original],{type:'application/json'}));
          link.download = 'DragonScape-before-99.json';
          document.body.append(link);
          link.click();
          link.remove();
          setTimeout(() => URL.revokeObjectURL(link.href),30000);
          return;
        }
        if (!below.length) return alert('All skills are already at least 99.');
        if (!confirm('Close other game tabs and export your original save first. Reload to review the change to '+below.length+' skills?')) return;
        sessionStorage.setItem(request,JSON.stringify({userId:save.userId,at:Date.now()}));
        location.reload();
      } catch (e) { alert('Level 99: '+e.message); }
    };
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',mount,{once:true});
  else mount();
})();
