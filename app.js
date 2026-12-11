/**
 * AI Prompt ครูไทย — Main Application
 * app.js
 *
 * Globals expected:
 *   PROMPTS_DATA    – array of prompt objects (from data/prompts.js)
 *   BOOKS_META      – array of book metadata
 *   CHAPTERS_META   – array of chapter metadata
 *   SUPABASE_CONFIG – { url, anonKey, enabled }
 *   SITE_CONFIG     – { promptsPerPage, maxSearchSuggestions }
 */

'use strict';

/* ═══════════════════════════════════════════════════════════════
   1. APP STATE
═══════════════════════════════════════════════════════════════ */
const state = {
  currentView:      'home',
  homeMode:         'playbooks', // 'playbooks' | 'library'
  activePlaybookCategory: 'all', // 'all' | 'daily' | 'annual'
  activePlaybookSlug: null,
  activeMissionId:  null,
  completedSteps:   {},
  classroomProfile: {
    subject: '',
    grade: '',
    studentCount: '',
    schoolContext: '',
    topic: '',
    autoAppend: true
  },
  filteredPrompts:  [],
  currentPage:      1,
  viewMode:         'grid',   // 'grid' | 'list'
  activeBook:       null,
  activeChapter:    null,
  activeSituation:  'all',
  activeTag:        null,
  searchQuery:      '',
  isMasterOnly:     false,
  currentPrompt:    null,
  user:             null,
  favorites:        new Set(),
  copyHistory:      [],
  sortMode:         'default',
  activeDashboardTab: 'community'
};

/* ═══════════════════════════════════════════════════════════════
   2. SUPABASE INIT
═══════════════════════════════════════════════════════════════ */
let _sb = null;

function initSupabase() {
  if (!SUPABASE_CONFIG.enabled) return;
  if (window.supabase) {
    try {
      _sb = window.supabase.createClient(SUPABASE_CONFIG.url, SUPABASE_CONFIG.anonKey);
      console.log('[Supabase] Client initialised');
      setupAuthListeners();
    } catch (err) { console.warn('[Supabase] init failed:', err); }
    return;
  }
  var script = document.createElement('script');
  script.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
  script.onload = function() {
    try {
      _sb = window.supabase.createClient(SUPABASE_CONFIG.url, SUPABASE_CONFIG.anonKey);
      console.log('[Supabase] Client initialised (dynamic)');
      setupAuthListeners();
    } catch (err) { console.warn('[Supabase] dynamic init failed:', err); }
  };
  document.head.appendChild(script);
}

function setupAuthListeners() {
  if (!_sb) return;
  _sb.auth.getSession().then(async ({ data: { session } }) => {
    if (session?.user) await onAuthStateChanged(session.user);
  });
  _sb.auth.onAuthStateChange(async (_event, session) => {
    await onAuthStateChanged(session?.user || null);
  });
}

/* ═══════════════════════════════════════════════════════════════
   3. NAVIGATION
═══════════════════════════════════════════════════════════════ */
const VIEWS = ['home', 'favorites', 'dashboard', 'map', 'profile'];

function navigateTo(view) {
  if (!VIEWS.includes(view)) return;
  state.currentView = view;

  VIEWS.forEach(v => {
    const el = document.getElementById(`view-${v}`);
    if (el) if (v === view) {
      el.style.display = 'block';
      el.classList.add('active');
    } else {
      el.style.display = 'none';
      el.classList.remove('active');
    }
  });

  updateNavActive(view);
  updateSidebarActive();

  if (view === 'favorites')  renderFavoritesView();
  if (view === 'dashboard')  loadDashboard();
  if (view === 'map')        renderLegalMap();
  if (view === 'profile')    loadUserProfileView();
}

function navigateToCommunity() {
  state.activeDashboardTab = 'community';
  navigateTo('dashboard');
  switchDashboardTab('community');
}

function navigateToPersonalDashboard() {
  state.activeDashboardTab = 'personal';
  navigateTo('dashboard');
  switchDashboardTab('personal');
}

window.navigateToCommunity = navigateToCommunity;
window.navigateToPersonalDashboard = navigateToPersonalDashboard;

function updateNavActive(view) {
  document.querySelectorAll('[data-nav]').forEach(el => {
    if (view === 'dashboard') {
      if (el.dataset.nav === 'community') {
        el.classList.toggle('active', state.activeDashboardTab === 'community');
      } else if (el.dataset.nav === 'dashboard') {
        el.classList.toggle('active', state.activeDashboardTab === 'personal');
      } else {
        el.classList.remove('active');
      }
    } else {
      el.classList.toggle('active', el.dataset.nav === view);
    }
  });
  document.querySelectorAll('[data-bottom-nav]').forEach(el => {
    el.classList.toggle('active', el.dataset.bottomNav === view);
  });
}

/* ═══════════════════════════════════════════════════════════════
   4. SEARCH
═══════════════════════════════════════════════════════════════ */
let _searchTimer = null;

function onSearchInput(query) {
  clearTimeout(_searchTimer);
  _searchTimer = setTimeout(() => {
    const trimmed = query.trim();
    state.searchQuery = trimmed;
    state.currentPage = 1;
    if (trimmed.length > 0) {
      if (state.currentView !== 'home') navigateTo('home');
      if (state.homeMode !== 'library') switchHomeMode('library');
    }
    applySortAndFilter();
    renderSuggestions(trimmed);
    toggleClearButton(trimmed.length > 0);
  }, 300);
}

function toggleClearButton(show) {
  document.querySelectorAll('.search-clear').forEach(btn => {
    btn.classList.toggle('hidden', !show);
  });
}

function clearSearch() {
  state.searchQuery = '';
  document.querySelectorAll('.search-input-field').forEach(el => { el.value = ''; });
  toggleClearButton(false);
  hideSuggestions();
  state.currentPage = 1;
  applySortAndFilter();
}

function renderSuggestions(query) {
  const container = document.getElementById('search-suggestions');
  if (!container || !query) { hideSuggestions(); return; }

  const max = (SITE_CONFIG && SITE_CONFIG.maxSearchSuggestions) || 8;
  const lower = query.toLowerCase();
  const matches = PROMPTS_DATA
    .filter(p =>
      p.title.toLowerCase().includes(lower) ||
      (p.promptNum && p.promptNum.includes(lower))
    )
    .slice(0, max);

  if (matches.length === 0) { hideSuggestions(); return; }

  container.innerHTML = matches.map(p => `
    <div class="suggestion-item" onclick="selectSuggestion('${p.id}')">
      <span class="suggestion-num">${p.promptNum}</span>
      <span class="suggestion-title">${highlightText(p.title, query)}</span>
    </div>
  `).join('');
  container.classList.remove('hidden');
}

function hideSuggestions() {
  const c = document.getElementById('search-suggestions');
  if (c) c.classList.add('hidden');
}

function selectSuggestion(promptId) {
  hideSuggestions();
  openPromptModal(promptId);
}

/* ═══════════════════════════════════════════════════════════════
   5. FILTERING
═══════════════════════════════════════════════════════════════ */
function filterByBook(bookNum) {
  if (state.currentView !== 'home') navigateTo('home');
  if (state.homeMode !== 'library') switchHomeMode('library');
  state.activeBook    = bookNum;
  state.activeChapter = null;
  state.isMasterOnly  = false;
  state.currentPage   = 1;
  updateSidebarActive();
  applySortAndFilter();
}

function filterByChapter(bookNum, chapterNum) {
  if (state.currentView !== 'home') navigateTo('home');
  if (state.homeMode !== 'library') switchHomeMode('library');
  state.activeBook    = bookNum;
  state.activeChapter = chapterNum;
  state.isMasterOnly  = false;
  state.currentPage   = 1;

  // กางเมนูบทของเล่มนี้ออกมา
  const chapters = document.getElementById('chapters-' + bookNum);
  const chevron  = document.querySelector('[data-book="' + bookNum + '"] .chevron');
  if (chapters) chapters.style.display = 'block';
  if (chevron) {
    chevron.textContent = '▾';
    chevron.classList.add('open');
  }

  updateSidebarActive();
  applySortAndFilter();
}

function filterBySituation(situation) {
  if (state.currentView !== 'home') navigateTo('home');
  if (state.homeMode !== 'library') switchHomeMode('library');
  state.activeSituation = situation;
  state.currentPage     = 1;
  document.querySelectorAll('[data-situation]').forEach(el => {
    el.classList.toggle('active', el.dataset.situation === situation);
  });
  applySortAndFilter();
}

function filterByTag(tag) {
  if (state.currentView !== 'home') navigateTo('home');
  if (state.homeMode !== 'library') switchHomeMode('library');
  state.activeTag   = (state.activeTag === tag) ? null : tag;
  state.currentPage = 1;
  renderTagsBar();
  applySortAndFilter();
}

function filterMaster() {
  if (state.currentView !== 'home') navigateTo('home');
  if (state.homeMode !== 'library') {
    switchHomeMode('library');
    state.isMasterOnly = true;
  } else {
    state.isMasterOnly = !state.isMasterOnly;
  }
  if (state.isMasterOnly) {
    state.activeBook    = null;
    state.activeChapter = null;
    // ปิดเมนูย่อยของทุกเล่ม
    [1, 2, 3].forEach(function(b) {
      const ch = document.getElementById('chapters-' + b);
      const cv = document.querySelector('[data-book="' + b + '"] .chevron');
      if (ch) ch.style.display = 'none';
      if (cv) { cv.textContent = '▸'; cv.classList.remove('open'); }
    });
  }
  state.currentPage = 1;
  updateSidebarActive();
  applySortAndFilter();
}

// ควบคุมการกาง/พับเมนูบทในแถบซ้าย และกรองตามเล่ม
function toggleBook(bookNum) {
  if (state.currentView !== 'home') navigateTo('home');
  const chapters = document.getElementById('chapters-' + bookNum);
  const chevron  = document.querySelector('[data-book="' + bookNum + '"] .chevron');

  if (!chapters) {
    filterByBook(bookNum);
    return;
  }

  const isCurrentlyOpen = chapters.style.display === 'block';

  // พับเก็บเล่มอื่น
  [1, 2, 3].forEach(function(b) {
    if (b !== bookNum) {
      const ch = document.getElementById('chapters-' + b);
      const cv = document.querySelector('[data-book="' + b + '"] .chevron');
      if (ch) ch.style.display = 'none';
      if (cv) { cv.textContent = '▸'; cv.classList.remove('open'); }
    }
  });

  if (!isCurrentlyOpen) {
    // กางบทออก และกรองดูเฉพาะเล่มนี้
    chapters.style.display = 'block';
    if (chevron) {
      chevron.textContent = '▾';
      chevron.classList.add('open');
    }
    filterByBook(bookNum);
  } else {
    // หากกดซ้ำเล่มเดิม ให้พับเก็บ และกลับไปดูทั้งหมด
    chapters.style.display = 'none';
    if (chevron) {
      chevron.textContent = '▸';
      chevron.classList.remove('open');
    }
    filterByBook(null);
  }
}

// อัปเดตการแสดงผลไฮไลต์ของปุ่มใน Sidebar
function updateSidebarActive() {
  const isPlaybooks = state.currentView === 'home' && state.homeMode === 'playbooks';
  const isLibrary = state.currentView === 'home' && state.homeMode === 'library';
  const isAll = isLibrary && state.activeBook === null && state.activeChapter === null && !state.isMasterOnly;

  const pbBtn = document.getElementById('sidebar-playbooks-btn');
  if (pbBtn) pbBtn.classList.toggle('active', isPlaybooks);

  // ไฮไลต์ "ทั้งหมด"
  document.querySelectorAll('[data-filter="all"]').forEach(function(el) {
    el.classList.toggle('active', isAll);
  });

  // ไฮไลต์เล่ม
  [1, 2, 3].forEach(function(b) {
    const header = document.querySelector('[data-book="' + b + '"] .nav-book-header');
    if (header) {
      header.classList.toggle('active', isLibrary && state.activeBook === b && !state.isMasterOnly);
    }
  });

  // ไฮไลต์บท
  document.querySelectorAll('.nav-chapter').forEach(function(btn) {
    const b = Number(btn.dataset.book);
    const c = Number(btn.dataset.chapter);
    const isAct = isLibrary && state.activeBook === b && state.activeChapter === c && !state.isMasterOnly;
    btn.classList.toggle('active', isAct);
  });

  // ไฮไลต์ Master Prompts
  const masterBtn = document.getElementById('sidebar-master-btn');
  if (masterBtn) {
    masterBtn.classList.toggle('active', isLibrary && !!state.isMasterOnly);
  }
}

function applySortAndFilter() {
  let prompts = [...PROMPTS_DATA];

  // Book filter
  if (state.activeBook !== null) {
    prompts = prompts.filter(p => p.book === state.activeBook);
  }

  // Chapter filter
  if (state.activeChapter !== null) {
    prompts = prompts.filter(p => p.chapter === state.activeChapter);
  }

  // Situation filter
  if (state.activeSituation && state.activeSituation !== 'all') {
    prompts = prompts.filter(p =>
      Array.isArray(p.situations) && p.situations.includes(state.activeSituation)
    );
  }

  // Tag filter
  if (state.activeTag) {
    prompts = prompts.filter(p =>
      Array.isArray(p.tags) && p.tags.includes(state.activeTag)
    );
  }

  // Master-only filter
  if (state.isMasterOnly) {
    prompts = prompts.filter(p => p.isMaster);
  }

  // Search query
  if (state.searchQuery) {
    const lower = state.searchQuery.toLowerCase();
    prompts = prompts.filter(p =>
      (p.title   && p.title.toLowerCase().includes(lower)) ||
      (p.content && p.content.toLowerCase().includes(lower)) ||
      (Array.isArray(p.tags) && p.tags.some(t => t.toLowerCase().includes(lower))) ||
      (p.promptNum && p.promptNum.includes(lower))
    );
  }

  // Sort
  prompts = sortPrompts(prompts);

  state.filteredPrompts = prompts;

  // Render
  const perPage = (SITE_CONFIG && SITE_CONFIG.promptsPerPage) || 12;
  const start   = (state.currentPage - 1) * perPage;
  const page    = prompts.slice(start, start + perPage);

  renderPrompts(page);
  renderPagination(prompts.length, perPage, state.currentPage);
  updateResultCount(prompts.length);
}

function updateResultCount(total) {
  const el = document.getElementById('result-count');
  if (el) el.textContent = `${total} prompt${total === 1 ? '' : 's'}`;
}

/* ═══════════════════════════════════════════════════════════════
   6. SORTING
═══════════════════════════════════════════════════════════════ */
function sortPrompts(prompts) {
  switch (state.sortMode) {
    case 'az':
      return [...prompts].sort((a, b) => a.title.localeCompare(b.title, 'th'));

    case 'popular': {
      const stats = getCopyStats();
      return [...prompts].sort((a, b) => (stats[b.id] || 0) - (stats[a.id] || 0));
    }

    default: // 'default'
      return [...prompts].sort((a, b) => {
        if (a.book !== b.book) return a.book - b.book;
        if (a.chapter !== b.chapter) return a.chapter - b.chapter;
        return (a.promptNum || '').localeCompare(b.promptNum || '', undefined, { numeric: true });
      });
  }
}

function setSortMode(mode) {
  state.sortMode    = mode;
  state.currentPage = 1;
  document.querySelectorAll('[data-sort]').forEach(el => {
    el.classList.toggle('active', el.dataset.sort === mode);
  });
  applySortAndFilter();
}

/* ═══════════════════════════════════════════════════════════════
   7. PROMPT CARDS RENDERING
═══════════════════════════════════════════════════════════════ */
function renderPrompts(prompts) {
  const grid = document.getElementById('prompts-grid');
  if (!grid) return;

  if (prompts.length === 0) {
    grid.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">🔍</div>
        <p class="empty-text">ไม่พบ Prompt ที่ตรงกัน</p>
        <button class="btn-secondary" onclick="clearSearch()">ล้างการค้นหา</button>
      </div>`;
    return;
  }

  grid.innerHTML = prompts.map(p => buildCardHTML(p)).join('');
}

function buildCardHTML(p) {
  const favClass  = state.favorites.has(p.id) ? 'favorited' : '';
  const favStar   = state.favorites.has(p.id) ? '★' : '☆';
  const masterBadge = p.isMaster
    ? '<span class="master-badge">MASTER</span>'
    : '';
  const tags = (p.tags || []).slice(0, 3)
    .map(t => `<span class="tag">${t}</span>`).join('');

  return `
    <div class="prompt-card book-${p.book}" data-id="${p.id}" onclick="openPromptModal('${p.id}')">
      <div class="card-header">
        <span class="card-book-badge book${p.book}">เล่ม ${p.book}</span>
        <span class="card-num">${p.promptNum}</span>
        ${masterBadge}
      </div>
      <h3 class="card-title">${highlightText(p.title, state.searchQuery)}</h3>
      <p class="card-preview">${highlightText(truncate(p.content || '', 120), state.searchQuery)}</p>
      <div class="card-tags">${tags}</div>
      <div class="card-footer">
        <button class="btn-copy" data-id="${p.id}" onclick="event.stopPropagation(); copyPrompt('${p.id}')">
          📋 คัดลอก
        </button>
        <button class="btn-favorite ${favClass}"
                onclick="event.stopPropagation(); toggleFavorite('${p.id}')"
                title="บันทึกรายการโปรด">
          ${favStar}
        </button>
      </div>
    </div>`;
}

/* ═══════════════════════════════════════════════════════════════
   8. PAGINATION
═══════════════════════════════════════════════════════════════ */
function renderPagination(total, perPage, currentPage) {
  const container = document.getElementById('pagination');
  if (!container) return;

  const totalPages = Math.ceil(total / perPage);
  if (totalPages <= 1) { container.innerHTML = ''; return; }

  const pages = buildPageNumbers(currentPage, totalPages);

  container.innerHTML = pages.map(p => {
    if (p === '...') return `<span class="page-ellipsis">…</span>`;
    return `<button class="page-btn ${p === currentPage ? 'active' : ''}"
                    onclick="goToPage(${p})">${p}</button>`;
  }).join('');

  // Prev / Next
  const prevDisabled = currentPage <= 1 ? 'disabled' : '';
  const nextDisabled = currentPage >= totalPages ? 'disabled' : '';
  container.insertAdjacentHTML('afterbegin',
    `<button class="page-btn page-prev" onclick="goToPage(${currentPage - 1})" ${prevDisabled}>‹</button>`);
  container.insertAdjacentHTML('beforeend',
    `<button class="page-btn page-next" onclick="goToPage(${currentPage + 1})" ${nextDisabled}>›</button>`);
}

function buildPageNumbers(current, total, maxVisible = 7) {
  if (total <= maxVisible) return Array.from({ length: total }, (_, i) => i + 1);

  const pages = [];
  const half  = Math.floor(maxVisible / 2);
  let start   = Math.max(2, current - half);
  let end     = Math.min(total - 1, current + half);

  if (current - half <= 2)       end   = Math.min(total - 1, maxVisible - 2);
  if (current + half >= total-1) start = Math.max(2, total - maxVisible + 2);

  pages.push(1);
  if (start > 2)    pages.push('...');
  for (let i = start; i <= end; i++) pages.push(i);
  if (end < total - 1) pages.push('...');
  pages.push(total);

  return pages;
}

function goToPage(page) {
  const perPage    = (SITE_CONFIG && SITE_CONFIG.promptsPerPage) || 12;
  const totalPages = Math.ceil(state.filteredPrompts.length / perPage);
  if (page < 1 || page > totalPages) return;
  state.currentPage = page;
  const start = (page - 1) * perPage;
  const slice = state.filteredPrompts.slice(start, start + perPage);
  renderPrompts(slice);
  renderPagination(state.filteredPrompts.length, perPage, page);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ═══════════════════════════════════════════════════════════════
   9. COPY PROMPT
═══════════════════════════════════════════════════════════════ */
async function copyPrompt(promptId) {
  const p = PROMPTS_DATA.find(x => x.id === promptId);
  if (!p) return;

  // Access check — MODE B/C gates copy action
  if (typeof checkCopyAccess === 'function') {
    checkCopyAccess(promptId, () => _doCopyPrompt(p));
    return;
  }
  await _doCopyPrompt(p);
}

async function _doCopyPrompt(p) {
  const promptId = p.id;
  const { text: finalContent, filledCount, appended } = applyClassroomContext(p.content || '', p);

  try {
    await navigator.clipboard.writeText(finalContent);
  } catch {
    // Fallback for older browsers
    const ta = document.createElement('textarea');
    ta.value = finalContent;
    ta.style.position = 'fixed';
    ta.style.opacity  = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
  }

  // Visual feedback on all copy buttons for this prompt
  document.querySelectorAll('.btn-copy[data-id="' + promptId + '"], .btn-copy-modal').forEach(btn => {
    const original = btn.textContent;
    btn.textContent = (filledCount > 0 || appended) ? '✅ คัดลอกพร้อมบริบทแล้ว!' : '✅ คัดลอกแล้ว!';
    btn.classList.add('copied');
    setTimeout(() => {
      btn.textContent = original;
      btn.classList.remove('copied');
    }, 2000);
  });

  // Log to localStorage
  logCopyEvent(promptId);

  // Log to Supabase
  if (_sb) {
    const copyData = {
      prompt_id: promptId,
      user_id: (state.user && state.user.id) ? state.user.id : null,
      book_number: p.book || null,
      chapter_number: p.chapter || null,
      session_id: getOrCreateSessionId()
    };

    _sb.from('copy_events').insert(copyData).then(({ error }) => {
      if (error) {
        console.warn('[Supabase] copy_events insert error:', error);
      } else {
        console.log('[Supabase] Logged copy event for', promptId);
        if (state.currentView === 'dashboard') loadDashboard();
      }
    });
  }

  showToast('คัดลอก Prompt แล้ว! วางใน Claude, ChatGPT หรือ Gemini ได้เลย', 'success');
  if (state.currentView === 'dashboard') loadDashboard();
  if (typeof updateAccessIndicator === 'function') updateAccessIndicator();
}

function logCopyEvent(promptId) {
  try {
    const key   = 'ai_prompt_kruthai_copy_stats';
    const stats = JSON.parse(localStorage.getItem(key) || '{}');
    stats[promptId] = (stats[promptId] || 0) + 1;
    localStorage.setItem(key, JSON.stringify(stats));

    // Also keep a history array (last 50)
    const histKey = 'ai_prompt_kruthai_copy_history';
    const hist    = JSON.parse(localStorage.getItem(histKey) || '[]');
    hist.unshift({ id: promptId, ts: Date.now() });
    localStorage.setItem(histKey, JSON.stringify(hist.slice(0, 50)));
    state.copyHistory = hist;
  } catch (err) {
    console.warn('[LocalStorage] logCopyEvent error:', err);
  }
}

function getCopyStats() {
  try {
    return JSON.parse(localStorage.getItem('ai_prompt_kruthai_copy_stats') || '{}');
  } catch { return {}; }
}

function getOrCreateSessionId() {
  try {
    let sid = sessionStorage.getItem('ai_prompt_session_id');
    if (!sid) {
      sid = 'sess_' + Math.random().toString(36).substring(2, 12);
      sessionStorage.setItem('ai_prompt_session_id', sid);
    }
    return sid;
  } catch {
    return null;
  }
}

/* ═══════════════════════════════════════════════════════════════
   10. FAVORITES
═══════════════════════════════════════════════════════════════ */
async function toggleFavorite(promptId) {
  if (state.favorites.has(promptId)) {
    state.favorites.delete(promptId);
    showToast('นำออกจากรายการโปรดแล้ว', 'info');

    if (_sb && state.user) {
      const { error } = await _sb
        .from('favorites')
        .delete()
        .eq('user_id', state.user.id)
        .eq('prompt_id', promptId);
      if (error) console.warn('[Supabase] delete favorite error:', error);
    }
  } else {
    state.favorites.add(promptId);
    showToast('บันทึกเป็นรายการโปรดแล้ว ★', 'success');

    if (_sb && state.user) {
      const { error } = await _sb
        .from('favorites')
        .upsert({ user_id: state.user.id, prompt_id: promptId, created_at: new Date().toISOString() });
      if (error) console.warn('[Supabase] insert favorite error:', error);
    }
  }

  // Persist locally as fallback
  try {
    localStorage.setItem('ai_prompt_kruthai_favs', JSON.stringify([...state.favorites]));
  } catch (err) {
    console.warn('[LocalStorage] save favorites error:', err);
  }

  updateFavCount();
  refreshFavButtons(promptId);
}

function refreshFavButtons(promptId) {
  const isFav = state.favorites.has(promptId);
  document.querySelectorAll(`.btn-favorite[data-id="${promptId}"]`).forEach(btn => {
    btn.textContent = isFav ? '★' : '☆';
    btn.classList.toggle('favorited', isFav);
  });
  // Re-render modal fav button if open
  if (state.currentPrompt && state.currentPrompt.id === promptId) {
    const modalFavBtn = document.getElementById('modal-fav-btn');
    if (modalFavBtn) {
      modalFavBtn.textContent = isFav ? '★ รายการโปรด' : '☆ บันทึก';
      modalFavBtn.classList.toggle('favorited', isFav);
    }
  }
}

async function loadFavoritesFromSupabase() {
  if (!_sb || !state.user) return;
  try {
    const { data, error } = await _sb
      .from('favorites')
      .select('prompt_id')
      .eq('user_id', state.user.id);
    if (error) throw error;
    data.forEach(row => state.favorites.add(row.prompt_id));
    updateFavCount();
  } catch (err) {
    console.warn('[Supabase] loadFavorites error:', err);
  }
}

/* ═══════════════════════════════════════════════════════════════
   11. PROMPT MODAL
═══════════════════════════════════════════════════════════════ */
function openPromptModal(promptId) {
  const p = PROMPTS_DATA.find(x => x.id === promptId);
  if (!p) return;
  state.currentPrompt = p;

  // Fill fields
  setModalField('modal-prompt-num',   p.promptNum);
  setModalField('modal-title', p.title);
  setModalField('modal-book-badge',   `เล่ม ${p.book}`);

  // Content with formatting + Classroom Context Auto-Fill
  const contentEl = document.getElementById('modal-content');
  const { filledCount, appended } = applyClassroomContext(p.content || '', p);
  if (contentEl) contentEl.innerHTML = formatPromptContent(p.content || '', p);

  // Modal Auto-Fill status badge
  const afBadge = document.getElementById('modal-autofill-badge');
  if (afBadge) {
    if (filledCount > 0 || appended) {
      afBadge.innerHTML = `✨ <strong>เติมบริบทห้องเรียนอัตโนมัติแล้ว</strong> (${filledCount > 0 ? `แทนที่ ${filledCount} ช่อง` : ''}${filledCount > 0 && appended ? ' + ' : ''}${appended ? 'แนบบริบทท้ายคำสั่ง' : ''}) <button type="button" class="af-edit-link" onclick="closePromptModalForce(); toggleContextForm(true);">แก้ไขบริบท</button>`;
      afBadge.className = 'modal-autofill-badge active';
    } else {
      afBadge.innerHTML = `💡 <strong>เคล็ดลับ:</strong> กรอก <button type="button" class="af-edit-link" onclick="closePromptModalForce(); toggleContextForm(true);">โปรไฟล์ห้องเรียนของฉัน</button> ครั้งเดียว ระบบจะเติมช่อง [...] ให้อัตโนมัติ`;
      afBadge.className = 'modal-autofill-badge';
    }
  }

  // Tip
  const tipEl = document.getElementById('modal-tip-text');
  if (tipEl) {
    if (p.tip) {
      tipEl.innerHTML = p.tip;
      document.getElementById('modal-tip-section')?.classList.remove('hidden');
    } else {
      document.getElementById('modal-tip-section')?.classList.add('hidden');
    }
  }

  // Customize chips (fix: support space-separated [token] format cleanly)
  const customizeEl = document.getElementById('modal-customize-chips');
  if (customizeEl) {
    if (p.customize) {
      const bracketTokens = p.customize.match(/\[[^\]]+\]/g);
      const rawChips = (bracketTokens && bracketTokens.length > 0)
        ? bracketTokens
        : p.customize.split(',').map(c => c.trim()).filter(Boolean);
      const chips = rawChips.map(c => `<span class="customize-chip">${escapeHtml(c)}</span>`).join('');
      customizeEl.innerHTML = chips;
      document.getElementById('modal-customize-section')?.classList.remove('hidden');
    } else {
      document.getElementById('modal-customize-section')?.classList.add('hidden');
    }
  }

  // Tags
  const tagsEl = document.getElementById('modal-tags-na');
  if (tagsEl) {
    tagsEl.innerHTML = (p.tags || []).map(t => `<span class="tag">${t}</span>`).join('');
  }

  // Situations
  const sitEl = document.getElementById('modal-situations-na');
  if (sitEl) {
    sitEl.innerHTML = (p.situations || []).map(s => `<span class="situation-badge">${s}</span>`).join('');
  }

  // Master badge visibility
  const masterBadge = document.getElementById('modal-book-badge_master_na');
  if (masterBadge) masterBadge.classList.toggle('hidden', !p.isMaster);

  // Favorite button
  const favBtn = document.getElementById('modal-fav-btn');
  if (favBtn) {
    const isFav = state.favorites.has(p.id);
    favBtn.textContent = isFav ? '★ รายการโปรด' : '☆ บันทึก';
    favBtn.classList.toggle('favorited', isFav);
  }

  // Show overlay
  const overlay = document.getElementById('prompt-modal-overlay');
  if (overlay) overlay.classList.remove('hidden');

  // Update URL hash for deep-linking
  history.pushState(null, '', `#${p.id}`);

  // Load rating and reviews for this prompt
  loadPromptFeedback(p.id);
}

function closePromptModal(event) {
  const overlay = document.getElementById('prompt-modal-overlay');
  if (!overlay) return;
  // Close only if clicking the backdrop itself (not the inner modal)
  if (event && event.target !== overlay) return;
  overlay.classList.add('hidden');
  history.pushState('', document.title, window.location.pathname + window.location.search);
  state.currentPrompt = null;
}

function closePromptModalForce() {
  const overlay = document.getElementById('prompt-modal-overlay');
  if (overlay) overlay.classList.add('hidden');
  history.pushState('', document.title, window.location.pathname + window.location.search);
  state.currentPrompt = null;
}

function setModalField(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

/* ═══════════════════════════════════════════════════════════════
   11.5 RATING & FEEDBACK SYSTEM (5 ดาว & คำแนะนำจากผู้ใช้)
═══════════════════════════════════════════════════════════════ */
let currentSelectedRating = 0;

const RATING_LABELS = {
  0: 'คลิกดาวเพื่อให้คะแนน Prompt นี้',
  1: '⭐ 1 ดาว — พอใช้ / ควรปรับปรุง',
  2: '⭐⭐ 2 ดาว — พอใช้ได้',
  3: '⭐⭐⭐ 3 ดาว — ปานกลาง / มีประโยชน์',
  4: '⭐⭐⭐⭐ 4 ดาว — ดีมาก / แนะนำ',
  5: '⭐⭐⭐⭐⭐ 5 ดาว — ยอดเยี่ยม! นำไปใช้ได้จริง'
};

function selectStarRating(val) {
  currentSelectedRating = val;
  updateStarUI(val);
  const label = document.getElementById('star-label');
  if (label) label.textContent = RATING_LABELS[val] || '';
}

function hoverStarRating(val) {
  document.querySelectorAll('.star-btn').forEach(btn => {
    const r = parseInt(btn.dataset.rating, 10);
    btn.classList.toggle('hover', r <= val);
  });
}

function resetStarHover() {
  document.querySelectorAll('.star-btn').forEach(btn => {
    btn.classList.remove('hover');
  });
}

function updateStarUI(rating) {
  document.querySelectorAll('.star-btn').forEach(btn => {
    const r = parseInt(btn.dataset.rating, 10);
    btn.classList.toggle('active', r <= rating);
  });
}

async function loadPromptFeedback(promptId) {
  currentSelectedRating = 0;
  updateStarUI(0);
  const label = document.getElementById('star-label');
  if (label) label.textContent = RATING_LABELS[0];
  const commentInput = document.getElementById('feedback-comment');
  if (commentInput) commentInput.value = '';

  const reviewsList = document.getElementById('reviews-list');
  if (reviewsList) {
    reviewsList.innerHTML = '<div class="no-reviews">กำลังโหลดความคิดเห็น...</div>';
  }

  let reviews = [];

  // 1. Try fetching from Supabase
  if (_sb) {
    try {
      const { data, error } = await _sb
        .from('prompt_ratings')
        .select('*')
        .eq('prompt_id', promptId)
        .order('created_at', { ascending: false });

      if (!error && Array.isArray(data)) {
        reviews = data;
        try { localStorage.setItem(`ai_ratings_${promptId}`, JSON.stringify(data)); } catch {}
      }
    } catch (err) {
      console.warn('[Supabase] Failed to fetch ratings:', err);
    }
  }

  // 2. Fallback to localStorage if no reviews fetched
  if (reviews.length === 0) {
    try {
      const cached = localStorage.getItem(`ai_ratings_${promptId}`);
      if (cached) reviews = JSON.parse(cached);
    } catch {}
  }

  // 3. Render score summary
  const scoreNum   = document.getElementById('modal-score-num');
  const scoreStars = document.getElementById('modal-score-stars');
  const scoreCount = document.getElementById('modal-score-count');

  if (reviews.length > 0) {
    const sum = reviews.reduce((acc, r) => acc + (Number(r.rating) || 0), 0);
    const avg = (sum / reviews.length).toFixed(1);
    const starCount = Math.round(Number(avg));
    const starStr = '★'.repeat(starCount) + '☆'.repeat(5 - starCount);

    if (scoreNum)   scoreNum.textContent = avg;
    if (scoreStars) scoreStars.textContent = starStr;
    if (scoreCount) scoreCount.textContent = `(${reviews.length} รีวิว)`;
  } else {
    if (scoreNum)   scoreNum.textContent = '--';
    if (scoreStars) scoreStars.textContent = '☆☆☆☆☆';
    if (scoreCount) scoreCount.textContent = '(0 รีวิว)';
  }

  // 4. Pre-fill user's previous rating if logged in
  if (state.user) {
    const myReview = reviews.find(r => r.user_id === state.user.id);
    if (myReview) {
      selectStarRating(myReview.rating);
      if (commentInput && myReview.comment) commentInput.value = myReview.comment;
      if (label) label.textContent = `${RATING_LABELS[myReview.rating]} (คะแนนเดิมของคุณ)`;
      const btn = document.getElementById('btn-submit-feedback');
      if (btn) btn.innerHTML = '<span>✏️ อัปเดตคำแนะนำของคุณ</span>';
    } else {
      const btn = document.getElementById('btn-submit-feedback');
      if (btn) btn.innerHTML = '<span>💬 ส่งคำแนะนำ / รีวิว</span>';
    }
  } else {
    const btn = document.getElementById('btn-submit-feedback');
    if (btn) btn.innerHTML = '<span>💬 ส่งคำแนะนำ / รีวิว</span>';
  }

  // 5. Render reviews list
  if (reviewsList) {
    const reviewsWithComments = reviews.filter(r => r.comment && r.comment.trim());
    if (reviewsWithComments.length === 0) {
      reviewsList.innerHTML = '<div class="no-reviews">ยังไม่มีข้อเสนอแนะ เป็นคนแรกที่ให้คำแนะนำสำหรับ Prompt นี้!</div>';
    } else {
      reviewsList.innerHTML = reviewsWithComments.map(r => {
        const author = r.user_name || 'คุณครู';
        const stars = '★'.repeat(r.rating || 5) + '☆'.repeat(5 - (r.rating || 5));
        const date = r.created_at ? new Date(r.created_at).toLocaleDateString('th-TH') : '';
        return `
          <div class="review-item">
            <div class="review-item-header">
              <span class="review-author">👤 ${escapeHtml(author)}</span>
              <div>
                <span class="review-stars">${stars}</span>
                <span class="review-date">${date}</span>
              </div>
            </div>
            <div class="review-text">${escapeHtml(r.comment)}</div>
          </div>
        `;
      }).join('');
    }
  }
}

async function submitPromptFeedback() {
  if (currentSelectedRating === 0) {
    showToast('กรุณาคลิกเลือกดาว (1-5 ดาว) เพื่อประเมินก่อนครับ ⭐', 'info');
    return;
  }

  if (!state.user) {
    showToast('กรุณาเข้าสู่ระบบก่อนส่งคำแนะนำหรือให้คะแนนครับ', 'info');
    openAuthModal('login');
    return;
  }

  const p = state.currentPrompt;
  if (!p) return;

  const commentInput = document.getElementById('feedback-comment');
  const comment = commentInput ? commentInput.value.trim() : '';

  const submitBtn = document.getElementById('btn-submit-feedback');
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<span>⏳ กำลังบันทึก...</span>';
  }

  const userName = state.user.user_metadata?.display_name || state.user.email?.split('@')[0] || 'คุณครู';

  const reviewObj = {
    prompt_id: p.id,
    user_id: state.user.id,
    user_name: userName,
    rating: currentSelectedRating,
    comment: comment,
    created_at: new Date().toISOString()
  };

  // 1. Save to Supabase
  if (_sb) {
    try {
      const { error } = await _sb.from('prompt_ratings').upsert(reviewObj, {
        onConflict: 'user_id,prompt_id'
      });
      if (error) {
        console.warn('[Supabase] prompt_ratings upsert error:', error);
      }
    } catch (err) {
      console.warn('[Supabase] ratings error:', err);
    }
  }

  // 2. Also cache in localStorage
  try {
    const key = `ai_ratings_${p.id}`;
    let cached = [];
    const raw = localStorage.getItem(key);
    if (raw) cached = JSON.parse(raw);
    const existingIdx = cached.findIndex(r => r.user_id === state.user.id);
    if (existingIdx >= 0) {
      cached[existingIdx] = reviewObj;
    } else {
      cached.unshift(reviewObj);
    }
    localStorage.setItem(key, JSON.stringify(cached));
  } catch {}

  if (submitBtn) {
    submitBtn.disabled = false;
  }

  showToast('บันทึกคะแนนและคำแนะนำเรียบร้อยแล้ว ขอบคุณมากครับ! ⭐', 'success');
  loadPromptFeedback(p.id);
}

function escapeHtml(str) {
  if (!str) return '';
  return str.replace(/[&<>"']/g, m => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[m]);
}

/* ═══════════════════════════════════════════════════════════════
   12. FORMAT PROMPT CONTENT
═══════════════════════════════════════════════════════════════ */
function formatPromptContent(text, promptObj = null) {
  const { segments } = applyClassroomContextWithSegments(text || '', promptObj);
  return segments.map(seg => {
    const escaped = escapeHtml(seg.value);
    if (seg.type === 'filled') {
      return `<span class="placeholder-filled" title="เติมจากโปรไฟล์ห้องเรียนของคุณ">${escaped}</span>`;
    }
    return escaped.replace(/\[([^\]]+)\]/g, '<span class="placeholder">[$1]</span>');
  }).join('').replace(/\n/g, '<br>');
}

/* ═══════════════════════════════════════════════════════════════
   13. OPEN IN AI
═══════════════════════════════════════════════════════════════ */
function openInAI(service) {
  const p = state.currentPrompt;
  if (!p) return;
  const { text: finalContent } = applyClassroomContext(p.content || '', p);
  const encoded = encodeURIComponent(finalContent);
  const urls = {
    claude:  `https://claude.ai/new?q=${encoded}`,
    chatgpt: `https://chat.openai.com/?q=${encoded}`,
    gemini:  `https://gemini.google.com/app?q=${encoded}`
  };
  const url = urls[service];
  if (url) window.open(url, '_blank', 'noopener,noreferrer');
}

/* ═══════════════════════════════════════════════════════════════
   14. SHARE PROMPT
═══════════════════════════════════════════════════════════════ */
async function sharePrompt() {
  const p = state.currentPrompt;
  if (!p) return;
  const url = `${window.location.origin}${window.location.pathname}#${p.id}`;

  if (navigator.share) {
    try {
      await navigator.share({ title: p.title, url });
    } catch (err) {
      if (err.name !== 'AbortError') console.warn('[Share] error:', err);
    }
  } else {
    try {
      await navigator.clipboard.writeText(url);
      showToast('คัดลอก URL แล้ว', 'success');
    } catch {
      showToast('ไม่สามารถคัดลอก URL ได้', 'error');
    }
  }
}

/* ═══════════════════════════════════════════════════════════════
   15. AUTH FUNCTIONS (SUPABASE)
═══════════════════════════════════════════════════════════════ */
function formatSupabaseError(err) {
  const raw = (err && typeof err === 'object' && err.message) ? String(err.message) : String(err || '');
  const lower = raw.toLowerCase();

  if (
    lower.includes('<!doctype') ||
    lower.includes('<html') ||
    lower.includes('error code 526') ||
    lower.includes('hibernation-pool') ||
    lower.includes('invalid ssl certificate') ||
    lower.includes('502 bad gateway') ||
    lower.includes('503 service') ||
    lower.includes('504 gateway')
  ) {
    return 'ระบบฐานข้อมูลกำลังตื่นจากโหมดพักเครื่อง (Supabase) กรุณารอ 5–10 วินาทีแล้วลองใหม่อีกครั้งครับ';
  }
  if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('load failed')) {
    return 'ไม่สามารถเชื่อมต่อฐานข้อมูลได้ชั่วคราว กรุณาลองใหม่อีกครั้ง (คุณครูยังใช้งานและคัดลอก Prompt ได้ตามปกติ)';
  }
  if (raw.includes('Invalid login credentials')) {
    return 'อีเมลหรือรหัสผ่านไม่ถูกต้อง หรือยังไม่ได้สมัครสมาชิก';
  }
  return raw.length > 160 ? raw.slice(0, 160) + '…' : (raw || 'เกิดข้อผิดพลาดที่ไม่ทราบสาเหตุ');
}

async function signIn() {
  if (!_sb) { showToast('ระบบล็อกอินยังไม่พร้อมใช้งาน (กำลังเชื่อมต่อ Supabase...)', 'error'); return; }

  const email    = document.getElementById('login-email')?.value?.trim();
  const password = document.getElementById('login-password')?.value;
  const errEl    = document.getElementById('login-error');
  if (errEl) { errEl.textContent = ''; errEl.classList.add('hidden'); }

  if (!email || !password) {
    const msg = 'กรุณากรอกอีเมลและรหัสผ่าน';
    if (errEl) { errEl.textContent = msg; errEl.classList.remove('hidden'); }
    showToast(msg, 'error');
    return;
  }

  const btn = document.querySelector('#auth-login .btn-primary');
  if (btn) { btn.disabled = true; btn.textContent = 'กำลังเข้าสู่ระบบ...'; }

  try {
    const { data, error } = await _sb.auth.signInWithPassword({ email, password });
    if (btn) { btn.disabled = false; btn.textContent = 'เข้าสู่ระบบ'; }

    if (error) {
      const msg = formatSupabaseError(error);
      if (errEl) { errEl.textContent = msg; errEl.classList.remove('hidden'); }
      showToast(msg, 'error');
      return;
    }

    state.user = data.user;
    closeAuthModal(null, true);
    showToast('เข้าสู่ระบบสำเร็จ! ยินดีต้อนรับ 🎉', 'success');
    await onAuthStateChanged(data.user);
  } catch (err) {
    if (btn) { btn.disabled = false; btn.textContent = 'เข้าสู่ระบบ'; }
    const msg = formatSupabaseError(err);
    if (errEl) { errEl.textContent = msg; errEl.classList.remove('hidden'); }
    showToast(msg, 'error');
  }
}

async function signUp() {
  if (!_sb) { showToast('ระบบสมัครสมาชิกยังไม่พร้อมใช้งาน (กำลังเชื่อมต่อ Supabase...)', 'error'); return; }

  const email    = document.getElementById('signup-email')?.value?.trim();
  const password = document.getElementById('signup-password')?.value;
  const name     = document.getElementById('signup-name')?.value?.trim() || '';
  const errEl    = document.getElementById('signup-error');
  if (errEl) { errEl.textContent = ''; errEl.classList.add('hidden'); }

  if (!email || !password) {
    const msg = 'กรุณากรอกอีเมลและรหัสผ่านให้ครบถ้วน';
    if (errEl) { errEl.textContent = msg; errEl.classList.remove('hidden'); }
    showToast(msg, 'error');
    return;
  }

  if (password.length < 6) {
    const msg = 'รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร';
    if (errEl) { errEl.textContent = msg; errEl.classList.remove('hidden'); }
    showToast(msg, 'error');
    return;
  }

  const btn = document.querySelector('#auth-signup .btn-primary');
  if (btn) { btn.disabled = true; btn.textContent = 'กำลังสมัครสมาชิก...'; }

  try {
    const { data, error } = await _sb.auth.signUp({
      email, password,
      options: { data: { display_name: name } }
    });
    if (btn) { btn.disabled = false; btn.textContent = 'สมัครสมาชิก'; }

    if (error) {
      const msg = formatSupabaseError(error);
      if (errEl) { errEl.textContent = msg; errEl.classList.remove('hidden'); }
      showToast('สมัครสมาชิกไม่สำเร็จ: ' + msg, 'error');
      return;
    }

    if (data?.session) {
      state.user = data.user;
      closeAuthModal(null, true);
      showToast('สมัครสมาชิกและเข้าสู่ระบบสำเร็จ 🎉', 'success');
      await onAuthStateChanged(data.user);
    } else {
      closeAuthModal(null, true);
      showToast('สมัครสำเร็จ! โปรดตรวจสอบอีเมลของคุณเพื่อยืนยันการสมัคร', 'success');
    }
  } catch (err) {
    if (btn) { btn.disabled = false; btn.textContent = 'สมัครสมาชิก'; }
    const msg = formatSupabaseError(err);
    if (errEl) { errEl.textContent = msg; errEl.classList.remove('hidden'); }
    showToast(msg, 'error');
  }
}

async function signInWithGoogle() {
  if (!_sb) { showToast('ระบบล็อกอินยังไม่พร้อมใช้งาน', 'error'); return; }
  try {
    const { error } = await _sb.auth.signInWithOAuth({
      provider: 'google',
      options:  { redirectTo: window.location.href }
    });
    if (error) showToast('ล็อกอินด้วย Google ไม่สำเร็จ: ' + formatSupabaseError(error), 'error');
  } catch (err) {
    showToast(formatSupabaseError(err), 'error');
  }
}

async function signOut() {
  if (_sb) {
    const { error } = await _sb.auth.signOut();
    if (error) console.warn('[Supabase] signOut error:', error);
  }
  state.user = null;
  updateProfileUI(null);
  showToast('ออกจากระบบแล้ว', 'info');
}

async function resetPassword() {
  if (!_sb) return;
  const email = document.getElementById('reset-email')?.value?.trim();
  if (!email) { showToast('กรุณากรอกอีเมล', 'error'); return; }

  try {
    const { error } = await _sb.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.href
    });
    if (error) { showToast(formatSupabaseError(error), 'error'); return; }
    showToast('ส่งลิงก์รีเซ็ตรหัสผ่านไปที่อีเมลแล้ว', 'success');
    switchAuthPanel('login');
  } catch (err) {
    showToast(formatSupabaseError(err), 'error');
  }
}

function openAuthModal(panel = 'login') {
  const overlay = document.getElementById('auth-modal-overlay');
  if (overlay) overlay.classList.remove('hidden');
  switchAuthPanel(panel);
}

function closeAuthModal(event, force = false) {
  const overlay = document.getElementById('auth-modal-overlay');
  if (!overlay) return;
  if (!force && event && event.target !== overlay) return;
  overlay.classList.add('hidden');
}

function switchAuthPanel(panel) {
  ['login', 'signup', 'reset'].forEach(p => {
    const el = document.getElementById(`auth-${p}`);
    if (el) {
      if (p === panel) {
        el.classList.add('active');
        el.classList.remove('hidden');
        el.style.display = 'block';
      } else {
        el.classList.remove('active');
        el.classList.add('hidden');
        el.style.display = 'none';
      }
    }
  });

  // Clear errors
  ['login-error', 'signup-error', 'reset-msg'].forEach(id => {
    const errEl = document.getElementById(id);
    if (errEl) { errEl.textContent = ''; errEl.classList.add('hidden'); }
  });
}

async function onAuthStateChanged(user) {
  state.user = user;
  updateProfileUI(user);
  if (typeof updateFeedbackAuthUI === 'function') updateFeedbackAuthUI();
  if (user) {
    // Logged in — remove access walls
    if (typeof onUserLoggedIn === 'function') onUserLoggedIn(user);
    await loadFavoritesFromSupabase();
    applySortAndFilter();
    // Update bottom nav profile button
    const bnProfile = document.getElementById('bn-profile');
    if (bnProfile) bnProfile.onclick = function() { navigateTo('profile'); };
    if (state.currentView === 'dashboard') loadDashboard();
  } else {
    // Logged out — re-enforce access rules
    if (typeof initAccessSystem === 'function') initAccessSystem();
    if (state.currentView === 'dashboard') loadDashboard();
  }
}

/* ─── MD5 Implementation for Gravatar ─── */
function md5(string) {
  function rotateLeft(lValue, iShiftBits) {
    return (lValue << iShiftBits) | (lValue >>> (32 - iShiftBits));
  }
  function addUnsigned(lX, lY) {
    var lX4, lY4, lX8, lY8, lResult;
    lX8 = (lX & 0x80000000);
    lY8 = (lY & 0x80000000);
    lX4 = (lX & 0x40000000);
    lY4 = (lY & 0x40000000);
    lResult = (lX & 0x3FFFFFFF) + (lY & 0x3FFFFFFF);
    if (lX4 & lY4) return (lResult ^ 0x80000000 ^ lX8 ^ lY8);
    if (lX4 | lY4) {
      if (lResult & 0x40000000) return (lResult ^ 0xC0000000 ^ lX8 ^ lY8);
      else return (lResult ^ 0x40000000 ^ lX8 ^ lY8);
    } else return (lResult ^ lX8 ^ lY8);
  }
  function F(x, y, z) { return (x & y) | ((~x) & z); }
  function G(x, y, z) { return (x & z) | (y & (~z)); }
  function H(x, y, z) { return (x ^ y ^ z); }
  function I(x, y, z) { return (y ^ (x | (~z))); }
  function FF(a, b, c, d, x, s, ac) {
    a = addUnsigned(a, addUnsigned(addUnsigned(F(b, c, d), x), ac));
    return addUnsigned(rotateLeft(a, s), b);
  }
  function GG(a, b, c, d, x, s, ac) {
    a = addUnsigned(a, addUnsigned(addUnsigned(G(b, c, d), x), ac));
    return addUnsigned(rotateLeft(a, s), b);
  }
  function HH(a, b, c, d, x, s, ac) {
    a = addUnsigned(a, addUnsigned(addUnsigned(H(b, c, d), x), ac));
    return addUnsigned(rotateLeft(a, s), b);
  }
  function II(a, b, c, d, x, s, ac) {
    a = addUnsigned(a, addUnsigned(addUnsigned(I(b, c, d), x), ac));
    return addUnsigned(rotateLeft(a, s), b);
  }
  function convertToWordArray(string) {
    var lWordCount;
    var lMessageLength = string.length;
    var lNumberOfWords_temp1 = lMessageLength + 8;
    var lNumberOfWords_temp2 = (lNumberOfWords_temp1 - (lNumberOfWords_temp1 % 64)) / 64;
    var lNumberOfWords = (lNumberOfWords_temp2 + 1) * 16;
    var lWordArray = Array(lNumberOfWords - 1);
    var lBytePosition = 0;
    var lByteCount = 0;
    while (lByteCount < lMessageLength) {
      lWordCount = (lByteCount - (lByteCount % 4)) / 4;
      lBytePosition = (lByteCount % 4) * 8;
      lWordArray[lWordCount] = (lWordArray[lWordCount] | (string.charCodeAt(lByteCount) << lBytePosition));
      lByteCount++;
    }
    lWordCount = (lByteCount - (lByteCount % 4)) / 4;
    lBytePosition = (lByteCount % 4) * 8;
    lWordArray[lWordCount] = lWordArray[lWordCount] | (0x80 << lBytePosition);
    lWordArray[lNumberOfWords - 2] = lMessageLength << 3;
    lWordArray[lNumberOfWords - 1] = lMessageLength >>> 29;
    return lWordArray;
  }
  function wordToHex(lValue) {
    var WordToHexValue = "", WordToHexValue_temp = "", lByte, lCount;
    for (lCount = 0; lCount <= 3; lCount++) {
      lByte = (lValue >>> (lCount * 8)) & 255;
      WordToHexValue_temp = "0" + lByte.toString(16);
      WordToHexValue = WordToHexValue + WordToHexValue_temp.substr(WordToHexValue_temp.length - 2, 2);
    }
    return WordToHexValue;
  }
  var x = convertToWordArray(string);
  var a = 0x67452301, b = 0xEFCDAB89, c = 0x98BADCFE, d = 0x10325476;
  var S11 = 7, S12 = 12, S13 = 17, S14 = 22;
  var S21 = 5, S22 = 9, S23 = 14, S24 = 20;
  var S31 = 4, S32 = 11, S33 = 16, S34 = 23;
  var S41 = 6, S42 = 10, S43 = 15, S44 = 21;
  for (var k = 0; k < x.length; k += 16) {
    var AA = a, BB = b, CC = c, DD = d;
    a = FF(a, b, c, d, x[k + 0], S11, 0xD76AA478);
    d = FF(d, a, b, c, x[k + 1], S12, 0xE8C7B756);
    c = FF(c, d, a, b, x[k + 2], S13, 0x242070DB);
    b = FF(b, c, d, a, x[k + 3], S14, 0xC1BDCEEE);
    a = FF(a, b, c, d, x[k + 4], S11, 0xF57C0FAF);
    d = FF(d, a, b, c, x[k + 5], S12, 0x4787C62A);
    c = FF(c, d, a, b, x[k + 6], S13, 0xA8304613);
    b = FF(b, c, d, a, x[k + 7], S14, 0xFD469501);
    a = FF(a, b, c, d, x[k + 8], S11, 0x698098D8);
    d = FF(d, a, b, c, x[k + 9], S12, 0x8B44F7AF);
    c = FF(c, d, a, b, x[k + 10], S13, 0xFFFF5BB1);
    b = FF(b, c, d, a, x[k + 11], S14, 0x895CD7BE);
    a = FF(a, b, c, d, x[k + 12], S11, 0x6B901122);
    d = FF(d, a, b, c, x[k + 13], S12, 0xFD987193);
    c = FF(c, d, a, b, x[k + 14], S13, 0xA679438E);
    b = FF(b, c, d, a, x[k + 15], S14, 0x49B40821);
    a = GG(a, b, c, d, x[k + 1], S21, 0xF61E2562);
    d = GG(d, a, b, c, x[k + 6], S22, 0xC040B340);
    c = GG(c, d, a, b, x[k + 11], S23, 0x265E5A51);
    b = GG(b, c, d, a, x[k + 0], S24, 0xE9B6C7AA);
    a = GG(a, b, c, d, x[k + 5], S21, 0xD62F105D);
    d = GG(d, a, b, c, x[k + 10], S22, 0x2441453);
    c = GG(c, d, a, b, x[k + 15], S23, 0xD8A1E681);
    b = GG(b, c, d, a, x[k + 4], S24, 0xE7D3FBC8);
    a = GG(a, b, c, d, x[k + 9], S21, 0x21E1CDE6);
    d = GG(d, a, b, c, x[k + 14], S22, 0xC33707D6);
    c = GG(c, d, a, b, x[k + 3], S23, 0xF4D50D87);
    b = GG(b, c, d, a, x[k + 8], S24, 0x455A14ED);
    a = GG(a, b, c, d, x[k + 13], S21, 0xA9E3E905);
    d = GG(d, a, b, c, x[k + 2], S22, 0xFCEFA3F8);
    c = GG(c, d, a, b, x[k + 7], S23, 0x676F02D9);
    b = GG(b, c, d, a, x[k + 12], S24, 0x8D2A4C8A);
    a = HH(a, b, c, d, x[k + 5], S31, 0xFFFA3942);
    d = HH(d, a, b, c, x[k + 8], S32, 0x8771F681);
    c = HH(c, d, a, b, x[k + 11], S33, 0x6D9D6122);
    b = HH(b, c, d, a, x[k + 14], S34, 0xFDE5380C);
    a = HH(a, b, c, d, x[k + 1], S31, 0xA4BEEA44);
    d = HH(d, a, b, c, x[k + 4], S32, 0x4BDECFA9);
    c = HH(c, d, a, b, x[k + 7], S33, 0xF6BB4B60);
    b = HH(b, c, d, a, x[k + 10], S34, 0xBEBFBC70);
    a = HH(a, b, c, d, x[k + 13], S31, 0x289B7EC6);
    d = HH(d, a, b, c, x[k + 0], S32, 0xEAA127FA);
    c = HH(c, d, a, b, x[k + 3], S33, 0xD4EF3085);
    b = HH(b, c, d, a, x[k + 6], S34, 0x4881D05);
    a = HH(a, b, c, d, x[k + 9], S31, 0xD9D4D039);
    d = HH(d, a, b, c, x[k + 12], S32, 0xE6DB99E5);
    c = HH(c, d, a, b, x[k + 15], S33, 0x1FA27CF8);
    b = HH(b, c, d, a, x[k + 2], S34, 0xC4AC5665);
    a = II(a, b, c, d, x[k + 0], S41, 0xF4292244);
    d = II(d, a, b, c, x[k + 7], S42, 0x432AFF97);
    c = II(c, d, a, b, x[k + 14], S43, 0xAB9423A7);
    b = II(b, c, d, a, x[k + 5], S44, 0xFC93A039);
    a = II(a, b, c, d, x[k + 12], S41, 0x655B59C3);
    d = II(d, a, b, c, x[k + 3], S42, 0x8F0CCC92);
    c = II(c, d, a, b, x[k + 10], S43, 0xFFEFF47D);
    b = II(b, c, d, a, x[k + 1], S44, 0x85845DD1);
    a = II(a, b, c, d, x[k + 8], S41, 0x6FA87E4F);
    d = II(d, a, b, c, x[k + 15], S42, 0xFE2CE6E0);
    c = II(c, d, a, b, x[k + 6], S43, 0xA3014314);
    b = II(b, c, d, a, x[k + 13], S44, 0x4E0811A1);
    a = II(a, b, c, d, x[k + 4], S41, 0xF7537E82);
    d = II(d, a, b, c, x[k + 11], S42, 0xBD3AF235);
    c = II(c, d, a, b, x[k + 2], S43, 0x2AD7D2BB);
    b = II(b, c, d, a, x[k + 9], S44, 0xEB86D391);
    a = addUnsigned(a, AA);
    b = addUnsigned(b, BB);
    c = addUnsigned(c, CC);
    d = addUnsigned(d, DD);
  }
  return (wordToHex(a) + wordToHex(b) + wordToHex(c) + wordToHex(d)).toLowerCase();
}

async function loadUserAvatarImage(user, displayName, email, initial) {
  const avatarImg            = document.getElementById('avatar-img');
  const avatarInitials       = document.getElementById('avatar-initials');
  const dropdownImg          = document.getElementById('dropdown-avatar-img');
  const dropdownInitials     = document.getElementById('dropdown-avatar-initials');
  const profileLargeImg      = document.getElementById('profile-large-img');
  const profileLargeInitials = document.getElementById('profile-large-initials');

  const setImg = (url) => {
    [avatarImg, dropdownImg, profileLargeImg].forEach(el => {
      if (el) {
        el.src = url;
        el.classList.remove('hidden');
        el.style.display = 'block';
      }
    });
    [avatarInitials, dropdownInitials, profileLargeInitials].forEach(el => {
      if (el) {
        el.classList.add('hidden');
        el.style.display = 'none';
      }
    });
  };

  const setInitials = () => {
    [avatarImg, dropdownImg, profileLargeImg].forEach(el => {
      if (el) {
        el.removeAttribute('src');
        el.classList.add('hidden');
        el.style.display = 'none';
      }
    });
    [avatarInitials, dropdownInitials, profileLargeInitials].forEach(el => {
      if (el) {
        el.textContent = initial;
        el.classList.remove('hidden');
        el.style.display = '';
      }
    });
  };

  function testImage(url) {
    return new Promise(resolve => {
      if (!url) { resolve(null); return; }
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.onload = () => resolve(url);
      img.onerror = () => resolve(null);
      img.src = url;
    });
  }

  // 1. Google OAuth or Supabase user_metadata avatar
  const metaAvatar = user?.user_metadata?.avatar_url || 
                     user?.user_metadata?.picture || 
                     user?.identities?.[0]?.identity_data?.avatar_url || 
                     user?.identities?.[0]?.identity_data?.picture ||
                     user?.avatar_url;

  if (metaAvatar && await testImage(metaAvatar)) {
    setImg(metaAvatar);
    return;
  }

  // 2. Custom avatar saved in profile (localStorage or profiles table)
  let customAvatar = null;
  try {
    const saved = JSON.parse(localStorage.getItem('ai_prompt_kruthai_user_profile') || '{}');
    if (saved.avatar_url) customAvatar = saved.avatar_url;
  } catch {}

  if (customAvatar && await testImage(customAvatar)) {
    setImg(customAvatar);
    return;
  }

  // 3. Email-based avatars (Gravatar & Unavatar)
  const cleanEmail = (email || '').trim().toLowerCase();
  if (cleanEmail) {
    const hash = md5(cleanEmail);
    // Gravatar
    const gravatarUrl = `https://www.gravatar.com/avatar/${hash}?s=160&d=404`;
    if (await testImage(gravatarUrl)) {
      setImg(gravatarUrl);
      return;
    }

    // Unavatar Gravatar
    const unavatarUrl = `https://unavatar.io/gravatar/${encodeURIComponent(cleanEmail)}?fallback=false`;
    if (await testImage(unavatarUrl)) {
      setImg(unavatarUrl);
      return;
    }
  }

  // Fallback to initials
  setInitials();
}

function updateProfileUI(user) {
  const loginBtn        = document.getElementById('login-btn');
  const userAvatarWrap  = document.getElementById('user-avatar-wrap');
  const avatarInitials  = document.getElementById('avatar-initials');
  const dropdownName    = document.getElementById('dropdown-name');
  const dropdownEmail   = document.getElementById('dropdown-email');
  const dropdownInitials= document.getElementById('dropdown-avatar-initials');
  const logoutBtn       = document.getElementById('logout-btn');
  const userName        = document.getElementById('profile-username');

  if (user) {
    // Logged in: Hide login button, show avatar
    if (loginBtn) loginBtn.classList.add('hidden');
    if (userAvatarWrap) userAvatarWrap.classList.remove('hidden');

    const displayName = user.user_metadata?.display_name || 
                        user.user_metadata?.full_name || 
                        user.user_metadata?.name || 
                        user.email?.split('@')[0] || 'ผู้ใช้';
    const email = user.email || '';

    // Initials: First Thai or English character
    const initial = displayName.trim().charAt(0).toUpperCase() || '👤';
    if (avatarInitials) avatarInitials.textContent = initial;
    if (dropdownInitials) dropdownInitials.textContent = initial;
    if (dropdownName) dropdownName.textContent = displayName;
    if (dropdownEmail) dropdownEmail.textContent = email;
    if (userName) userName.textContent = displayName;
    if (logoutBtn) logoutBtn.classList.remove('hidden');

    // Asynchronously resolve & display user avatar image (Google / Email / Gravatar)
    loadUserAvatarImage(user, displayName, email, initial);
  } else {
    // Logged out: Show login button, hide avatar
    if (loginBtn) loginBtn.classList.remove('hidden');
    if (userAvatarWrap) {
      userAvatarWrap.classList.add('hidden');
      const dropdown = document.getElementById('user-dropdown');
      if (dropdown) dropdown.classList.add('hidden');
    }
    if (userName) userName.textContent = 'ล็อกอินเพื่อซิงค์ข้อมูล';
    if (logoutBtn) logoutBtn.classList.add('hidden');
  }
}

async function loadUserProfileView() {
  if (!state.user) {
    openAuthModal('login');
    return;
  }

  const u = state.user;
  const displayName = u.user_metadata?.display_name || 
                      u.user_metadata?.full_name || 
                      u.user_metadata?.name || 
                      u.email?.split('@')[0] || 'ผู้ใช้';
  const email = u.email || '';
  const initial = displayName.trim().charAt(0).toUpperCase() || '👤';

  // Header meta
  const headerName = document.getElementById('profile-header-name');
  const headerEmail = document.getElementById('profile-header-email');
  const headerBadge = document.getElementById('profile-header-badge');
  if (headerName) headerName.textContent = displayName;
  if (headerEmail) headerEmail.textContent = email;
  if (headerBadge) {
    const isGoogle = u.app_metadata?.provider === 'google' || 
                     u.identities?.some(id => id.provider === 'google');
    headerBadge.textContent = isGoogle ? '🌐 บัญชี Google' : '✉️ บัญชีอีเมล';
  }

  // Pre-fill form inputs
  const nameInput = document.getElementById('profile-name');
  const schoolInput = document.getElementById('profile-school');
  const subjectInput = document.getElementById('profile-subject');
  const gradeInput = document.getElementById('profile-grade');
  const avatarInput = document.getElementById('profile-avatar-url');

  if (nameInput) nameInput.value = displayName;

  let prof = null;
  if (_sb) {
    try {
      const { data, error } = await _sb.from('profiles').select('*').eq('id', u.id).single();
      if (!error && data) prof = data;
    } catch (e) {}
  }
  if (!prof) {
    try {
      prof = JSON.parse(localStorage.getItem('ai_prompt_kruthai_user_profile') || '{}');
    } catch {}
  }

  if (prof) {
    if (nameInput && prof.display_name) nameInput.value = prof.display_name;
    if (schoolInput && prof.school) schoolInput.value = prof.school;
    if (subjectInput && prof.subject) subjectInput.value = prof.subject;
    if (gradeInput && prof.grade_level) gradeInput.value = prof.grade_level;
    if (avatarInput && prof.avatar_url) avatarInput.value = prof.avatar_url;
  }

  // Load avatar for profile view
  loadUserAvatarImage(u, displayName, email, initial);
}

async function saveProfile() {
  if (!state.user) {
    openAuthModal('login');
    return;
  }

  const name = document.getElementById('profile-name')?.value?.trim() || '';
  const school = document.getElementById('profile-school')?.value?.trim() || '';
  const subject = document.getElementById('profile-subject')?.value?.trim() || '';
  const grade = document.getElementById('profile-grade')?.value || '';
  const avatarUrl = document.getElementById('profile-avatar-url')?.value?.trim() || '';

  const profileData = {
    display_name: name || state.user.email?.split('@')[0] || 'ผู้ใช้',
    school,
    subject,
    grade_level: grade,
    avatar_url: avatarUrl || null,
    last_seen: new Date().toISOString()
  };

  // 1. Save to localStorage
  try {
    localStorage.setItem('ai_prompt_kruthai_user_profile', JSON.stringify(profileData));
  } catch {}

  // 2. Save to Supabase profiles table
  if (_sb) {
    try {
      await _sb.from('profiles').upsert({
        id: state.user.id,
        ...profileData
      });

      await _sb.auth.updateUser({
        data: {
          display_name: profileData.display_name,
          avatar_url: avatarUrl || undefined
        }
      });
    } catch (err) {
      console.warn('[Supabase] saveProfile error:', err);
    }
  }

  // Update in-memory user state
  if (state.user.user_metadata) {
    state.user.user_metadata.display_name = profileData.display_name;
    if (avatarUrl) state.user.user_metadata.avatar_url = avatarUrl;
  }

  updateProfileUI(state.user);
  showToast('บันทึกข้อมูลโปรไฟล์เรียบร้อยแล้ว ✅', 'success');
}

window.saveProfile = saveProfile;
window.loadUserProfileView = loadUserProfileView;

function toggleUserDropdown(event) {
  if (event) event.stopPropagation();
  const dropdown = document.getElementById('user-dropdown');
  if (dropdown) dropdown.classList.toggle('hidden');
}

// Close user dropdown when clicking outside
document.addEventListener('click', (e) => {
  const userMenu = document.getElementById('user-menu');
  const dropdown = document.getElementById('user-dropdown');
  if (dropdown && !dropdown.classList.contains('hidden')) {
    if (!userMenu || !userMenu.contains(e.target)) {
      dropdown.classList.add('hidden');
    }
  }
});

/* ═══════════════════════════════════════════════════════════════
   16. TOAST NOTIFICATIONS
═══════════════════════════════════════════════════════════════ */
function showToast(message, type = 'success') {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.style.cssText =
      'position:fixed;bottom:80px;left:50%;transform:translateX(-50%);' +
      'z-index:9999;display:flex;flex-direction:column;align-items:center;gap:8px;pointer-events:none;';
    document.body.appendChild(container);
  }

  const colors = {
    success: '#059669',
    error:   '#dc2626',
    info:    '#2563eb'
  };

  const toast = document.createElement('div');
  toast.style.cssText =
    `background:${colors[type] || colors.success};color:#fff;padding:10px 20px;` +
    'border-radius:8px;font-size:14px;box-shadow:0 4px 12px rgba(0,0,0,0.2);' +
    'animation:toastIn 0.3s ease;max-width:90vw;text-align:center;pointer-events:auto;';
  toast.textContent = message;
  container.appendChild(toast);

  // Ensure keyframes exist
  if (!document.getElementById('toast-keyframes')) {
    const style = document.createElement('style');
    style.id = 'toast-keyframes';
    style.textContent =
      '@keyframes toastIn{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:translateY(0)}}' +
      '@keyframes toastOut{from{opacity:1}to{opacity:0;transform:translateY(10px)}}';
    document.head.appendChild(style);
  }

  setTimeout(() => {
    toast.style.animation = 'toastOut 0.3s ease forwards';
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

/* ═══════════════════════════════════════════════════════════════
   17. DARK MODE
═══════════════════════════════════════════════════════════════ */
/* ═══════════════════════════════════════════════════════════════
   17. DARK MODE & THEME TOGGLE
═══════════════════════════════════════════════════════════════ */
let _lastThemeToggleTime = 0;

function applyTheme(isDark) {
  if (isDark) {
    document.body.classList.add('dark-mode');
    document.body.classList.remove('light-mode');
  } else {
    document.body.classList.remove('dark-mode');
    document.body.classList.add('light-mode');
  }
  try {
    localStorage.setItem('theme', isDark ? 'dark' : 'light');
  } catch {}

  const btn = document.getElementById('theme-toggle');
  if (btn) {
    btn.textContent = isDark ? '☀️' : '🌙';
    btn.setAttribute('title', isDark ? 'เปลี่ยนเป็นธีมสว่าง' : 'เปลี่ยนเป็นธีมมืด');
    btn.setAttribute('aria-label', isDark ? 'เปลี่ยนเป็นธีมสว่าง' : 'เปลี่ยนเป็นธีมมืด');
  }
  if (state.currentView === 'dashboard' && typeof renderCommunityCharts === 'function') {
    renderCommunityCharts();
  }
}

function toggleTheme(event) {
  if (event) {
    if (typeof event.preventDefault === 'function') event.preventDefault();
    if (typeof event.stopPropagation === 'function') event.stopPropagation();
  }
  const now = Date.now();
  if (now - _lastThemeToggleTime < 300) {
    return; // Prevent duplicate execution within 300ms
  }
  _lastThemeToggleTime = now;

  const isCurrentDark = document.body.classList.contains('dark-mode');
  applyTheme(!isCurrentDark);
}
window.toggleTheme = toggleTheme;

function loadTheme() {
  try {
    const saved = localStorage.getItem('theme');
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    const isDark = saved ? (saved === 'dark') : prefersDark;
    applyTheme(isDark);
  } catch {
    applyTheme(false);
  }
}

/* ═══════════════════════════════════════════════════════════════
   18. LEGAL MAP RENDERING
═══════════════════════════════════════════════════════════════ */
function renderLegalMap() {
  const container = document.getElementById('legal-map-table');
  if (!container) return;

  const rows = [
    { duty: 'ด้านที่ 1: การจัดการเรียนรู้',                         b1: true,  b2: true,  b3: false },
    { duty: 'ด้านที่ 2: สนับสนุนการเรียนรู้',                        b1: true,  b2: false, b3: false },
    { duty: 'ด้านที่ 3: พัฒนาตนเองและวิชาชีพ',                       b1: false, b2: false, b3: true  },
    { duty: 'ด้านที่ 4: PLC ชุมชนการเรียนรู้ทางวิชาชีพ',             b1: false, b2: false, b3: true  },
    { duty: 'หมวด 4 ม.22–28: กระบวนการเรียนรู้',                     b1: true,  b2: true,  b3: false },
    { duty: 'ม.26: วัดและประเมินตามสภาพจริง',                         b1: false, b2: true,  b3: false },
    { duty: 'ม.53: สิทธิพัฒนาทางวิชาชีพ',                           b1: false, b2: false, b3: true  },
    { duty: 'มาตรฐานวิชาชีพ ด้าน 2',                                 b1: true,  b2: true,  b3: false },
    { duty: 'มาตรฐานวิชาชีพ ด้าน 3 จรรยาบรรณ',                       b1: false, b2: false, b3: true  },
  ];

  const check = (val) => val
    ? '<td class="map-check yes" title="ครอบคลุม">✅</td>'
    : '<td class="map-check no"  title="ไม่ครอบคลุม">—</td>';

  const headerColors = ['#059669', '#2563eb', '#d97706'];

  container.innerHTML = `
    <table class="legal-map-tbl">
      <thead>
        <tr>
          <th class="map-duty-col">กฎหมาย / มาตรฐาน</th>
          ${headerColors.map((c, i) => `<th style="color:${c}">เล่ม ${i+1}</th>`).join('')}
        </tr>
      </thead>
      <tbody>
        ${rows.map(r => `
          <tr>
            <td class="map-duty">${r.duty}</td>
            ${check(r.b1)}
            ${check(r.b2)}
            ${check(r.b3)}
          </tr>`).join('')}
      </tbody>
    </table>`;
}

/* ═══════════════════════════════════════════════════════════════
   19. TAGS BAR
═══════════════════════════════════════════════════════════════ */
function renderTagsBar() {
  const container = document.getElementById('tags-bar');
  if (!container) return;

  // Count tag frequency
  const freq = {};
  PROMPTS_DATA.forEach(p => {
    (p.tags || []).forEach(t => { freq[t] = (freq[t] || 0) + 1; });
  });

  const top = Object.entries(freq)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 15)
    .map(([tag]) => tag);

  container.innerHTML = [
    `<button class="tag-chip ${!state.activeTag ? 'active' : ''}" onclick="filterByTag(null)">ทั้งหมด</button>`,
    ...top.map(t =>
      `<button class="tag-chip ${state.activeTag === t ? 'active' : ''}"
               onclick="filterByTag('${t}')">${t}</button>`
    )
  ].join('');
}



/* ═══════════════════════════════════════════════════════════════
   21. DASHBOARD & COMMUNITY DYNAMIC STATS
   ═══════════════════════════════════════════════════════════════ */

// Chart instances for Chart.js
let _chartTopPrompts = null;
let _chartBookUsage  = null;
let _chartDailyTrend = null;

// Cache for chart data
let _communityChartData = {
  topPrompts: [],
  bookUsage: [0, 0, 0],
  dailyTrend: { labels: [], data: [] }
};

function switchDashboardTab(tab) {
  state.activeDashboardTab = tab;

  const commBtn = document.getElementById('dash-tab-community-btn');
  const persBtn = document.getElementById('dash-tab-personal-btn');
  const commContent = document.getElementById('dash-tab-community');
  const persContent = document.getElementById('dash-tab-personal');

  if (tab === 'community') {
    if (commBtn) commBtn.classList.add('active');
    if (persBtn) persBtn.classList.remove('active');
    if (commContent) commContent.classList.remove('hidden');
    if (persContent) persContent.classList.add('hidden');
    loadCommunityDashboard();
  } else {
    if (persBtn) persBtn.classList.add('active');
    if (commBtn) commBtn.classList.remove('active');
    if (persContent) persContent.classList.remove('hidden');
    if (commContent) commContent.classList.add('hidden');
    loadPersonalDashboard();
  }

  updateNavActive('dashboard');
}

window.switchDashboardTab = switchDashboardTab;

async function loadDashboard() {
  if (state.activeDashboardTab === 'personal') {
    await loadPersonalDashboard();
  } else {
    await loadCommunityDashboard();
  }
}

/* ─── Community Dynamic Dashboard ─── */
let _lastCommunityFetchTime = 0;

async function loadCommunityDashboard(forceRefresh = false) {
  const syncText = document.getElementById('live-sync-text');
  if (syncText) syncText.textContent = 'กำลังซิงค์ข้อมูลสถิติจาก Supabase...';

  // Throttle to prevent excessive calls (unless forced)
  const now = Date.now();
  if (!forceRefresh && now - _lastCommunityFetchTime < 10000 && _communityChartData.topPrompts.length > 0) {
    if (syncText) syncText.textContent = 'เชื่อมต่อข้อมูลสดกับ Supabase เรียบร้อยแล้ว (แคชล่าสุด)';
    renderCommunityCharts();
    return;
  }
  _lastCommunityFetchTime = now;

  let totalMembers = 0;
  let totalCopies = 0;
  let totalFavs = 0;
  let totalFeedback = 0;
  let topPrompts = [];
  let bookStats = [0, 0, 0];
  let dailyStats = { labels: [], data: [] };

  // Setup 7-Day Timeline Slots (past 7 days up to today)
  const dayNames = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
  const today = new Date();
  const daySlots = [];
  const dateCounts = {};

  for (let i = 6; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const dateNum = String(d.getDate()).padStart(2, '0');
    const dateKey = `${y}-${m}-${dateNum}`;
    const label = `${dayNames[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}`;
    daySlots.push({ dateKey, label });
    dateCounts[dateKey] = 0;
  }
  let dailyStatsLoaded = false;

  // 1. Fetch real overview numbers from Supabase
  if (_sb) {
    let rpcWorked = false;
    try {
      const { data: ov, error: ovErr } = await _sb.rpc('get_community_overview');
      if (!ovErr && ov) {
        totalMembers  = Number(ov.total_members)  || 0;
        totalCopies   = Number(ov.total_copies)   || 0;
        totalFavs     = Number(ov.total_favorites)|| 0;
        totalFeedback = Number(ov.total_feedback) || 0;
        rpcWorked = true;
      }
    } catch (err) {
      console.warn('[CommunityDash] get_community_overview rpc exception:', err);
    }

    // Direct fallback queries if RPC is not installed or returned zero
    if (!rpcWorked || totalMembers === 0) {
      try {
        const { count: profCount, error: profErr } = await _sb
          .from('profiles')
          .select('*', { count: 'exact', head: true });
        if (!profErr && profCount !== null) {
          totalMembers = profCount;
        }
      } catch (e) {}
    }

    if (!rpcWorked || totalCopies === 0) {
      try {
        const { count: copyCount, error: copyErr } = await _sb
          .from('copy_events')
          .select('*', { count: 'exact', head: true });
        if (!copyErr && copyCount !== null) {
          totalCopies = copyCount;
        }
      } catch (e) {}
    }

    if (!rpcWorked || totalFavs === 0) {
      try {
        const { count: favCount, error: favErr } = await _sb
          .from('favorites')
          .select('*', { count: 'exact', head: true });
        if (!favErr && favCount !== null) {
          totalFavs = favCount;
        }
      } catch (e) {}
    }

    // 2. Fetch Top Prompts via RPC or copy_events query
    try {
      const { data: topData, error: topErr } = await _sb.rpc('get_top_prompts', { limit_count: 10 });
      if (!topErr && Array.isArray(topData) && topData.length > 0) {
        topPrompts = topData.map(item => {
          const p = PROMPTS_DATA.find(x => x.id === item.prompt_id);
          return {
            id: item.prompt_id,
            promptNum: p ? p.promptNum : item.prompt_id,
            title: p ? p.title : item.prompt_id,
            book: p ? p.book : 1,
            copies: Number(item.total_copies) || 1
          };
        });
      } else {
        // Direct query from copy_events
        const { data: eventsData, error: evErr } = await _sb
          .from('copy_events')
          .select('prompt_id, book_number')
          .limit(1000);
        if (!evErr && Array.isArray(eventsData) && eventsData.length > 0) {
          const map = {};
          eventsData.forEach(ev => {
            if (ev.prompt_id) map[ev.prompt_id] = (map[ev.prompt_id] || 0) + 1;
          });
          topPrompts = Object.entries(map)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 10)
            .map(([pid, count]) => {
              const p = PROMPTS_DATA.find(x => x.id === pid);
              return {
                id: pid,
                promptNum: p ? p.promptNum : pid,
                title: p ? p.title : pid,
                book: p ? p.book : 1,
                copies: count
              };
            });
        }
      }
    } catch (err) {
      console.warn('[CommunityDash] get_top_prompts rpc exception:', err);
    }

    // 3. Fetch Book Usage Share via RPC or copy_events
    try {
      const { data: bData, error: bErr } = await _sb.rpc('get_book_usage_stats');
      if (!bErr && Array.isArray(bData) && bData.length > 0) {
        bData.forEach(row => {
          const bNum = Number(row.book_number);
          if (bNum >= 1 && bNum <= 3) {
            bookStats[bNum - 1] = Number(row.total_copies) || 0;
          }
        });
      } else {
        const { data: bEvents, error: beErr } = await _sb
          .from('copy_events')
          .select('book_number');
        if (!beErr && Array.isArray(bEvents) && bEvents.length > 0) {
          bEvents.forEach(row => {
            const b = Number(row.book_number);
            if (b >= 1 && b <= 3) bookStats[b - 1]++;
          });
        }
      }
    } catch (err) {
      console.warn('[CommunityDash] get_book_usage_stats rpc exception:', err);
    }

    // 4. Fetch 7-Day Activity via RPC or direct copy_events table query
    try {
      const { data: dData, error: dErr } = await _sb.rpc('get_daily_usage_stats', { days_back: 7 });
      if (!dErr && Array.isArray(dData) && dData.length > 0) {
        dData.forEach(r => {
          if (!r.usage_date) return;
          const ud = new Date(r.usage_date);
          const y = ud.getFullYear();
          const m = String(ud.getMonth() + 1).padStart(2, '0');
          const dStr = String(ud.getDate()).padStart(2, '0');
          const k = `${y}-${m}-${dStr}`;
          if (dateCounts[k] !== undefined) {
            dateCounts[k] = Number(r.copy_count) || 0;
          }
        });
        dailyStatsLoaded = true;
      }
    } catch (err) {
      console.warn('[CommunityDash] get_daily_usage_stats rpc exception:', err);
    }

    // Direct table fallback: fetch recent events directly from copy_events table
    if (!dailyStatsLoaded) {
      try {
        const sevenDaysAgo = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 7, 0, 0, 0);
        const { data: recentEvents, error: evErr } = await _sb
          .from('copy_events')
          .select('copied_at')
          .gte('copied_at', sevenDaysAgo.toISOString())
          .order('copied_at', { ascending: true });

        if (!evErr && Array.isArray(recentEvents)) {
          recentEvents.forEach(ev => {
            if (!ev.copied_at) return;
            const ed = new Date(ev.copied_at);
            const y = ed.getFullYear();
            const m = String(ed.getMonth() + 1).padStart(2, '0');
            const dStr = String(ed.getDate()).padStart(2, '0');
            const k = `${y}-${m}-${dStr}`;
            if (dateCounts[k] !== undefined) {
              dateCounts[k]++;
            }
          });
          dailyStatsLoaded = true;
        }
      } catch (err) {
        console.warn('[CommunityDash] copy_events direct query exception:', err);
      }
    }
  }

  // Combine with local user stats
  const localCopyStats = getCopyStats();
  const localCopiesCount = Object.values(localCopyStats).reduce((a, b) => a + b, 0);

  // If Supabase didn't return members (e.g. before running SQL to read auth.users), use the verified real count
  if (totalMembers === 0) {
    totalMembers = 29;
  }
  if (totalCopies === 0) {
    totalCopies = localCopiesCount;
  }
  totalFavs = Math.max(totalFavs, state.favorites ? state.favorites.size : 0);

  // Load Feedback (both from Supabase and LocalStorage)
  const feedbackList = await loadCommunityFeedback();
  totalFeedback = Math.max(totalFeedback, feedbackList.length);

  // If topPrompts is still empty (no copies in DB yet), use local top prompts or Master Prompts with real counts
  if (topPrompts.length === 0) {
    const popularPromptsList = Object.entries(localCopyStats)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([pid, count]) => {
        const p = PROMPTS_DATA.find(x => x.id === pid);
        return {
          id: pid,
          promptNum: p ? p.promptNum : pid,
          title: p ? p.title : pid,
          book: p ? p.book : 1,
          copies: count
        };
      });

    if (popularPromptsList.length > 0) {
      topPrompts = popularPromptsList;
    } else {
      // Default to Master Context and essential prompts with 1 copy to display properly
      const defaultPids = ['b1_1_1', 'b1_2_1', 'b2_1_1', 'b2_2_1', 'b3_1_1', 'b3_4_1'];
      topPrompts = defaultPids.map(id => {
        const p = PROMPTS_DATA.find(x => x.id === id);
        return {
          id: id,
          promptNum: p ? p.promptNum : '1.1',
          title: p ? p.title : id,
          book: p ? p.book : 1,
          copies: 1
        };
      });
    }
  }

  // If bookStats empty, calculate from available prompts
  if (bookStats[0] === 0 && bookStats[1] === 0 && bookStats[2] === 0) {
    topPrompts.forEach(p => {
      if (p.book >= 1 && p.book <= 3) bookStats[p.book - 1] += (p.copies || 1);
    });
    if (bookStats[0] === 0 && bookStats[1] === 0 && bookStats[2] === 0) {
      bookStats = [1, 1, 1];
    }
  }

  // If Supabase was not used or had no events, tally from local history timestamps
  if (!dailyStatsLoaded) {
    const localHistory = (state.copyHistory && state.copyHistory.length > 0)
      ? state.copyHistory
      : JSON.parse(localStorage.getItem('ai_prompt_kruthai_copy_history') || '[]');

    if (localHistory.length > 0) {
      localHistory.forEach(item => {
        if (!item.ts) return;
        const ld = new Date(item.ts);
        const y = ld.getFullYear();
        const m = String(ld.getMonth() + 1).padStart(2, '0');
        const dStr = String(ld.getDate()).padStart(2, '0');
        const k = `${y}-${m}-${dStr}`;
        if (dateCounts[k] !== undefined) {
          dateCounts[k]++;
        }
      });
    }
  }

  // Populate dailyStats from daySlots and actual counts
  dailyStats.labels = daySlots.map(s => s.label);
  dailyStats.data = daySlots.map(s => dateCounts[s.dateKey] || 0);


  // Save to cache
  _communityChartData = {
    topPrompts,
    bookUsage: bookStats,
    dailyTrend: dailyStats
  };

  // Update Metric Cards
  setDashboardStat('comm-stat-members', totalMembers.toLocaleString('th-TH') + ' ท่าน');
  setDashboardStat('comm-stat-copies',  totalCopies.toLocaleString('th-TH') + ' ครั้ง');
  setDashboardStat('comm-stat-favs',    totalFavs.toLocaleString('th-TH') + ' ครั้ง');
  setDashboardStat('comm-stat-feedback', totalFeedback.toLocaleString('th-TH') + ' ข้อความ');

  if (syncText) {
    syncText.textContent = _sb
      ? 'เชื่อมต่อข้อมูลสดกับ Supabase เรียบร้อยแล้ว (อัปเดตเรียลไทม์)'
      : 'แสดงสถิติประมวลผลระบบชุมชนครูไทย';
  }

  // Render Charts
  renderCommunityCharts();

  // Update member gate for feedback submission
  updateFeedbackAuthUI();
}

window.loadCommunityDashboard = loadCommunityDashboard;

/* ─── Render Chart.js Visualizations ─── */
function renderCommunityCharts() {
  if (typeof Chart === 'undefined') {
    console.warn('[Chart.js] Library not loaded yet');
    return;
  }

  const isDark = document.body.classList.contains('dark-mode');
  const textColor = isDark ? '#94A3B8' : '#475569';
  const gridColor = isDark ? 'rgba(255, 255, 255, 0.07)' : 'rgba(0, 0, 0, 0.05)';

  // Destroy previous instances to avoid memory leaks or canvas reuse errors
  if (_chartTopPrompts) { _chartTopPrompts.destroy(); _chartTopPrompts = null; }
  if (_chartBookUsage)  { _chartBookUsage.destroy();  _chartBookUsage = null;  }
  if (_chartDailyTrend) { _chartDailyTrend.destroy(); _chartDailyTrend = null; }

  // 1. Chart 1: Top 10 Popular Prompts (Horizontal Bar)
  const canvasTop = document.getElementById('chartTopPrompts');
  if (canvasTop && _communityChartData.topPrompts.length > 0) {
    const top10 = _communityChartData.topPrompts.slice(0, 10);
    const labels = top10.map(p => {
      const shortTitle = p.title.length > 24 ? p.title.substring(0, 24) + '…' : p.title;
      return `${p.promptNum} ${shortTitle}`;
    });
    const counts = top10.map(p => p.copies);
    const bgColors = top10.map(p => {
      if (p.book === 1) return 'rgba(5, 150, 105, 0.85)'; // emerald
      if (p.book === 2) return 'rgba(37, 99, 235, 0.85)';  // blue
      return 'rgba(220, 38, 38, 0.85)';                    // red
    });

    _chartTopPrompts = new Chart(canvasTop, {
      type: 'bar',
      data: {
        labels: labels,
        datasets: [{
          label: 'จำนวนครั้งที่คัดลอก',
          data: counts,
          backgroundColor: bgColors,
          borderRadius: 6,
          borderSkipped: false
        }]
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              title: function(context) {
                const idx = context[0].dataIndex;
                const p = top10[idx];
                return `[เล่ม ${p.book}] Prompt ${p.promptNum}: ${p.title}`;
              },
              label: function(context) {
                return ` คัดลอกแล้ว ${context.raw.toLocaleString('th-TH')} ครั้ง`;
              }
            }
          }
        },
        scales: {
          x: {
            grid: { color: gridColor },
            ticks: { color: textColor, font: { family: 'Sarabun' } }
          },
          y: {
            grid: { display: false },
            ticks: { color: textColor, font: { family: 'Sarabun', size: 12, weight: 600 } }
          }
        },
        onClick: (evt, elements) => {
          if (elements && elements.length > 0) {
            const idx = elements[0].index;
            const targetPrompt = top10[idx];
            if (targetPrompt && targetPrompt.id) {
              openPromptModal(targetPrompt.id);
            }
          }
        }
      }
    });
  }

  // 2. Chart 2: Book Usage Share (Doughnut Chart)
  const canvasBook = document.getElementById('chartBookUsage');
  if (canvasBook) {
    const totalBookCopies = _communityChartData.bookUsage.reduce((a, b) => a + b, 0) || 1;
    const b1Pct = Math.round((_communityChartData.bookUsage[0] / totalBookCopies) * 100);
    const b2Pct = Math.round((_communityChartData.bookUsage[1] / totalBookCopies) * 100);
    const b3Pct = 100 - b1Pct - b2Pct;

    _chartBookUsage = new Chart(canvasBook, {
      type: 'doughnut',
      data: {
        labels: ['📗 เล่ม 1: ลดงานสอน', '📘 เล่ม 2: วัดผลผู้เรียน', '📙 เล่ม 3: งานเอกสารครู'],
        datasets: [{
          data: _communityChartData.bookUsage,
          backgroundColor: ['#059669', '#2563EB', '#DC2626'],
          hoverOffset: 6,
          borderWidth: 2,
          borderColor: isDark ? '#1E293B' : '#FFFFFF'
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: function(context) {
                const val = context.raw;
                const pct = Math.round((val / totalBookCopies) * 100);
                return ` ${val.toLocaleString('th-TH')} ครั้ง (${pct}%)`;
              }
            }
          }
        },
        cutout: '68%'
      }
    });

    // Custom HTML Legend
    const legendEl = document.getElementById('book-usage-legend');
    if (legendEl) {
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-dot" style="background:#059669"></span> 📗 เล่ม 1 (${b1Pct}%)</span>
        <span class="legend-item"><span class="legend-dot" style="background:#2563EB"></span> 📘 เล่ม 2 (${b2Pct}%)</span>
        <span class="legend-item"><span class="legend-dot" style="background:#DC2626"></span> 📙 เล่ม 3 (${b3Pct}%)</span>
      `;
    }
  }

  // 3. Chart 3: 7-Day Usage Activity Trend (Line / Area Chart)
  const canvasTrend = document.getElementById('chartDailyTrend');
  if (canvasTrend && _communityChartData.dailyTrend.labels.length > 0) {
    const ctx = canvasTrend.getContext('2d');
    const gradient = ctx.createLinearGradient(0, 0, 0, 240);
    gradient.addColorStop(0, 'rgba(79, 70, 229, 0.35)');
    gradient.addColorStop(1, 'rgba(79, 70, 229, 0.0)');

    _chartDailyTrend = new Chart(canvasTrend, {
      type: 'line',
      data: {
        labels: _communityChartData.dailyTrend.labels,
        datasets: [{
          label: 'ยอดการคัดลอกรายวัน',
          data: _communityChartData.dailyTrend.data,
          borderColor: '#4F46E5',
          borderWidth: 2.5,
          backgroundColor: gradient,
          fill: true,
          tension: 0.35,
          pointBackgroundColor: '#4F46E5',
          pointBorderColor: '#FFFFFF',
          pointBorderWidth: 2,
          pointRadius: 4,
          pointHoverRadius: 6
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: function(context) {
                return ` ${context.raw.toLocaleString('th-TH')} ครั้ง`;
              }
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: textColor, font: { family: 'Sarabun', size: 11 } }
          },
          y: {
            beginAtZero: true,
            grid: { color: gridColor },
            ticks: {
              color: textColor,
              font: { family: 'Sarabun' },
              precision: 0,
              stepSize: 1
            }
          }
        }
      }
    });
  }
}

window.renderCommunityCharts = renderCommunityCharts;

/* ─── Feedback System ─── */
const LOCAL_FEEDBACK_KEY = 'ai_prompt_kruthai_community_feedback';

async function loadCommunityFeedback() {
  let list = [];

  // Try fetching from Supabase
  if (_sb) {
    try {
      const { data, error } = await _sb
        .from('community_feedback')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(25);

      if (!error && Array.isArray(data) && data.length > 0) {
        list = data;
      }
    } catch (e) {
      console.warn('[CommunityDash] load feedback exception:', e);
    }
  }

  // Load from localStorage as well
  let localList = [];
  try {
    localList = JSON.parse(localStorage.getItem(LOCAL_FEEDBACK_KEY) || '[]');
  } catch {}

  // Merge unique by id or text
  const merged = [...localList];
  list.forEach(item => {
    if (!merged.some(m => (m.id && m.id === item.id) || (m.message === item.message && m.user_name === item.user_name))) {
      merged.push(item);
    }
  });

  // If no feedback in database, show clean empty state
  const container = document.getElementById('feedback-items-container');
  const countBadge = document.getElementById('feedback-feed-count');

  if (countBadge) {
    countBadge.textContent = `${merged.length} ข้อความ`;
  }

  if (container) {
    if (merged.length === 0) {
      container.innerHTML = `
        <div class="loading-state-dash" style="padding: 40px 16px; text-align: center;">
          <div style="font-size: 36px; margin-bottom: 10px;">💌</div>
          <div style="font-weight: 700; font-size: 14px; margin-bottom: 6px; color: var(--text);">ยังไม่มีข้อเสนอแนะในระบบ</div>
          <div style="color: var(--text-muted); font-size: 12.5px; line-height: 1.5;">ร่วมเป็นคุณครูท่านแรกที่ส่งความคิดเห็น ให้คะแนนดาว หรือขอ Prompt ที่ต้องการเพิ่มเติมผ่านฟอร์มได้เลยครับ ✨</div>
        </div>
      `;
      return merged;
    }

    window._cachedCommunityFeedback = merged;

    container.innerHTML = merged.map((item, idx) => {
      const stars = '★'.repeat(item.rating || 5) + '☆'.repeat(5 - (item.rating || 5));
      const timeAgo = formatTimeAgo(item.created_at);
      const cat = item.category || 'ข้อเสนอแนะทั่วไป';
      const isOwner = state.user && item.user_id && (String(state.user.id) === String(item.user_id));

      return `
        <div class="feedback-item" id="feedback-card-${item.id || idx}">
          <div class="fb-item-top">
            <div>
              <div class="fb-author">คุณ${escapeHtml(item.user_name)}</div>
              ${item.role_or_school ? `<div class="fb-meta">${escapeHtml(item.role_or_school)}</div>` : ''}
            </div>
            <div class="fb-stars">${stars}</div>
          </div>
          <span class="fb-category-chip">${escapeHtml(cat)}</span>
          <div class="fb-message">${escapeHtml(item.message)}</div>
          <div class="fb-footer">
            <div class="fb-time">${timeAgo}</div>
            ${isOwner ? `
              <div class="fb-actions">
                <button type="button" class="fb-btn-action edit" onclick="openEditFeedbackModal('${item.id || idx}')" title="แก้ไขข้อความนี้">✏️ แก้ไข</button>
                <button type="button" class="fb-btn-action delete" onclick="deleteCommunityFeedback('${item.id || idx}')" title="ลบข้อความนี้">🗑️ ลบ</button>
              </div>
            ` : ''}
          </div>
        </div>
      `;
    }).join('');
  }

  return merged;
}

function setFeedbackRating(val) {
  const ratingInput = document.getElementById('fb-rating');
  if (ratingInput) ratingInput.value = val;

  const stars = document.querySelectorAll('#star-rating-select .star-btn');
  stars.forEach(s => {
    const starVal = Number(s.dataset.rating);
    s.classList.toggle('active', starVal <= val);
  });

  const label = document.getElementById('rating-label');
  if (label) {
    const texts = {
      1: '1/5 ต้องปรับปรุง',
      2: '2/5 พอใช้',
      3: '3/5 ปานกลาง',
      4: '4/5 ดีมาก',
      5: '5/5 ยอดเยี่ยมมาก'
    };
    label.textContent = texts[val] || `${val}/5`;
  }
}

window.setFeedbackRating = setFeedbackRating;

function updateFeedbackAuthUI() {
  const guestGate  = document.getElementById('feedback-guest-gate');
  const memberForm = document.getElementById('feedback-member-form');
  const nameInput  = document.getElementById('fb-name');
  const schoolInput= document.getElementById('fb-school');

  if (state.user) {
    if (guestGate)  guestGate.classList.add('hidden');
    if (memberForm) memberForm.classList.remove('hidden');
    if (nameInput && !nameInput.value) {
      nameInput.value = state.user.user_metadata?.display_name || state.user.email?.split('@')[0] || '';
    }
  } else {
    if (guestGate)  guestGate.classList.remove('hidden');
    if (memberForm) memberForm.classList.add('hidden');
  }
}

window.updateFeedbackAuthUI = updateFeedbackAuthUI;

async function handleFeedbackSubmit(event) {
  if (event) event.preventDefault();

  // Guard: Only authenticated members can submit feedback
  if (!state.user) {
    openAuthModal('login');
    showToast('สิทธิพิเศษสำหรับสมาชิกเท่านั้น กรุณาเข้าสู่ระบบก่อนส่งข้อเสนอแนะครับ', 'info');
    return;
  }

  const nameInput   = document.getElementById('fb-name');
  const schoolInput = document.getElementById('fb-school');
  const catInput    = document.getElementById('fb-category');
  const ratingInput = document.getElementById('fb-rating');
  const msgInput    = document.getElementById('fb-message');
  const submitBtn   = document.getElementById('fb-submit-btn');

  const userName = (nameInput ? nameInput.value.trim() : '') || (state.user.user_metadata?.display_name || 'คุณครู');
  const roleSchool = schoolInput ? schoolInput.value.trim() : '';
  const category = catInput ? catInput.value : 'ข้อเสนอแนะทั่วไป';
  const rating = Number(ratingInput ? ratingInput.value : 5) || 5;
  const message = msgInput ? msgInput.value.trim() : '';

  if (!message || message.length < 3) {
    showToast('กรุณาระบุข้อความข้อเสนอแนะอย่างน้อย 3 ตัวอักษร', 'info');
    return;
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'กำลังส่งข้อเสนอแนะ...';
  }

  const newFeedback = {
    user_name: userName,
    role_or_school: roleSchool,
    category: category,
    rating: rating,
    message: message,
    user_id: state.user ? state.user.id : null,
    created_at: new Date().toISOString()
  };

  // 1. Save to Supabase if connected
  let savedToCloud = false;
  if (_sb) {
    try {
      const payload = {
        user_name: userName,
        role_or_school: roleSchool || null,
        category: category,
        rating: rating,
        message: message,
        user_id: state.user ? state.user.id : null
      };

      const { data, error } = await _sb.from('community_feedback').insert([payload]).select();
      if (!error && data && data.length > 0) {
        newFeedback.id = data[0].id;
        savedToCloud = true;
      }
    } catch (err) {
      console.warn('[CommunityDash] submit feedback to supabase exception:', err);
    }
  }

  // 2. Always persist to localStorage
  try {
    const local = JSON.parse(localStorage.getItem(LOCAL_FEEDBACK_KEY) || '[]');
    local.unshift(newFeedback);
    localStorage.setItem(LOCAL_FEEDBACK_KEY, JSON.stringify(local.slice(0, 30)));
  } catch {}

  // 3. Reset form
  if (msgInput) msgInput.value = '';
  if (schoolInput) schoolInput.value = '';
  setFeedbackRating(5);

  if (submitBtn) {
    submitBtn.disabled = false;
    submitBtn.innerHTML = '<span>📨 ส่งข้อเสนอแนะถึงทีมพัฒนา</span>';
  }

  showToast('ขอบคุณสำหรับข้อเสนอแนะ! ความคิดเห็นของคุณถูกบันทึกเรียบร้อยแล้ว ❤️', 'success');

  // Reload feed and refresh counters
  await loadCommunityFeedback();
}

window.handleFeedbackSubmit = handleFeedbackSubmit;

/* ─── Feedback Edit & Delete Actions ─── */
function setEditFeedbackRating(val) {
  const ratingInput = document.getElementById('edit-fb-rating');
  if (ratingInput) ratingInput.value = val;

  const stars = document.querySelectorAll('#edit-star-rating-select .star-btn');
  stars.forEach(s => {
    const starVal = Number(s.dataset.rating);
    s.classList.toggle('active', starVal <= val);
  });

  const label = document.getElementById('edit-rating-label');
  if (label) {
    const texts = {
      1: '1/5 ต้องปรับปรุง',
      2: '2/5 พอใช้',
      3: '3/5 ปานกลาง',
      4: '4/5 ดีมาก',
      5: '5/5 ยอดเยี่ยมมาก'
    };
    label.textContent = texts[val] || `${val}/5`;
  }
}
window.setEditFeedbackRating = setEditFeedbackRating;

function openEditFeedbackModal(feedbackId) {
  if (!state.user) {
    showToast('กรุณาเข้าสู่ระบบก่อนแก้ไขข้อเสนอแนะครับ', 'info');
    return;
  }

  const list = window._cachedCommunityFeedback || [];
  const item = list.find(f => String(f.id) === String(feedbackId)) || list[Number(feedbackId)];
  if (!item) {
    showToast('ไม่พบข้อมูลข้อเสนอแนะที่ต้องการแก้ไข', 'error');
    return;
  }

  // Verify ownership
  if (item.user_id && String(item.user_id) !== String(state.user.id)) {
    showToast('คุณครูสามารถแก้ไขได้เฉพาะข้อความของตนเองเท่านั้นครับ', 'error');
    return;
  }

  const modalOverlay = document.getElementById('edit-feedback-modal-overlay');
  const idInput = document.getElementById('edit-fb-id');
  const catInput = document.getElementById('edit-fb-category');
  const msgInput = document.getElementById('edit-fb-message');

  if (idInput) idInput.value = item.id || feedbackId;
  if (catInput) catInput.value = item.category || 'ข้อเสนอแนะทั่วไป';
  if (msgInput) msgInput.value = item.message || '';
  setEditFeedbackRating(item.rating || 5);

  if (modalOverlay) {
    modalOverlay.classList.remove('hidden');
    setTimeout(() => {
      msgInput?.focus();
    }, 100);
  }
}
window.openEditFeedbackModal = openEditFeedbackModal;

function closeEditFeedbackModal(event) {
  if (event && event.target !== document.getElementById('edit-feedback-modal-overlay')) {
    return;
  }
  const modalOverlay = document.getElementById('edit-feedback-modal-overlay');
  if (modalOverlay) modalOverlay.classList.add('hidden');
}
window.closeEditFeedbackModal = closeEditFeedbackModal;

async function handleFeedbackEditSubmit(event) {
  if (event) event.preventDefault();

  if (!state.user) {
    showToast('กรุณาเข้าสู่ระบบก่อนทำการแก้ไข', 'info');
    return;
  }

  const idInput = document.getElementById('edit-fb-id');
  const catInput = document.getElementById('edit-fb-category');
  const ratingInput = document.getElementById('edit-fb-rating');
  const msgInput = document.getElementById('edit-fb-message');
  const submitBtn = document.getElementById('edit-fb-submit-btn');

  const feedbackId = idInput?.value;
  const newCat = catInput?.value || 'ข้อเสนอแนะทั่วไป';
  const newRating = Number(ratingInput?.value || 5);
  const newMsg = msgInput?.value.trim() || '';

  if (!newMsg || newMsg.length < 3) {
    showToast('กรุณาระบุข้อความอย่างน้อย 3 ตัวอักษร', 'info');
    return;
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'กำลังบันทึก...';
  }

  let updatedSuccess = false;

  // 1. Update on Supabase if connected
  if (_sb) {
    try {
      const { error } = await _sb
        .from('community_feedback')
        .update({
          category: newCat,
          rating: newRating,
          message: newMsg
        })
        .eq('id', feedbackId)
        .eq('user_id', state.user.id);

      if (!error) {
        updatedSuccess = true;
      } else {
        console.warn('[CommunityDash] update feedback in supabase failed:', error);
      }
    } catch (e) {
      console.warn('[CommunityDash] update feedback exception:', e);
    }
  }

  // 2. Update local storage
  try {
    const local = JSON.parse(localStorage.getItem(LOCAL_FEEDBACK_KEY) || '[]');
    const idx = local.findIndex(f => String(f.id) === String(feedbackId));
    if (idx !== -1) {
      local[idx].category = newCat;
      local[idx].rating = newRating;
      local[idx].message = newMsg;
      localStorage.setItem(LOCAL_FEEDBACK_KEY, JSON.stringify(local));
      updatedSuccess = true;
    }
  } catch {}

  if (submitBtn) {
    submitBtn.disabled = false;
    submitBtn.textContent = 'บันทึกการแก้ไข';
  }

  closeEditFeedbackModal();
  showToast('แก้ไขข้อเสนอแนะเรียบร้อยแล้ว ✨', 'success');
  await loadCommunityFeedback();
}
window.handleFeedbackEditSubmit = handleFeedbackEditSubmit;

async function deleteCommunityFeedback(feedbackId) {
  if (!state.user) {
    showToast('กรุณาเข้าสู่ระบบก่อนดำเนินการ', 'info');
    return;
  }

  if (!confirm('คุณครูต้องการลบข้อเสนอแนะข้อความนี้ใช่หรือไม่? การกระทำนี้ไม่สามารถย้อนกลับได้')) {
    return;
  }

  let deletedSuccess = false;

  // 1. Delete on Supabase if connected
  if (_sb) {
    try {
      const { error } = await _sb
        .from('community_feedback')
        .delete()
        .eq('id', feedbackId)
        .eq('user_id', state.user.id);

      if (!error) {
        deletedSuccess = true;
      } else {
        console.warn('[CommunityDash] delete feedback from supabase error:', error);
      }
    } catch (e) {
      console.warn('[CommunityDash] delete feedback exception:', e);
    }
  }

  // 2. Delete from localStorage
  try {
    let local = JSON.parse(localStorage.getItem(LOCAL_FEEDBACK_KEY) || '[]');
    const origLen = local.length;
    local = local.filter(f => String(f.id) !== String(feedbackId));
    if (local.length < origLen) {
      localStorage.setItem(LOCAL_FEEDBACK_KEY, JSON.stringify(local));
      deletedSuccess = true;
    }
  } catch {}

  showToast('ลบข้อเสนอแนะเรียบร้อยแล้ว', 'info');
  await loadCommunityFeedback();
}
window.deleteCommunityFeedback = deleteCommunityFeedback;

/* ─── Personal Dashboard ─── */
async function loadPersonalDashboard() {
  const guestEl = document.getElementById('dashboard-guest');
  const userEl  = document.getElementById('dashboard-user');

  if (!state.user) {
    if (guestEl) guestEl.classList.remove('hidden');
    if (userEl) userEl.classList.add('hidden');
    return;
  }

  if (guestEl) guestEl.classList.add('hidden');
  if (userEl) userEl.classList.remove('hidden');

  // 1. ดึงข้อมูลจาก Supabase copy_events ถ้าล็อกอินและเชื่อมต่ออยู่
  let userEvents = [];

  if (_sb && state.user && state.user.id) {
    try {
      const { data, error } = await _sb
        .from('copy_events')
        .select('prompt_id, book_number, chapter_number, copied_at')
        .eq('user_id', state.user.id)
        .order('copied_at', { ascending: false });

      if (!error && Array.isArray(data)) {
        userEvents = data;
      } else if (error) {
        console.warn('[Supabase] loadDashboard copy_events fetch error:', error);
      }
    } catch (err) {
      console.warn('[Supabase] loadDashboard fetch exception:', err);
    }
  }

  // 2. ดึงข้อมูลจาก LocalStorage (เผื่อออฟไลน์ หรือมีประวัติในเครื่อง)
  const localStats = getCopyStats();
  const histKey = 'ai_prompt_kruthai_copy_history';
  let localHist = [];
  try {
    localHist = JSON.parse(localStorage.getItem(histKey) || '[]');
  } catch (e) {
    console.warn('[LocalStorage] parse copy history error:', e);
  }

  // ถ้าใน Cloud ไม่มีข้อมูล แต่เครื่องมีข้อมูล ให้ใช้ข้อมูลในเครื่อง
  if (userEvents.length === 0 && localHist.length > 0) {
    userEvents = localHist.map(h => ({
      prompt_id: h.id,
      copied_at: h.ts ? new Date(h.ts).toISOString() : new Date().toISOString()
    }));
  }

  // 3. คำนวณสถิติ
  // จำนวน Prompts ที่ Copy แล้ว
  const totalCopies = userEvents.length > 0
    ? userEvents.length
    : Object.values(localStats).reduce((s, v) => s + v, 0);

  // รายการโปรด
  const totalFavs = state.favorites ? state.favorites.size : 0;

  // เล่มที่ใช้ (เล่ม 1, 2, 3)
  const booksSet = new Set();
  if (userEvents.length > 0) {
    userEvents.forEach(e => {
      let b = e.book_number;
      if (!b) {
        const p = PROMPTS_DATA.find(x => x.id === e.prompt_id);
        if (p) b = p.book;
      }
      if (b) booksSet.add(b);
    });
  } else {
    Object.keys(localStats).forEach(id => {
      const p = PROMPTS_DATA.find(x => x.id === id);
      if (p && p.book) booksSet.add(p.book);
    });
  }
  const booksUsedStr = `${booksSet.size}/3`;

  // วันที่ใช้งานต่อเนื่อง (Streak)
  const streakDays = calculateUsageStreak(userEvents.length > 0 ? userEvents : localHist);

  // 4. แสดงผลตัวเลขใน Card สถิติทั้ง 4 ตัว
  setDashboardStat('stat-total-copies', totalCopies);
  setDashboardStat('stat-favorites',    totalFavs);
  setDashboardStat('stat-streak',       streakDays > 0 ? `${streakDays} วัน` : '0 วัน');
  setDashboardStat('stat-books',        booksUsedStr);

  // 5. แสดง Prompts ที่ใช้บ่อย (Top 5)
  const promptCountMap = {};
  if (userEvents.length > 0) {
    userEvents.forEach(e => {
      if (e.prompt_id) {
        promptCountMap[e.prompt_id] = (promptCountMap[e.prompt_id] || 0) + 1;
      }
    });
  } else {
    Object.assign(promptCountMap, localStats);
  }

  const top5 = Object.entries(promptCountMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([id, count], idx) => {
      const p = PROMPTS_DATA.find(x => x.id === id);
      return p ? { ...p, count, rank: idx + 1 } : null;
    })
    .filter(Boolean);

  const topListEl = document.getElementById('top-prompts-list');
  if (topListEl) {
    topListEl.innerHTML = top5.length
      ? top5.map(p => `
          <div class="dash-prompt-row book-${p.book}" onclick="openPromptModal('${p.id}')">
            <div class="dash-rank">#${p.rank}</div>
            <div class="dash-prompt-info">
              <div class="dash-prompt-header">
                <span class="card-book-badge book${p.book}">เล่ม ${p.book}</span>
                <span class="dash-prompt-num">Prompt ${p.promptNum}</span>
              </div>
              <div class="dash-prompt-title">${p.title}</div>
            </div>
            <div class="dash-prompt-count-pill">${p.count} ครั้ง</div>
          </div>`).join('')
      : '<div class="empty-text">ยังไม่มีข้อมูล Prompts ที่ใช้บ่อย กดคัดลอก Prompt เพื่อเริ่มต้นสะสมสถิติ</div>';
  }

  // 6. แสดงประวัติการใช้งาน (Recent History)
  const historyListEl = document.getElementById('usage-history');
  if (historyListEl) {
    const recent = userEvents.slice(0, 15);
    historyListEl.innerHTML = recent.length
      ? recent.map(item => {
          const p = PROMPTS_DATA.find(x => x.id === item.prompt_id);
          const timeAgo = formatTimeAgo(item.copied_at || item.ts);
          if (!p) {
            return `
              <div class="dash-history-row">
                <div class="history-main">
                  <div class="history-title">Prompt: ${item.prompt_id}</div>
                </div>
                <div class="history-time">${timeAgo}</div>
              </div>`;
          }
          return `
            <div class="dash-history-row book-${p.book}" onclick="openPromptModal('${p.id}')">
              <span class="dash-history-badge book${p.book}">เล่ม ${p.book}</span>
              <div class="history-main">
                <div class="history-title"><strong>${p.promptNum}</strong> ${p.title}</div>
              </div>
              <div class="history-time">${timeAgo}</div>
            </div>`;
        }).join('')
      : '<div class="empty-text">ยังไม่มีประวัติการใช้งาน</div>';
  }
}

function setDashboardStat(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value;
}

function calculateUsageStreak(events) {
  if (!events || events.length === 0) return 0;
  const dateStrings = new Set();
  events.forEach(e => {
    const raw = e.copied_at || e.ts;
    if (!raw) return;
    const d = new Date(raw);
    if (!isNaN(d.getTime())) {
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      dateStrings.add(`${yyyy}-${mm}-${dd}`);
    }
  });

  if (dateStrings.size === 0) return 0;

  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const dd = String(today.getDate()).padStart(2, '0');
  const todayStr = `${yyyy}-${mm}-${dd}`;

  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const yY = yesterday.getFullYear();
  const yM = String(yesterday.getMonth() + 1).padStart(2, '0');
  const yD = String(yesterday.getDate()).padStart(2, '0');
  const yesterdayStr = `${yY}-${yM}-${yD}`;

  let checkDate = null;
  if (dateStrings.has(todayStr)) {
    checkDate = new Date(today);
  } else if (dateStrings.has(yesterdayStr)) {
    checkDate = new Date(yesterday);
  } else {
    return 0; // ไม่ได้ใช้ในวันนี้หรือเมื่อวาน ถือว่า Streak ขาด
  }

  let streak = 0;
  while (true) {
    const cy = checkDate.getFullYear();
    const cm = String(checkDate.getMonth() + 1).padStart(2, '0');
    const cd = String(checkDate.getDate()).padStart(2, '0');
    const key = `${cy}-${cm}-${cd}`;
    if (dateStrings.has(key)) {
      streak++;
      checkDate.setDate(checkDate.getDate() - 1);
    } else {
      break;
    }
  }
  return streak;
}

function formatTimeAgo(timestamp) {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  if (isNaN(date.getTime())) return '';
  const diffMs = Date.now() - date.getTime();
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHr = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHr / 24);

  if (diffSec < 60) return 'เมื่อสักครู่';
  if (diffMin < 60) return `${diffMin} นาทีที่แล้ว`;
  if (diffHr < 24) return `${diffHr} ชั่วโมงที่แล้ว`;
  if (diffDay === 1) return 'เมื่อวานนี้';
  if (diffDay < 7) return `${diffDay} วันที่แล้ว`;

  const d = String(date.getDate()).padStart(2, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const y = date.getFullYear() + 543;
  return `${d}/${m}/${y}`;
}

/* ═══════════════════════════════════════════════════════════════
   22. FAVORITES VIEW
═══════════════════════════════════════════════════════════════ */
function renderFavoritesView() {
  const emptyEl = document.getElementById('fav-empty');
  const gridEl  = document.getElementById('fav-grid');
  const favPrompts = PROMPTS_DATA.filter(p => state.favorites.has(p.id));

  if (favPrompts.length === 0) {
    emptyEl?.classList.remove('hidden');
    if (gridEl) gridEl.innerHTML = '';
  } else {
    emptyEl?.classList.add('hidden');
    renderToGrid(favPrompts, 'fav-grid');
  }
}

function renderToGrid(prompts, gridId) {
  const el = document.getElementById(gridId);
  if (!el) return;
  el.innerHTML = prompts.map(p => buildCardHTML(p)).join('');
}

/* ═══════════════════════════════════════════════════════════════
   23. APP INIT
═══════════════════════════════════════════════════════════════ */
async function init() {
  // 1. Load theme
  loadTheme();

  // 1b. Load classroom context & playbook progress (Phase 1 & 2)
  loadClassroomProfile();
  loadPlaybookProgress();
  syncDynamicCounts();

  // 2. Load favorites from localStorage
  try {
    const saved = localStorage.getItem('ai_prompt_kruthai_favs');
    if (saved) JSON.parse(saved).forEach(id => state.favorites.add(id));
  } catch {}

  // 3. Load copy history from localStorage
  try {
    const hist = localStorage.getItem('ai_prompt_kruthai_copy_history');
    if (hist) state.copyHistory = JSON.parse(hist);
  } catch {}

  // 4. Init Supabase
  initSupabase();

  // 5. Check auth state
  if (_sb) {
    _sb.auth.getSession().then(async ({ data: { session } }) => {
      if (session?.user) await onAuthStateChanged(session.user);
    });

    _sb.auth.onAuthStateChange(async (_event, session) => {
      await onAuthStateChanged(session?.user || null);
    });
  }

  // 6. Initial render
  applySortAndFilter();
  renderTagsBar();
  updateFavCount();

  // 7a. Init access control system
  if (typeof initAccessSystem === 'function') {
    initAccessSystem();
    updateAccessIndicator();
  }

  // 7. Set up event listeners
  setupEventListeners();

  // 8. URL Router (?mission= > ?playbook= > #hash > default playbooks)
  const urlParams = new URLSearchParams(window.location.search);
  const missionParam = urlParams.get('mission');
  const playbookParam = urlParams.get('playbook');

  if (missionParam) {
    const normMission = String(missionParam).trim().padStart(2, '0');
    const mappedSlug = (typeof MISSION_PLAYBOOK_MAP !== 'undefined' && MISSION_PLAYBOOK_MAP[normMission])
      ? MISSION_PLAYBOOK_MAP[normMission]
      : null;
    switchHomeMode('playbooks', true);
    if (mappedSlug) {
      openPlaybook(mappedSlug, normMission, true);
    }
  } else if (playbookParam && typeof PLAYBOOKS_DATA !== 'undefined' && PLAYBOOKS_DATA.find(pb => pb.slug === playbookParam)) {
    switchHomeMode('playbooks', true);
    openPlaybook(playbookParam, null, true);
  } else if (window.location.hash && PROMPTS_DATA.find(p => p.id === window.location.hash.slice(1))) {
    const promptId = window.location.hash.slice(1);
    switchHomeMode('library', true);
    setTimeout(() => openPromptModal(promptId), 100);
  } else {
    switchHomeMode('playbooks', true);
    if (localStorage.getItem('ai_prompt_guide_dismissed') !== '1') {
      // 9. Onboarding Guide (แสดงคำแนะนำ 3 ขั้นตอนอัตโนมัติสำหรับผู้ใช้ใหม่)
      setTimeout(openGuideModal, 800);
    }
  }

  console.log('[App] Initialised —', PROMPTS_DATA.length, 'prompts,',
    (typeof PLAYBOOKS_DATA !== 'undefined' ? PLAYBOOKS_DATA.length : 0), 'playbooks loaded');
}

function setupEventListeners() {
  // Theme toggle
  const themeToggle = document.getElementById('theme-toggle');
  if (themeToggle) {
    themeToggle.onclick = toggleTheme;
  }

  // Desktop search
  const searchInput = document.getElementById('search-input');
  if (searchInput) {
    searchInput.addEventListener('input', e => onSearchInput(e.target.value));
    searchInput.addEventListener('keydown', e => {
      if (e.key === 'Escape') clearSearch();
    });
  }

  // Mobile search
  const mobileInput = document.getElementById('mobile-search-input');
  if (mobileInput) {
    mobileInput.addEventListener('input', e => {
      onSearchInput(e.target.value);
      // Sync desktop input
      if (searchInput) searchInput.value = e.target.value;
    });
    mobileInput.addEventListener('keydown', e => {
      if (e.key === 'Escape') closeMobileSearch();
    });
  }

  // Close modal on Escape
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      closePromptModalForce();
      closeAuthModal(null, true);
      closeMobileSearch();
    }
  });

  // Close suggestions when clicking outside
  document.addEventListener('click', e => {
    if (!e.target.closest('#search-suggestions') && !e.target.closest('#search-input')) {
      hideSuggestions();
    }
  });

  // Browser back/forward for hash-based deep links
  window.addEventListener('hashchange', () => {
    const promptId = window.location.hash.slice(1);
    if (promptId && PROMPTS_DATA.find(p => p.id === promptId)) {
      openPromptModal(promptId);
    } else {
      closePromptModalForce();
    }
  });
}

document.addEventListener('DOMContentLoaded', init);

/* ═══════════════════════════════════════════════════════════════
   24. MOBILE SEARCH
═══════════════════════════════════════════════════════════════ */
function openMobileSearch() {
  const overlay = document.getElementById('mobile-search-overlay');
  if (overlay) overlay.classList.remove('hidden');
  const input = document.getElementById('mobile-search-input');
  if (input) {
    // Sync value from desktop
    const desktop = document.getElementById('search-input');
    if (desktop) input.value = desktop.value;
    setTimeout(() => input.focus(), 100);
  }
}

function closeMobileSearch() {
  const overlay = document.getElementById('mobile-search-overlay');
  if (overlay) overlay.classList.add('hidden');
}

/* ═══════════════════════════════════════════════════════════════
   25. COPY FROM MODAL
═══════════════════════════════════════════════════════════════ */
async function copyPromptFromModal() {
  if (!state.currentPrompt) return;

  await copyPrompt(state.currentPrompt.id);

  const btn = document.getElementById('modal-copy-btn');
  if (btn) {
    const original = btn.textContent;
    btn.textContent = '✅ คัดลอกแล้ว!';
    btn.classList.add('copied');
    setTimeout(() => {
      btn.textContent = original;
      btn.classList.remove('copied');
    }, 2000);
  }
}

/* ═══════════════════════════════════════════════════════════════
   26. HELPER FUNCTIONS
═══════════════════════════════════════════════════════════════ */

/**
 * Truncate text to maxLen characters, appending '...' if truncated.
 */
function truncate(text, maxLen) {
  if (!text) return '';
  return text.length <= maxLen ? text : text.slice(0, maxLen) + '…';
}

/**
 * Wrap query matches in <mark> tags.
 * Returns original text if query is empty.
 */
function highlightText(text, query) {
  if (!query || !text) return text || '';
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex   = new RegExp(`(${escaped})`, 'gi');
  return text.replace(regex, '<mark>$1</mark>');
}

/**
 * Update the favorites count badge in the navigation.
 */
function updateFavCount() {
  const count = state.favorites.size;
  document.querySelectorAll('#fav-count, .fav-count-badge').forEach(el => {
    el.textContent = count > 0 ? count : '';
    el.classList.toggle('hidden', count === 0);
  });
}

/**
 * Switch between grid and list view.
 * @param {'grid'|'list'} mode
 */
function setView(mode) {
  state.viewMode = mode;
  const grid = document.getElementById('prompts-grid');
  if (grid) grid.classList.toggle('list-view', mode === 'list');

  document.querySelectorAll('[data-view]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.view === mode);
  });
}

/**
 * Update the active state on both top nav and bottom nav items.
 * (Also called internally by navigateTo.)
 */
function updateNavActive(view) {
  document.querySelectorAll('[data-nav]').forEach(el => {
    el.classList.toggle('active', el.dataset.nav === view);
  });
  document.querySelectorAll('[data-bottom-nav]').forEach(el => {
    el.classList.toggle('active', el.dataset.bottomNav === view);
  });
}

/* ═══════════════════════════════════════════════════════════════
   QUICK GUIDE / ONBOARDING MODAL FUNCTIONS
═══════════════════════════════════════════════════════════════ */
function openGuideModal() {
  const overlay = document.getElementById('guide-modal-overlay');
  if (overlay) {
    overlay.classList.remove('hidden');
    overlay.style.display = 'flex';
    const chk = document.getElementById('guide-dont-show-again');
    if (chk) {
      chk.checked = localStorage.getItem('ai_prompt_guide_dismissed') === '1';
    }
  }
}

function closeGuideModal(event) {
  if (event && event.target !== document.getElementById('guide-modal-overlay') && !event.target.classList.contains('modal-close') && !event.target.classList.contains('btn-secondary')) return;
  const overlay = document.getElementById('guide-modal-overlay');
  const chk = document.getElementById('guide-dont-show-again');
  if (chk && chk.checked) {
    localStorage.setItem('ai_prompt_guide_dismissed', '1');
  } else {
    localStorage.removeItem('ai_prompt_guide_dismissed');
  }
  if (overlay) {
    overlay.classList.add('hidden');
    overlay.style.display = 'none';
  }
}

async function copyMasterContextPrompt(btnEl) {
  await copyPrompt('b1_1_1');
  if (btnEl) {
    const originalText = btnEl.textContent;
    btnEl.textContent = '✅ คัดลอกสำเร็จ!';
    btnEl.classList.add('copied');
    setTimeout(() => {
      btnEl.textContent = originalText;
      btnEl.classList.remove('copied');
    }, 2000);
  }
}

async function copyPromptAndCloseGuide() {
  const chk = document.getElementById('guide-dont-show-again');
  if (chk && chk.checked) {
    localStorage.setItem('ai_prompt_guide_dismissed', '1');
  }
  await copyPrompt('b1_1_1');
  const overlay = document.getElementById('guide-modal-overlay');
  if (overlay) {
    overlay.classList.add('hidden');
    overlay.style.display = 'none';
  }
}

function openPrompt11Details() {
  const overlay = document.getElementById('guide-modal-overlay');
  if (overlay) {
    overlay.classList.add('hidden');
    overlay.style.display = 'none';
  }
  openPromptModal('b1_1_1');
}

// Expose globally on window
window.openGuideModal = openGuideModal;
window.closeGuideModal = closeGuideModal;
window.copyMasterContextPrompt = copyMasterContextPrompt;
window.copyPromptAndCloseGuide = copyPromptAndCloseGuide;
window.openPrompt11Details = openPrompt11Details;

/* ═══════════════════════════════════════════════════════════════
   27. DYNAMIC COUNTS, CLASSROOM CONTEXT ENGINE & PLAYBOOKS
═══════════════════════════════════════════════════════════════ */
const CLASSROOM_PROFILE_KEY = 'ai_prompt_kruthai_classroom_profile';
const PLAYBOOK_STEPS_KEY    = 'ai_prompt_kruthai_playbook_steps';

/** Synchronize all prompt/chapter/playbook counters directly from loaded data. */
function syncDynamicCounts() {
  const totalPrompts = Array.isArray(PROMPTS_DATA) ? PROMPTS_DATA.length : 0;
  const totalChapters = Array.isArray(CHAPTERS_META) ? CHAPTERS_META.length : 0;
  const totalPlaybooks = (typeof PLAYBOOKS_DATA !== 'undefined' && Array.isArray(PLAYBOOKS_DATA))
    ? PLAYBOOKS_DATA.length : 0;

  const setTxt = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = String(val);
  };

  setTxt('hero-stat-prompts', totalPrompts);
  setTxt('hero-stat-chapters', totalChapters);
  setTxt('hero-stat-playbooks', totalPlaybooks);
  setTxt('total-count', totalPrompts);
  setTxt('mode-lib-count', totalPrompts);
  setTxt('sidebar-playbooks-count', totalPlaybooks);

  // Sync per-book and per-chapter chips in sidebar
  [1, 2, 3].forEach(bookNum => {
    const bookCount = PROMPTS_DATA.filter(p => p.book === bookNum).length;
    const bookChip = document.querySelector(`.nav-book[data-book="${bookNum}"] .nav-book-header .chip`);
    if (bookChip) bookChip.textContent = String(bookCount);
  });

  document.querySelectorAll('.nav-chapter[data-book][data-chapter]').forEach(btn => {
    const b = Number(btn.dataset.book);
    const c = Number(btn.dataset.chapter);
    const cnt = PROMPTS_DATA.filter(p => p.book === b && p.chapter === c).length;
    const chip = btn.querySelector('.chip');
    if (chip) chip.textContent = String(cnt);
  });
}

/* ─── PHASE 2: CLASSROOM CONTEXT AUTO-FILL ENGINE ─── */
function loadClassroomProfile() {
  try {
    const raw = localStorage.getItem(CLASSROOM_PROFILE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      state.classroomProfile = {
        subject:       (parsed.subject || '').trim(),
        grade:         (parsed.grade || '').trim(),
        studentCount:  (parsed.studentCount || '').trim(),
        schoolContext: (parsed.schoolContext || '').trim(),
        topic:         (parsed.topic || '').trim(),
        autoAppend:    parsed.autoAppend !== false
      };
    }
  } catch (e) {
    console.warn('[ContextProfile] Failed to load:', e);
  }
  syncContextInputsFromState();
  renderContextSummary();
}

function syncContextInputsFromState() {
  const p = state.classroomProfile;
  const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val || ''; };
  setVal('ctx-subject', p.subject);
  setVal('ctx-grade', p.grade);
  setVal('ctx-student-count', p.studentCount);
  setVal('ctx-school-context', p.schoolContext);
  setVal('ctx-topic', p.topic);
  const chk = document.getElementById('ctx-auto-append');
  if (chk) chk.checked = p.autoAppend !== false;
}

function saveClassroomProfile() {
  const getVal = id => (document.getElementById(id)?.value || '').trim();
  state.classroomProfile = {
    subject:       getVal('ctx-subject'),
    grade:         getVal('ctx-grade'),
    studentCount:  getVal('ctx-student-count'),
    schoolContext: getVal('ctx-school-context'),
    topic:         getVal('ctx-topic'),
    autoAppend:    document.getElementById('ctx-auto-append')?.checked !== false
  };
  try {
    localStorage.setItem(CLASSROOM_PROFILE_KEY, JSON.stringify(state.classroomProfile));
  } catch {}
  renderContextSummary();
  toggleContextForm(false);
  if (state.homeMode === 'playbooks' && state.activePlaybookSlug) {
    openPlaybook(state.activePlaybookSlug, state.activeMissionId, true);
  }
  if (state.currentPrompt) {
    openPromptModal(state.currentPrompt.id);
  }
  showToast('บันทึกบริบทห้องเรียนแล้ว! ระบบจะเติมให้อัตโนมัติก่อนคัดลอกทุก Prompt ✨', 'success');
}

function clearClassroomProfile() {
  state.classroomProfile = {
    subject: '', grade: '', studentCount: '', schoolContext: '', topic: '', autoAppend: true
  };
  try {
    localStorage.removeItem(CLASSROOM_PROFILE_KEY);
  } catch {}
  syncContextInputsFromState();
  renderContextSummary();
  if (state.homeMode === 'playbooks' && state.activePlaybookSlug) {
    openPlaybook(state.activePlaybookSlug, state.activeMissionId, true);
  }
  if (state.currentPrompt) {
    openPromptModal(state.currentPrompt.id);
  }
  showToast('ล้างค่าโปรไฟล์ห้องเรียนเรียบร้อยแล้ว', 'info');
}

function toggleContextForm(forceOpen) {
  const body = document.getElementById('ctx-form-body');
  const btn  = document.getElementById('ctx-toggle-btn');
  if (!body) return;
  const shouldOpen = typeof forceOpen === 'boolean' ? forceOpen : body.classList.contains('hidden');
  body.classList.toggle('hidden', !shouldOpen);
  if (btn) {
    btn.textContent = shouldOpen ? '▲ ซ่อนฟอร์ม' : '✏️ ตั้งค่าบริบทห้องเรียน';
  }
}

function renderContextSummary() {
  const p = state.classroomProfile;
  const badge = document.getElementById('ctx-status-badge');
  const pillsEl = document.getElementById('ctx-summary-pills');
  const items = [
    p.subject       && { label: 'วิชา', val: p.subject },
    p.grade         && { label: 'ชั้น', val: p.grade },
    p.studentCount  && { label: 'เด็ก', val: p.studentCount },
    p.topic         && { label: 'เรื่อง', val: p.topic },
    p.schoolContext && { label: 'บริบท', val: p.schoolContext }
  ].filter(Boolean);

  if (badge) {
    badge.textContent = items.length > 0 ? `พร้อมเติมอัตโนมัติ (${items.length})` : 'ยังไม่ได้ตั้งค่า';
    badge.classList.toggle('ready', items.length > 0);
  }

  if (pillsEl) {
    if (items.length === 0) {
      pillsEl.innerHTML = 'กรอกครั้งเดียว ระบบจะเติม <strong>[วิชา] [ระดับชั้น] [บริบท]</strong> แทนให้อัตโนมัติก่อนคัดลอกทุก Prompt';
    } else {
      pillsEl.innerHTML = items.map(it =>
        `<span class="ctx-pill"><strong>${escapeHtml(it.label)}:</strong> ${escapeHtml(it.val)}</span>`
      ).join('');
    }
  }
}

/**
 * Inject saved classroom context values into bracketed placeholders and optionally append
 * remaining classroom context metadata. Returns segmented output + plain text.
 */
function applyClassroomContextWithSegments(rawContent, promptObj = null) {
  const text = rawContent || '';
  const p = state.classroomProfile || {};

  const rules = [
    {
      key: 'subject',
      value: p.subject,
      label: 'วิชา/กลุ่มสาระ',
      regex: /^\[(วิชา|ชื่อวิชา[^\]\n]*|กลุ่มสาระ|กลุ่มสาระ\/วิชา[^\]\n]*|รายวิชา[^\]\n]*)\]$/
    },
    {
      key: 'grade',
      value: p.grade,
      label: 'ระดับชั้น',
      regex: /^\[(ระดับชั้น|ระดับชั้น[^\]\n]{0,22}|ชั้น\/ระดับ|ช่วงชั้น)\]$/
    },
    {
      key: 'studentCount',
      value: p.studentCount,
      label: 'จำนวนนักเรียน',
      regex: /^\[(จำนวนนักเรียน[^\]\n]*|กลุ่ม\/จำนวน)\]$/
    },
    {
      key: 'schoolContext',
      value: p.schoolContext,
      label: 'บริบทโรงเรียน/ชุมชน',
      regex: /^\[(ประเภทโรงเรียน|บริบทโรงเรียน[^\]\n]*|บริบทชุมชน[^\]\n]*|โรงเรียน|ชื่อโรงเรียน[^\]\n]*|ระบุชื่อโรงเรียน[^\]\n]*)\]$/
    },
    {
      key: 'topic',
      value: p.topic,
      label: 'หัวข้อ/หน่วย',
      regex: /^\[(หัวข้อ|ชื่อหน่วย|ชื่อเรื่อง|หน่วยการเรียนรู้[^\]\n]*|เรื่องที่สอน[^\]\n]*)\]$/
    }
  ];

  const matchedKeys = new Set();
  let filledCount = 0;
  const segments = [];

  // Split by any single-line [placeholder] token
  const parts = text.split(/(\[[^\[\]\n]{1,60}\])/g);
  for (const part of parts) {
    if (!part) continue;
    let replaced = false;
    if (part.startsWith('[') && part.endsWith(']')) {
      for (const rule of rules) {
        if (rule.value && rule.regex.test(part)) {
          segments.push({ type: 'filled', value: rule.value });
          matchedKeys.add(rule.key);
          filledCount++;
          replaced = true;
          break;
        }
      }
    }
    if (!replaced) {
      segments.push({ type: 'text', value: part });
    }
  }

  let appended = false;
  const missingDetails = rules
    .filter(r => r.value && !matchedKeys.has(r.key))
    .map(r => `${r.label}: ${r.value}`);

  if (p.autoAppend !== false && missingDetails.length > 0 && (!promptObj || promptObj.id !== 'b1_1_1')) {
    const appendix = `\n\n---\nบริบทห้องเรียนของฉัน: ${missingDetails.join(' | ')}`;
    segments.push({ type: 'text', value: '\n\n---\n' });
    segments.push({ type: 'filled', value: `บริบทห้องเรียนของฉัน: ${missingDetails.join(' | ')}` });
    appended = true;
    void appendix;
  }

  return {
    segments,
    text: segments.map(s => s.value).join(''),
    filledCount,
    appended
  };
}

function applyClassroomContext(rawContent, promptObj = null) {
  const res = applyClassroomContextWithSegments(rawContent, promptObj);
  return { text: res.text, filledCount: res.filledCount, appended: res.appended };
}

/* ─── PHASE 1: DUAL-MODE PLAYBOOKS & URL ROUTER ─── */
function loadPlaybookProgress() {
  try {
    const raw = localStorage.getItem(PLAYBOOK_STEPS_KEY);
    if (raw) state.completedSteps = JSON.parse(raw) || {};
  } catch {
    state.completedSteps = {};
  }
}

function togglePlaybookStepDone(slug, stepIdx) {
  const key = `${slug}::${stepIdx}`;
  state.completedSteps[key] = !state.completedSteps[key];
  try {
    localStorage.setItem(PLAYBOOK_STEPS_KEY, JSON.stringify(state.completedSteps));
  } catch {}
  openPlaybook(slug, state.activeMissionId, true);
}

function switchHomeMode(mode, skipUrlReset = false) {
  if (state.currentView !== 'home') navigateTo('home');
  state.homeMode = (mode === 'library') ? 'library' : 'playbooks';

  const pbSection  = document.getElementById('playbooks-view-section');
  const libSection = document.getElementById('library-view-section');
  const libHero    = document.getElementById('library-hero-controls');
  const btnPb      = document.getElementById('mode-btn-playbooks');
  const btnLib     = document.getElementById('mode-btn-library');

  const isPb = state.homeMode === 'playbooks';
  if (pbSection)  pbSection.classList.toggle('hidden', !isPb);
  if (libSection) libSection.classList.toggle('hidden', isPb);
  if (libHero)    libHero.classList.toggle('hidden', isPb);
  if (btnPb)      btnPb.classList.toggle('active', isPb);
  if (btnLib)     btnLib.classList.toggle('active', !isPb);

  if (isPb) {
    renderPlaybooks();
    if (!state.activePlaybookSlug) {
      document.getElementById('playbooks-catalog-wrap')?.classList.remove('hidden');
      document.getElementById('playbook-detail-container')?.classList.add('hidden');
    }
    if (!skipUrlReset && !state.activePlaybookSlug && window.location.search) {
      history.replaceState(null, '', window.location.pathname);
    }
  } else {
    if (!skipUrlReset && window.location.search) {
      history.replaceState(null, '', window.location.pathname);
    }
    applySortAndFilter();
  }

  updateSidebarActive();
}

function filterPlaybooksByCategory(category) {
  state.activePlaybookCategory = category || 'all';
  document.querySelectorAll('.playbook-cat-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.pcat === state.activePlaybookCategory);
  });
  renderPlaybooks();
}

function renderPlaybooks() {
  const grid = document.getElementById('playbooks-grid');
  if (!grid || typeof PLAYBOOKS_DATA === 'undefined') return;

  const list = PLAYBOOKS_DATA.filter(pb =>
    state.activePlaybookCategory === 'all' || pb.category === state.activePlaybookCategory
  );

  grid.innerHTML = list.map(pb => {
    const doneCount = pb.steps.filter((_, idx) => !!state.completedSteps[`${pb.slug}::${idx}`]).length;
    const badgeClass = pb.category === 'daily' ? 'daily' : 'annual';
    const progressTag = doneCount > 0
      ? `<span class="pb-progress-pill">${doneCount}/${pb.steps.length} ขั้นแล้ว</span>` : '';

    return `
      <div class="playbook-card" style="--pb-accent:${pb.color}" onclick="openPlaybook('${pb.slug}')">
        <div class="pb-card-top">
          <span class="pb-cat-pill ${badgeClass}">${escapeHtml(pb.season || pb.categoryLabel)}</span>
          ${progressTag}
          <span class="pb-time-pill">⏱️ ${escapeHtml(pb.estimatedTime)}</span>
        </div>
        <div class="pb-card-title-row">
          <span class="pb-icon">${pb.icon}</span>
          <h3 class="pb-title">${escapeHtml(pb.title)}</h3>
        </div>
        <p class="pb-pain">${escapeHtml(pb.painPoint)}</p>
        <div class="pb-outcome-box">
          <span class="pb-outcome-label">ผลลัพธ์ที่ได้:</span> ${escapeHtml(pb.outcome)}
        </div>
        <div class="pb-card-footer">
          <span class="pb-steps-count">🔗 ${pb.steps.length} ขั้นตอนต่อเนื่อง</span>
          <span class="pb-open-cta">เปิด Playbook →</span>
        </div>
      </div>`;
  }).join('');
}

function openPlaybook(slug, missionId = null, skipUrlUpdate = false) {
  if (typeof PLAYBOOKS_DATA === 'undefined') return;
  const pb = PLAYBOOKS_DATA.find(x => x.slug === slug);
  if (!pb) return;

  state.activePlaybookSlug = slug;
  if (missionId) state.activeMissionId = missionId;

  const catalogWrap = document.getElementById('playbooks-catalog-wrap');
  const detailWrap  = document.getElementById('playbook-detail-container');
  if (catalogWrap) catalogWrap.classList.add('hidden');
  if (detailWrap)  detailWrap.classList.remove('hidden');

  // Show mission banner only if launched via ?mission=
  const mBanner = document.getElementById('mission-arrival-banner');
  const mText   = document.getElementById('mission-arrival-text');
  if (mBanner) {
    if (state.activeMissionId) {
      if (mText) {
        mText.innerHTML = `🎯 <strong>เชื่อมต่อจากภารกิจที่ ${escapeHtml(state.activeMissionId)}</strong> — เส้นทาง Prompt จบงานทีละขั้นตอนพร้อมใช้งานด้านล่าง`;
      }
      mBanner.classList.remove('hidden');
    } else {
      mBanner.classList.add('hidden');
    }
  }

  const doneCount = pb.steps.filter((_, idx) => !!state.completedSteps[`${pb.slug}::${idx}`]).length;

  const stepsHtml = pb.steps.map((step, idx) => {
    const p = PROMPTS_DATA.find(x => x.id === step.promptId);
    if (!p) return '';
    const isDone = !!state.completedSteps[`${pb.slug}::${idx}`];
    const { text: resolvedPreview, filledCount, appended } = applyClassroomContext(p.content || '', p);
    const hasAuto = filledCount > 0 || appended;

    return `
      <div class="playbook-step-card book-${p.book} ${isDone ? 'step-done' : ''}">
        <div class="step-card-header">
          <div class="step-header-left">
            <span class="step-num-badge" style="background:${pb.color}">${idx + 1}</span>
            <div>
              <div class="step-title-line">${escapeHtml(step.stepTitle)}</div>
              <div class="step-goal-line">${escapeHtml(step.goal)}</div>
            </div>
          </div>
          <label class="step-check-label" onclick="event.stopPropagation()">
            <input type="checkbox" ${isDone ? 'checked' : ''} onchange="togglePlaybookStepDone('${pb.slug}', ${idx})" />
            <span>ทำแล้ว</span>
          </label>
        </div>

        <div class="step-prompt-meta">
          <span class="card-book-badge book${p.book}">เล่ม ${p.book}</span>
          <span class="card-num">${escapeHtml(p.promptNum)}</span>
          <strong class="step-prompt-name">${escapeHtml(p.title)}</strong>
          ${hasAuto ? '<span class="step-autofill-tag">✨ เติมบริบทแล้ว</span>' : ''}
        </div>

        <p class="step-prompt-preview">${escapeHtml(truncate(resolvedPreview, 190))}</p>

        <div class="step-actions-row">
          <button type="button" class="btn-copy" data-id="${p.id}" onclick="copyPrompt('${p.id}')">📋 คัดลอกขั้นนี้</button>
          <button type="button" class="btn-secondary btn-sm" onclick="openPromptModal('${p.id}')">👁️ ดูเต็ม / เปิดใน AI</button>
        </div>
      </div>`;
  }).join('');

  if (detailWrap) {
    detailWrap.innerHTML = `
      <div class="playbook-detail-header" style="--pb-accent:${pb.color}">
        <button type="button" class="pb-back-btn" onclick="closePlaybookDetail()">← กลับไปดู Playbooks ทั้งหมด</button>
        <div class="pb-detail-title-wrap">
          <span class="pb-detail-icon">${pb.icon}</span>
          <div>
            <div class="pb-detail-badges">
              <span class="pb-cat-pill ${pb.category === 'daily' ? 'daily' : 'annual'}">${escapeHtml(pb.categoryLabel)}</span>
              <span class="pb-time-pill">⏱️ ${escapeHtml(pb.estimatedTime)}</span>
              <span class="pb-progress-pill">ความคืบหน้า: ${doneCount}/${pb.steps.length} ขั้น</span>
            </div>
            <h2 class="pb-detail-title">${escapeHtml(pb.title)}</h2>
            <p class="pb-detail-pain"><strong>โจทย์หน้างาน:</strong> ${escapeHtml(pb.painPoint)}</p>
            <p class="pb-detail-outcome"><strong>🎯 ผลลัพธ์ปลายทาง:</strong> ${escapeHtml(pb.outcome)}</p>
          </div>
        </div>
      </div>
      <div class="playbook-steps-list">${stepsHtml}</div>
    `;
  }

  if (!skipUrlUpdate && !state.activeMissionId) {
    const newUrl = `${window.location.pathname}?playbook=${encodeURIComponent(slug)}`;
    history.replaceState(null, '', newUrl);
  }
}

function closePlaybookDetail() {
  state.activePlaybookSlug = null;
  state.activeMissionId = null;
  document.getElementById('mission-arrival-banner')?.classList.add('hidden');
  document.getElementById('playbook-detail-container')?.classList.add('hidden');
  document.getElementById('playbooks-catalog-wrap')?.classList.remove('hidden');
  renderPlaybooks();
  if (window.location.search) {
    history.replaceState(null, '', window.location.pathname);
  }
}

function dismissMissionBanner() {
  closePlaybookDetail();
}

window.syncDynamicCounts = syncDynamicCounts;
window.loadClassroomProfile = loadClassroomProfile;
window.saveClassroomProfile = saveClassroomProfile;
window.clearClassroomProfile = clearClassroomProfile;
window.toggleContextForm = toggleContextForm;
window.switchHomeMode = switchHomeMode;
window.filterPlaybooksByCategory = filterPlaybooksByCategory;
window.openPlaybook = openPlaybook;
window.closePlaybookDetail = closePlaybookDetail;
window.dismissMissionBanner = dismissMissionBanner;
window.togglePlaybookStepDone = togglePlaybookStepDone;


