/* Flash cards for diatonic triads in major keys. */
(function (root) {
  'use strict';
  const $ = id => document.getElementById(id);
  const modules = root.TonaloomModules, data = root.TonaloomChordDegreeData;
  const definition = modules.get('chord-degree'), preferenceKey = definition.settingsKey;
  const historyKey = definition.dailyReviewKeys[0];
  const groupSize = 30;
  const groupAdvanceDelay = 800;
  let storage, active = false, mode = 'degree-to-chord', preferences, questions = [], revealed = [], seen = [];
  let groupAdvanceTimer = null;
  let historyWrites = Promise.resolve();

  function validObject(value) { return value && typeof value === 'object' && !Array.isArray(value); }
  function normalizePreferences(value) {
    const raw = validObject(value) ? value : {};
    const keyIds = Array.isArray(raw.keys) ? [...new Set(raw.keys.filter(id => data.keys.some(key => key.id === id)))] : [];
    return {
      degrees:data.validDegrees(raw.degrees) ? raw.degrees : [...data.degrees],
      keys:keyIds.length ? keyIds : data.keys.map(key => key.id),
      mode:raw.mode === 'chord-to-degree' ? 'chord-to-degree' : 'degree-to-chord'
    };
  }
  function readPreferences() {
    try { return normalizePreferences(JSON.parse(storage.getItem(preferenceKey) || 'null')); }
    catch { return normalizePreferences(null); }
  }
  function persistPreferences() {
    preferences = normalizePreferences(preferences);
    mode = preferences.mode;
    try { storage.setItem(preferenceKey,JSON.stringify(preferences)); $('chord-degree-settings-error').classList.add('hidden'); }
    catch { $('chord-degree-settings-error').textContent = '设置保存失败，请检查浏览器存储权限。'; $('chord-degree-settings-error').classList.remove('hidden'); }
  }
  function normalizeHistory(value) {
    let parsed = value;
    if (typeof value === 'string') {
      try { parsed = JSON.parse(value); } catch { parsed = null; }
    }
    const raw = validObject(parsed) && validObject(parsed.daily) ? parsed.daily : {};
    const daily = {};
    for (const [day,item] of Object.entries(raw)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !validObject(item)) continue;
      const answered = Number(item.answered);
      if (Number.isSafeInteger(answered) && answered > 0) daily[day] = {answered,correct:0};
    }
    return {daily,totalAnswers:Object.values(daily).reduce((total,item) => total + item.answered,0)};
  }
  function readHistory() {
    try { return normalizeHistory(JSON.parse(storage.getItem(historyKey) || 'null')); }
    catch { return normalizeHistory(null); }
  }
  function localDayKey(now) {
    const date = new Date(now);
    return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
  }
  function addDays(now,amount) {
    const date = new Date(now);
    date.setHours(12,0,0,0);
    date.setDate(date.getDate()+amount);
    return date;
  }
  function makeTrend(daily,days,now) {
    const rows = [];
    for (let offset=days-1;offset>=0;offset--) {
      const day = localDayKey(addDays(now,-offset));
      rows.push({day,...(daily[day] || {answered:0,correct:0})});
    }
    return rows;
  }
  function statistics(_period,now = Date.now()) {
    const history = readHistory(), days = Object.keys(history.daily);
    const lastSeven = makeTrend(history.daily,7,now).reduce((sum,item) => sum + item.answered,0);
    const calendarForDays = count => makeTrend(history.daily,Math.max(1,Math.min(365,Number(count)||49)),now);
    return {
      totals:{answered:history.totalAnswers,correct:0},
      recent7:{answered:lastSeven,correct:0},
      practiceDays:days.length,
      calendarForDays,last49:calendarForDays(49),
      accuracyUnavailable:true,totalLabel:'已翻闪卡',
      storageAvailable:Boolean(storage?.available)
    };
  }
  function recordPractice() {
    const today = localDayKey(Date.now());
    historyWrites = historyWrites.then(async () => {
      try {
        storage.updateItem(historyKey,previous => {
          const history = normalizeHistory(previous), entry = history.daily[today] || {answered:0,correct:0};
          entry.answered++;
          history.daily[today] = entry;
          history.totalAnswers++;
          return JSON.stringify(history);
        });
        await storage.flush();
      } catch (error) {
        root.dispatchEvent(new CustomEvent('interval-trainer-storage-error',{
          detail:storage.failureMessage || `闪卡练习记录保存失败：${error.message}`
        }));
      }
    });
  }
  function renderCard(index,card) {
    const question = questions[index], isRevealed = revealed[index];
    if (!question || !card) return;
    card.replaceChildren();
    const text = document.createElement('span');
    text.className = isRevealed ? 'chord-degree-answer' : 'chord-degree-prompt';
    text.textContent = isRevealed ? question.answer : question.prompt;
    card.appendChild(text);
    card.classList.toggle('is-revealed',isRevealed);
    card.setAttribute('aria-expanded',String(isRevealed));
    card.setAttribute('aria-label',isRevealed ? `答案：${question.answer}` : question.prompt);
  }
  function renderGroup() {
    const grid = $('chord-degree-grid');
    grid.replaceChildren();
    questions.forEach((question,index) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'chord-degree-card';
      card.dataset.index = String(index);
      card.addEventListener('click',() => flipCard(index,card));
      renderCard(index,card);
      grid.appendChild(card);
    });
  }
  function cancelGroupAdvance() {
    if (groupAdvanceTimer === null) return;
    clearTimeout(groupAdvanceTimer);
    groupAdvanceTimer = null;
  }
  function scheduleGroupAdvance() {
    if (!active || groupAdvanceTimer !== null || !revealed.length || !revealed.every(Boolean)) return;
    groupAdvanceTimer = setTimeout(() => {
      groupAdvanceTimer = null;
      if (!active || !revealed.every(Boolean)) return;
      if ($('chord-degree-settings').open || $('stats-dialog').open) return;
      startNewGroup();
    },groupAdvanceDelay);
  }
  function startNewGroup() {
    cancelGroupAdvance();
    questions = data.createGroup(mode,preferences.keys,Math.random,groupSize,preferences.degrees);
    revealed = Array(groupSize).fill(false);
    seen = Array(groupSize).fill(false);
    renderGroup();
  }
  function flipCard(index,card) {
    if (!active || !questions[index]) return;
    revealed[index] = !revealed[index];
    renderCard(index,card);
    if (!seen[index]) {
      seen[index] = true;
      recordPractice();
    }
    if (revealed.every(Boolean)) scheduleGroupAdvance();
    else cancelGroupAdvance();
  }
  function renderMode() {
    $('chord-degree-mode-forward').setAttribute('aria-pressed',String(mode === 'degree-to-chord'));
    $('chord-degree-mode-reverse').setAttribute('aria-pressed',String(mode === 'chord-to-degree'));
  }
  function setMode(nextMode) {
    if (nextMode === mode || !['degree-to-chord','chord-to-degree'].includes(nextMode)) return;
    mode = nextMode;
    preferences.mode = mode;
    persistPreferences();
    renderMode();
    if (active) startNewGroup();
  }
  function renderOptions(field,options,areaId,countId,allId,unit) {
    const area = $(areaId), selected = preferences[field];
    area.replaceChildren();
    for (const {id,label} of options) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'chord-degree-key';
      button.textContent = label + unit;
      button.dataset[field === 'keys' ? 'key' : 'degree'] = String(id);
      const checked = selected.includes(id);
      button.disabled = checked && selected.length === 1;
      button.setAttribute('aria-pressed',String(checked));
      button.addEventListener('click',() => {
        if (checked && selected.length === 1) return;
        updateRange(field,checked ? selected.filter(item => item !== id) : [...selected,id]);
      });
      area.appendChild(button);
    }
    $(countId).textContent = '已选 ' + selected.length + ' 个' + (field === 'keys' ? '调' : '级数');
    $(allId).disabled = selected.length === options.length;
    $(allId).setAttribute('aria-pressed',String($(allId).disabled));
  }
  function renderRange() {
    renderOptions('keys',data.keys,'chord-degree-key-options','chord-degree-selected-count','chord-degree-select-all','调');
    renderOptions('degrees',data.degrees.map(id => ({id,label:String(id)})),'degree-options','degree-selected-count','degree-select-all','级');
    $('degree-range').textContent = '出题范围：' + preferences.keys.length + ' 个调 × ' + preferences.degrees.length + ' 个级数';
  }
  function updateRange(field,values) {
    preferences[field] = values;
    persistPreferences();
    renderRange();
    if (active) startNewGroup();
  }
  function openSettings() {
    cancelGroupAdvance();
    renderRange();
    renderMode();
    $('chord-degree-settings-error').classList.add('hidden');
    root.TonaloomDailyTasks.open(definition.id);
    root.TonaloomMotion.open($('chord-degree-settings'));
  }
  function enter() {
    active = true;
    preferences = readPreferences(); mode = preferences.mode;
    document.body.classList.add('module-active');
    document.body.classList.add('chord-degree-active');
    document.documentElement.classList.remove('practice-scroll-locked');
    for (const id of ['home-screen','practice','sight-practice','staff-interval-practice','harmony-practice','singing-practice']) $(id).classList.add('hidden');
    $('chord-degree-practice').classList.remove('hidden');
    $('practice-navigation').classList.remove('hidden'); $('open-settings').classList.remove('hidden');
    $('open-settings').setAttribute('aria-controls','chord-degree-settings');
    $('practice-mode-title').textContent = definition.name;
    renderMode();
    startNewGroup(); root.scrollTo(0,0);
  }
  function leave() {
    if (!active) return;
    active = false;
    cancelGroupAdvance();
    document.body.classList.remove('chord-degree-active');
    if ($('chord-degree-settings').open) root.TonaloomMotion.close($('chord-degree-settings'));
    $('chord-degree-practice').classList.add('hidden');
    $('open-settings').setAttribute('aria-controls','settings-dialog');
  }
  function backup() { return {settings:readPreferences(),history:readHistory()}; }
  function backupEntries(backup) {
    const value = backup.chordDegree;
    if (value === undefined) return [];
    if (!validObject(value) || !validObject(value.settings) || !Array.isArray(value.settings.keys) ||
      value.settings.keys.length === 0 || value.settings.keys.some(id => !data.keys.some(key => key.id === id)) ||
      (value.settings.degrees !== undefined && !data.validDegrees(value.settings.degrees)) ||
      new Set(value.settings.keys).size !== value.settings.keys.length ||
      !['degree-to-chord','chord-to-degree'].includes(value.settings.mode) || !validObject(value.history)) {
      throw Error('调内和弦的闪卡设置或练习记录不正确');
    }
    return [
      [preferenceKey,JSON.stringify(normalizePreferences(value.settings))],
      [historyKey,JSON.stringify(normalizeHistory(value.history))]
    ];
  }
  function init() {
    storage = root.IntervalPwaStorageAdapter;
    preferences = readPreferences(); mode = preferences.mode;
    $('chord-degree-settings').addEventListener('close',scheduleGroupAdvance);
    $('stats-dialog').addEventListener('close',scheduleGroupAdvance);
    $('chord-degree-mode-forward').addEventListener('click',() => setMode('degree-to-chord'));
    $('chord-degree-mode-reverse').addEventListener('click',() => setMode('chord-to-degree'));
    $('chord-degree-select-all').addEventListener('click',() => updateRange('keys',data.keys.map(key => key.id)));
    $('degree-select-all').addEventListener('click',() => updateRange('degrees',[...data.degrees]));
    $('chord-degree-settings-done').addEventListener('click',() => root.TonaloomMotion.close($('chord-degree-settings')));
    $('chord-degree-settings').addEventListener('click',event => { if (event.target === $('chord-degree-settings')) root.TonaloomMotion.close($('chord-degree-settings')); });
    $('chord-degree-open-stats').addEventListener('click',() => {
      root.TonaloomMotion.close($('chord-degree-settings'));
      modules.showStatistics(definition.id);
    });
    modules.register(definition.id,{
      enter,leave,isActive:() => active,
      openSettings,statistics,
      clearHistory:() => storage.removeItem(historyKey),
      backup,
      backupEntries
    });
  }
  if (root.IntervalAppReady) init(); else root.addEventListener('interval-trainer-ready',init,{once:true});
})(window);
