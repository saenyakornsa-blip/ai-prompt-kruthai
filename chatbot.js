/**
 * AI Prompt ครูไทย — Chatbot Widget ("น้องครูพร้อม AI")
 * chatbot.js
 * 
 * Features:
 * 1. Floating Action Button (FAB) at bottom-right
 * 2. Modern Interactive Chat Window with Quick Suggestions
 * 3. Direct integration with Google Gemini Flash API (gemini-3.5-flash / gemini-3.8-flash / gemini-2.5-flash)
 * 4. Local Intelligent Fallback & Prompt Matcher (works 100% free even without API Key)
 * 5. Interactive Prompt Cards inside messages (Direct Copy & View Modal)
 * 6. API Key customization popup for personal keys
 */

'use strict';

const chatbotState = {
  isOpen: false,
  messages: [],
  isThinking: false,
  apiKey: '',
  storageKey: 'ai_kruthai_chatbot_history',
  apiKeyStorageKey: 'ai_kruthai_gemini_api_key',
  unreadCount: 0
};

/* ─────────────────────────────────────────────
   INITIALIZATION
───────────────────────────────────────────── */
function initChatbot() {
  if (typeof CHATBOT_CONFIG !== 'undefined' && CHATBOT_CONFIG.enabled === false) {
    return;
  }

  // Strict BYOK: load personal API key only from user's own browser localStorage
  try {
    const savedKey = localStorage.getItem(chatbotState.apiKeyStorageKey);
    chatbotState.apiKey = savedKey ? savedKey.trim() : '';
  } catch {
    chatbotState.apiKey = '';
  }

  // Load chat history or welcome message
  loadChatHistory();

  // Render widget DOM
  renderChatbotDOM();
  updateChatbotModePill();

  // Setup events
  setupChatbotEvents();
}

/* ─────────────────────────────────────────────
   CHAT HISTORY MANAGEMENT
───────────────────────────────────────────── */
function loadChatHistory() {
  try {
    const raw = localStorage.getItem(chatbotState.storageKey);
    if (raw) {
      chatbotState.messages = JSON.parse(raw);
    }
  } catch (e) {
    console.warn('[Chatbot] Failed to load history:', e);
  }

  if (!chatbotState.messages || chatbotState.messages.length === 0) {
    const botName = (typeof CHATBOT_CONFIG !== 'undefined' && CHATBOT_CONFIG.botName) || 'น้องครูพร้อม';
    const totalCount = (typeof PROMPTS_DATA !== 'undefined' && Array.isArray(PROMPTS_DATA)) ? PROMPTS_DATA.length : 340;
    const pbCount = (typeof PLAYBOOKS_DATA !== 'undefined' && Array.isArray(PLAYBOOKS_DATA)) ? PLAYBOOKS_DATA.length : 10;
    chatbotState.messages = [
      {
        sender: 'bot',
        text: `สวัสดีครับคุณครู! ผม **${botName}** ผู้ช่วยประจำคลัง AI Prompt ครูไทย 🎓✨\n\nตอนนี้เว็บมี **${pbCount} Playbooks งานครู** (แยกตามสถานการณ์ประจำวัน + ปฏิทินปีการศึกษา), **ระบบเติมบริบทห้องเรียนอัตโนมัติ (Auto-Fill)** และคลัง **${totalCount} Prompts** พร้อมใช้งานฟรีทันทีครับ!\n\nพิมพ์ปัญหาหน้างานที่เจอ (เช่น *"เด็กเก่ง-อ่อนต่างกันมาก"*, *"เตรียมร่องรอย สมศ."*, *"สรุป PLC"*) หรือกดหัวข้อแนะนำด้านล่างได้เลยครับ`,
        timestamp: new Date().toISOString(),
        playbooks: ['active-lesson-fast'],
        prompts: ['b1_1_1']
      }
    ];
    saveChatHistory();
  }
}

function saveChatHistory() {
  try {
    const trimmed = chatbotState.messages.slice(-30);
    localStorage.setItem(chatbotState.storageKey, JSON.stringify(trimmed));
  } catch (e) {
    console.warn('[Chatbot] Failed to save history:', e);
  }
}

function clearChatHistory() {
  if (confirm('คุณครูต้องการล้างประวัติการสนทนาทั้งหมดใช่หรือไม่?')) {
    localStorage.removeItem(chatbotState.storageKey);
    chatbotState.messages = [];
    loadChatHistory();
    renderChatMessages();
  }
}

/* ─────────────────────────────────────────────
   DOM CREATION & RENDERING
───────────────────────────────────────────── */
function renderChatbotDOM() {
  if (document.getElementById('chatbot-widget-container')) return;

  const botName = (typeof CHATBOT_CONFIG !== 'undefined' && CHATBOT_CONFIG.botName) || 'น้องครูพร้อม';
  const botSubtitle = (typeof CHATBOT_CONFIG !== 'undefined' && CHATBOT_CONFIG.botSubtitle) || 'ผู้ช่วย AI คลัง Prompt ครูไทย';
  const avatar = (typeof CHATBOT_CONFIG !== 'undefined' && CHATBOT_CONFIG.avatarEmoji) || '🤖';

  const container = document.createElement('div');
  container.id = 'chatbot-widget-container';
  container.className = 'chatbot-widget-container';

  container.innerHTML = `
    <!-- Floating Action Button (FAB) -->
    <button id="chatbot-fab" class="chatbot-fab" aria-label="เปิดผู้ช่วย AI น้องครูพร้อม" title="แชทกับน้องครูพร้อม AI">
      <span class="fab-avatar">${avatar}</span>
      <span class="fab-pulse"></span>
      <span id="chatbot-fab-badge" class="chatbot-fab-badge hidden">1</span>
    </button>

    <!-- Chatbot Window -->
    <div id="chatbot-window" class="chatbot-window hidden" role="dialog" aria-labelledby="chatbot-title">
      <!-- Header -->
      <div class="chatbot-header">
        <div class="chatbot-header-left">
          <div class="chatbot-avatar-wrap">
            <span class="chatbot-avatar">${avatar}</span>
            <span class="chatbot-status-dot online"></span>
          </div>
          <div class="chatbot-title-wrap">
            <div id="chatbot-title" class="chatbot-title">${botName} <span id="chatbot-mode-pill" class="ai-pill">Local AI</span></div>
            <div class="chatbot-subtitle">${botSubtitle}</div>
          </div>
        </div>
        <div class="chatbot-header-actions">
          <button id="chatbot-settings-btn" class="chatbot-action-btn" title="ตั้งค่า API Key ส่วนตัว (BYOK)">⚙️</button>
          <button id="chatbot-clear-btn" class="chatbot-action-btn" title="ล้างการสนทนา">🗑️</button>
          <button id="chatbot-close-btn" class="chatbot-action-btn close" title="ปิดหน้าต่างแชท">✕</button>
        </div>
      </div>

      <!-- Settings Dropdown / Panel (BYOK) -->
      <div id="chatbot-settings-panel" class="chatbot-settings-panel hidden">
        <div class="settings-panel-header">
          <strong>⚙️ ตั้งค่า Google AI Studio API Key (ทางเลือก)</strong>
          <button id="chatbot-settings-close" class="settings-panel-close">✕</button>
        </div>
        <p class="settings-hint">
          โหมด <strong>Local AI</strong> แนะนำ Playbooks และค้นหา Prompt ได้ฟรีทันที 100% หรือหากต้องการสนทนาตอบโต้อิสระสามารถใส่
          <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">Google AI Studio API Key (ขึ้นต้น AIzaSy...)</a>
          ของตนเองได้ (เก็บปลอดภัยเฉพาะในเบราว์เซอร์ของคุณเท่านั้น):
        </p>
        <div class="settings-input-row">
          <input type="password" id="chatbot-apikey-input" placeholder="AIzaSy..." value="${chatbotState.apiKey || ''}" autocomplete="off" />
          <button id="chatbot-apikey-save" class="btn-primary-sm">บันทึก</button>
          <button id="chatbot-apikey-clear" class="btn-secondary-sm" title="ลบคีย์และกลับไปใช้ Local AI">ลบคีย์</button>
        </div>
        <div class="settings-model-badge">โมเดลเมื่อใส่คีย์: <code>${(typeof CHATBOT_CONFIG !== 'undefined' && CHATBOT_CONFIG.model) || 'gemini-3.5-flash'}</code> · ไม่ใส่คีย์ใช้ Local AI ฟรี</div>
      </div>

      <!-- Messages Body -->
      <div id="chatbot-messages" class="chatbot-messages">
        <!-- Rendered dynamically -->
      </div>

      <!-- Quick Suggestion Chips -->
      <div id="chatbot-quick-chips" class="chatbot-quick-chips">
        <!-- Populated dynamically -->
      </div>

      <!-- Footer Input Area -->
      <div class="chatbot-footer">
        <textarea id="chatbot-input" class="chatbot-input" placeholder="พิมพ์คำถาม หรือปรึกษาการใช้ Prompt..." rows="1"></textarea>
        <button id="chatbot-send-btn" class="chatbot-send-btn" title="ส่งข้อความ" aria-label="ส่ง">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
            <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/>
          </svg>
        </button>
      </div>
    </div>
  `;

  document.body.appendChild(container);

  renderChatMessages();
  renderQuickChips();
}

/* ─────────────────────────────────────────────
   RENDER MESSAGES
───────────────────────────────────────────── */
function renderChatMessages() {
  const container = document.getElementById('chatbot-messages');
  if (!container) return;

  container.innerHTML = '';

  chatbotState.messages.forEach((msg, index) => {
    const isBot = msg.sender === 'bot';
    const row = document.createElement('div');
    row.className = `chat-msg-row ${isBot ? 'bot-row' : 'user-row'}`;

    let html = '';
    if (isBot) {
      html += `<div class="msg-avatar">🤖</div>`;
    }

    html += `<div class="msg-bubble ${isBot ? 'bot-bubble' : 'user-bubble'}">`;
    html += formatChatMessageText(msg.text);

    // If message includes recommended Playbooks
    if (msg.playbooks && msg.playbooks.length > 0 && typeof PLAYBOOKS_DATA !== 'undefined') {
      html += `<div class="msg-playbook-cards">`;
      msg.playbooks.forEach(slug => {
        const pb = PLAYBOOKS_DATA.find(x => x.slug === slug);
        if (pb) {
          html += `
            <div class="msg-playbook-card" style="--pb-accent:${pb.color}">
              <div class="mpb-top">
                <span class="mpb-icon">${pb.icon}</span>
                <span class="mpb-title">${escapeHtml(pb.title)}</span>
              </div>
              <div class="mpb-meta">
                <span>🔗 ${pb.steps.length} ขั้นตอน · ⏱️ ${escapeHtml(pb.estimatedTime)}</span>
                <button class="mpb-btn" onclick="openPlaybookFromChat('${pb.slug}')">🧭 เปิด Playbook</button>
              </div>
            </div>
          `;
        }
      });
      html += `</div>`;
    }

    // If message includes recommended prompt cards
    if (msg.prompts && msg.prompts.length > 0 && typeof PROMPTS_DATA !== 'undefined') {
      html += `<div class="msg-prompt-cards">`;
      msg.prompts.forEach(pId => {
        const p = PROMPTS_DATA.find(x => x.id === pId);
        if (p) {
          html += `
            <div class="msg-prompt-card book-${p.book}">
              <div class="mpc-top">
                <span class="mpc-badge book${p.book}">เล่ม ${p.book}</span>
                <span class="mpc-num">${p.promptNum}</span>
                <span class="mpc-title" title="${escapeHtml(p.title)}">${escapeHtml(p.title)}</span>
              </div>
              <div class="mpc-actions">
                <button class="mpc-btn view" onclick="openPromptModal('${p.id}')">🔍 ดูเนื้อหา</button>
                <button class="mpc-btn copy" onclick="copyPromptFromChat('${p.id}', this)">📋 คัดลอก</button>
              </div>
            </div>
          `;
        }
      });
      html += `</div>`;
    }

    html += `<div class="msg-time">${formatTime(msg.timestamp)}</div>`;
    html += `</div>`;

    row.innerHTML = html;
    container.appendChild(row);
  });

  if (chatbotState.isThinking) {
    const thinkingRow = document.createElement('div');
    thinkingRow.className = 'chat-msg-row bot-row thinking-row';
    thinkingRow.innerHTML = `
      <div class="msg-avatar">🤖</div>
      <div class="msg-bubble bot-bubble thinking-bubble">
        <span class="typing-dot"></span>
        <span class="typing-dot"></span>
        <span class="typing-dot"></span>
      </div>
    `;
    container.appendChild(thinkingRow);
  }

  setTimeout(() => {
    container.scrollTop = container.scrollHeight;
  }, 50);
}

function renderQuickChips() {
  const chipsContainer = document.getElementById('chatbot-quick-chips');
  if (!chipsContainer) return;

  const quickPrompts = (typeof CHATBOT_CONFIG !== 'undefined' && CHATBOT_CONFIG.quickPrompts) || [
    '💡 ออกแบบแผนการสอน Active Learning',
    '📝 ขอตัวอย่างข้อสอบคิดวิเคราะห์ (HOTS)',
    '📋 ช่วยร่างข้อตกลง วPA ด้านที่ 1',
    '🔬 แนะนำ Prompt ทำวิจัยในชั้นเรียน',
    '✨ ขอ Prompt Master Context ตั้งต้น'
  ];

  chipsContainer.innerHTML = '';
  quickPrompts.forEach(text => {
    const chip = document.createElement('button');
    chip.className = 'chatbot-chip';
    chip.textContent = text;
    chip.onclick = () => {
      sendChatMessage(text);
    };
    chipsContainer.appendChild(chip);
  });
}

/* ─────────────────────────────────────────────
   EVENTS & INTERACTIONS
───────────────────────────────────────────── */
function setupChatbotEvents() {
  const fab = document.getElementById('chatbot-fab');
  const win = document.getElementById('chatbot-window');
  const closeBtn = document.getElementById('chatbot-close-btn');
  const clearBtn = document.getElementById('chatbot-clear-btn');
  const settingsBtn = document.getElementById('chatbot-settings-btn');
  const settingsPanel = document.getElementById('chatbot-settings-panel');
  const settingsClose = document.getElementById('chatbot-settings-close');
  const apiKeySave = document.getElementById('chatbot-apikey-save');
  const apiKeyClear = document.getElementById('chatbot-apikey-clear');
  const input = document.getElementById('chatbot-input');
  const sendBtn = document.getElementById('chatbot-send-btn');

  fab?.addEventListener('click', toggleChatbot);
  closeBtn?.addEventListener('click', () => toggleChatbot(false));

  clearBtn?.addEventListener('click', clearChatHistory);

  settingsBtn?.addEventListener('click', () => {
    settingsPanel?.classList.toggle('hidden');
  });
  settingsClose?.addEventListener('click', () => {
    settingsPanel?.classList.add('hidden');
  });

  apiKeySave?.addEventListener('click', () => {
    const keyVal = (document.getElementById('chatbot-apikey-input')?.value || '').trim();
    if (keyVal && keyVal.startsWith('AQ.')) {
      if (typeof showToast === 'function') {
        showToast('คีย์ AQ. เป็นของ Vertex AI ซึ่งใช้กับ Google AI Studio Endpoint ไม่ได้ครับ (กรุณาใช้คีย์ที่ขึ้นต้นด้วย AIzaSy...)', 'info');
      }
      return;
    }
    chatbotState.apiKey = keyVal;
    if (keyVal) {
      localStorage.setItem(chatbotState.apiKeyStorageKey, keyVal);
      if (typeof showToast === 'function') showToast('บันทึก Google AI Studio API Key ส่วนตัวแล้ว!', 'success');
    } else {
      localStorage.removeItem(chatbotState.apiKeyStorageKey);
      if (typeof showToast === 'function') showToast('เปลี่ยนเป็นโหมด Local AI ฟรีเรียบร้อยแล้ว', 'info');
    }
    updateChatbotModePill();
    settingsPanel?.classList.add('hidden');
  });

  apiKeyClear?.addEventListener('click', () => {
    const keyInput = document.getElementById('chatbot-apikey-input');
    if (keyInput) keyInput.value = '';
    chatbotState.apiKey = '';
    localStorage.removeItem(chatbotState.apiKeyStorageKey);
    updateChatbotModePill();
    if (typeof showToast === 'function') showToast('ลบ API Key แล้ว กลับมาใช้โหมด Local AI ฟรี', 'info');
    settingsPanel?.classList.add('hidden');
  });

  sendBtn?.addEventListener('click', () => {
    const text = input.value.trim();
    if (text) {
      sendChatMessage(text);
      input.value = '';
      adjustTextareaHeight(input);
    }
  });

  input?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const text = input.value.trim();
      if (text) {
        sendChatMessage(text);
        input.value = '';
        adjustTextareaHeight(input);
      }
    }
  });

  input?.addEventListener('input', () => {
    adjustTextareaHeight(input);
  });
}

function toggleChatbot(forceState) {
  const win = document.getElementById('chatbot-window');
  const fabBadge = document.getElementById('chatbot-fab-badge');
  if (!win) return;

  const nextState = typeof forceState === 'boolean' ? forceState : !chatbotState.isOpen;
  chatbotState.isOpen = nextState;

  if (nextState) {
    win.classList.remove('hidden');
    chatbotState.unreadCount = 0;
    if (fabBadge) fabBadge.classList.add('hidden');
    setTimeout(() => {
      document.getElementById('chatbot-input')?.focus();
      const container = document.getElementById('chatbot-messages');
      if (container) container.scrollTop = container.scrollHeight;
    }, 100);
  } else {
    win.classList.add('hidden');
  }
}

function adjustTextareaHeight(el) {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 120) + 'px';
}

/* ─────────────────────────────────────────────
   SEND & PROCESS MESSAGE
───────────────────────────────────────────── */
async function sendChatMessage(userText) {
  if (!userText || chatbotState.isThinking) return;

  chatbotState.messages.push({
    sender: 'user',
    text: userText,
    timestamp: new Date().toISOString()
  });

  chatbotState.isThinking = true;
  renderChatMessages();

  try {
    let botResponse = null;

    if (chatbotState.apiKey) {
      try {
        botResponse = await callGeminiAPI(userText);
      } catch (apiErr) {
        console.warn('[Chatbot] Gemini API call failed, falling back to local engine:', apiErr);
        botResponse = processLocalAssistant(userText, true);
      }
    } else {
      await new Promise(r => setTimeout(r, 500));
      botResponse = processLocalAssistant(userText, false);
    }

    chatbotState.messages.push({
      sender: 'bot',
      text: botResponse.text,
      playbooks: botResponse.playbooks || [],
      prompts: botResponse.prompts || [],
      timestamp: new Date().toISOString()
    });

  } catch (err) {
    console.error('[Chatbot] Processing error:', err);
    chatbotState.messages.push({
      sender: 'bot',
      text: 'ขออภัยครับ เกิดข้อผิดพลาดในการประมวลผล คุณครูสามารถลองพิมพ์ใหม่อีกครั้ง หรือเลือกใช้เมนูค้นหาของเว็บได้เลยครับ',
      timestamp: new Date().toISOString()
    });
  } finally {
    chatbotState.isThinking = false;
    saveChatHistory();
    renderChatMessages();
  }
}

/* ─────────────────────────────────────────────
   GEMINI FLASH API INTEGRATION (BYOK)
───────────────────────────────────────────── */
async function callGeminiAPI(userPrompt) {
  const model = (typeof CHATBOT_CONFIG !== 'undefined' && CHATBOT_CONFIG.model) || 'gemini-3.5-flash';
  const apiKey = chatbotState.apiKey;
  const totalCount = (typeof PROMPTS_DATA !== 'undefined' && Array.isArray(PROMPTS_DATA)) ? PROMPTS_DATA.length : 340;
  const playbooksSummary = (typeof PLAYBOOKS_DATA !== 'undefined' && Array.isArray(PLAYBOOKS_DATA))
    ? PLAYBOOKS_DATA.map(pb => `- ${pb.slug}: ${pb.title} (${pb.category === 'daily' ? 'ประจำวัน' : 'ปีการศึกษา'})`).join('\n')
    : '';

  const systemInstruction = `
คุณคือ "น้องครูพร้อม" ผู้ช่วย AI ประจำเว็บไซต์ "คลัง AI Prompt ครูไทย" (ai-prompt-kruthai)
บทบาทของคุณคือให้คำปรึกษา คำแนะนำ และช่วยเหลือคุณครูไทยในการประยุกต์ใช้ AI ในการจัดการเรียนการสอนและงานครู

ข้อมูลโครงสร้างเว็บไซต์ปัจจุบัน (${totalCount} Prompts + 10 Playbooks + ระบบโปรไฟล์ห้องเรียน Auto-Fill):
- เล่ม 1: AI Prompt ครูไทย: ลดงานสอน (แผนจัดการเรียนรู้ 5E/GPAS/PBL, สื่อใบงาน, Active Learning, Role-Play, สื่อดิจิทัล)
- เล่ม 2: AI Prompt วัดผลผู้เรียน (Bloom's Taxonomy, ข้อสอบ HOTS/คู่ขนาน, Rubric, วิเคราะห์คะแนน/Feedback, ซ่อมเสริม)
- เล่ม 3: AI Prompt งานเอกสารครู (หนังสือราชการ, รายงานโครงการ 1 หน้า, วิจัย CAR, วPA, SAR, Portfolio & PLC, บทที่ 7 ระบบประกันคุณภาพและการนิเทศ QA & สมศ.)
- เว็บมีแถบ "โปรไฟล์ห้องเรียนของฉัน" ให้ครูกรอกวิชา/ระดับชั้น/บริบทครั้งเดียวแล้วเติมแทนช่อง [...] ให้อัตโนมัติ

รายการ 10 Playbooks งานครูครบวงจร (แนะนำเมื่อครูถามเป็นสถานการณ์):
${playbooksSummary}

คำแนะนำในการตอบ:
1. ตอบด้วยภาษาไทยที่สุภาพ เป็นกันเอง มีมารยาท ให้เกียรติครู และเข้าใจบริบทการศึกษาไทย
2. หากโจทย์ของครูตรงกับ Playbook ให้ระบุแท็ก [PLAYBOOK:slug] เช่น [PLAYBOOK:differentiated-classroom] เพื่อให้ระบบแสดงปุ่มเปิด Playbook ทันที
3. หากคำถามเกี่ยวข้องกับ Prompt รายใบ ให้ระบุรหัสในรูปแบบ [PROMPT:รหัส] เช่น [PROMPT:b1_1_1] หรือ [PROMPT:b3_7_1] เพื่อให้ระบบแสดงการ์ด Prompt ให้กดคัดลอกได้ทันที
4. กระชับ ชัดเจน และจัดรูปแบบด้วยหัวข้อย่อยให้อ่านง่าย
`;

  const contents = [];
  const recentMsgs = chatbotState.messages.slice(-6);

  recentMsgs.forEach(m => {
    contents.push({
      role: m.sender === 'user' ? 'user' : 'model',
      parts: [{ text: m.text }]
    });
  });

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  const payload = {
    contents: contents,
    systemInstruction: {
      parts: [{ text: systemInstruction }]
    },
    generationConfig: {
      temperature: 0.7,
      maxOutputTokens: 1024
    }
  };

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error?.message || `HTTP ${response.status}`);
  }

  const data = await response.json();
  const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || 'ขออภัยครับ ไม่ได้รับข้อความตอบกลับจากระบบ AI';

  const matchedPlaybooks = [];
  const matchedPrompts = [];

  let cleanText = rawText
    .replace(/\[PLAYBOOK:([a-zA-Z0-9_-]+)\]/g, (_m, slug) => {
      if (!matchedPlaybooks.includes(slug)) matchedPlaybooks.push(slug);
      return '';
    })
    .replace(/\[PROMPT:([a-zA-Z0-9_]+)\]/g, (_m, pId) => {
      if (!matchedPrompts.includes(pId)) matchedPrompts.push(pId);
      return '';
    });

  return {
    text: cleanText.trim(),
    playbooks: matchedPlaybooks,
    prompts: matchedPrompts
  };
}

/* ─────────────────────────────────────────────
   LOCAL INTELLIGENT ASSISTANT (100% FREE / NO KEY)
───────────────────────────────────────────── */
const LOCAL_PLAYBOOK_RULES = [
  {
    slug: 'active-lesson-fast',
    keywords: ['active learning', '5e', 'แผนการสอน', 'คาบด่วน', 'ไม่กระดิก', 'เงียบทั้งห้อง', 'เตรียมสอน'],
    prompts: ['b1_2_17', 'b2_1_4', 'b1_2_29']
  },
  {
    slug: 'reading-thinking-rubric',
    keywords: ['อ่าน', 'สรุปความ', 'จับใจความ', 'pisa', 'คิดวิเคราะห์', 'ลอกตอบ'],
    prompts: ['b1_3_9', 'b1_3_2', 'b2_3_4']
  },
  {
    slug: 'differentiated-classroom',
    keywords: ['คละระดับ', 'เด็กเก่ง', 'เด็กอ่อน', 'ต่างระดับ', '3 ระดับ', 'ความต่าง', 'ตามไม่ทัน', 'differentiated'],
    prompts: ['b1_3_3', 'b1_4_21', 'b2_5_7']
  },
  {
    slug: 'creative-media-roleplay',
    keywords: ['ใบงานจืด', 'canva', 'infographic', 'สไลด์', 'role-play', 'บทบาทสมมติ', 'ฝึกพูด', 'ภาษาอังกฤษ', 'สื่อสร้างสรรค์', 'เกม'],
    prompts: ['b1_4_26', 'b1_3_12', 'b1_5_3']
  },
  {
    slug: 'hots-exam-feedback',
    keywords: ['ข้อสอบ', 'คู่ขนาน', 'nt', 'o-net', 'hots', 'rubric', 'รูบริก', 'ซ่อมเสริม', 'วัดผล', 'ประเมิน'],
    prompts: ['b2_1_9', 'b2_4_2', 'b2_5_6']
  },
  {
    slug: 'pa-challenge-start',
    keywords: ['วpa', 'ว.pa', 'pa 1', 'ประเด็นท้าทาย', 'วิทยฐานะ', 'พัฒนางาน'],
    prompts: ['b3_4_1', 'b3_4_3', 'b3_4_5']
  },
  {
    slug: 'classroom-research-car',
    keywords: ['วิจัย', 'car', 'ปัญหาผู้เรียน', '5 บท'],
    prompts: ['b3_3_1', 'b3_3_4', 'b3_3_16']
  },
  {
    slug: 'plc-community-cycle',
    keywords: ['plc', 'padlet', 'ถอดบทเรียน', 'ชุมชนการเรียนรู้', 'บันทึกการประชุม'],
    prompts: ['b3_6_16', 'b3_6_10', 'b3_6_7']
  },
  {
    slug: 'project-admin-docs',
    keywords: ['โครงการ', '1 หน้า', 'one-page', '4 ฝ่าย', 'หนังสือราชการ', 'บันทึกข้อความ', 'สารบรรณ'],
    prompts: ['b3_2_16', 'b3_1_2', 'b3_1_6']
  },
  {
    slug: 'qa-sar-onesqa-ready',
    keywords: ['สมศ', 'sar', 'ประกันคุณภาพ', 'มฐ.1', 'มฐ.3', 'นิเทศ', 'บันทึกหลังสอน', 'บันทึกหลังแผน', 'qa'],
    prompts: ['b3_7_1', 'b3_7_2', 'b3_7_3', 'b3_7_4']
  }
];

function matchPlaybooksLocally(query, maxCount = 2) {
  if (typeof PLAYBOOKS_DATA === 'undefined' || !Array.isArray(PLAYBOOKS_DATA)) return [];
  const q = query.toLowerCase();
  const scored = [];

  PLAYBOOKS_DATA.forEach(pb => {
    let score = 0;
    const rule = LOCAL_PLAYBOOK_RULES.find(r => r.slug === pb.slug);
    if (rule) {
      rule.keywords.forEach(kw => {
        if (q.includes(kw.toLowerCase())) score += 3;
      });
    }
    const textBlob = `${pb.title} ${pb.painPoint} ${pb.outcome} ${pb.season || ''}`.toLowerCase();
    q.split(/\s+/).filter(w => w.length >= 2).forEach(w => {
      if (textBlob.includes(w)) score += 1;
    });
    if (score > 0) scored.push({ pb, score });
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, maxCount).map(x => x.pb);
}

function processLocalAssistant(query, wasFallback = false) {
  const q = query.toLowerCase();
  const totalCount = (typeof PROMPTS_DATA !== 'undefined' && Array.isArray(PROMPTS_DATA)) ? PROMPTS_DATA.length : 340;
  let text = '';
  let matchedPlaybookSlugs = [];
  let matchedPromptIds = [];

  // 0. Guide / How to use / Choosing Playbook
  if (q.includes('เริ่มใช้งาน') || q.includes('วิธีใช้') || q.includes('ใช้งานยังไง') || q.includes('ใช้ยังไง') || q.includes('คู่มือ') || q.includes('เลือก playbook')) {
    text = `📖 **วิธีใช้งาน AI Prompt ครูไทย แบบใหม่ (3 ขั้นตอนง่ายๆ):**\n\n` +
           `1. **ตั้งค่า "โปรไฟล์ห้องเรียนของฉัน" ด้านบน:** กรอก วิชา / ระดับชั้น / จำนวนเด็ก / บริบทโรงเรียน ครั้งเดียว ระบบจะเติมแทน \`[...]\` ให้อัตโนมัติก่อนคัดลอกทุกใบ\n` +
           `2. **เลือก 10 Playbooks งานครู:** รวม Prompt ข้ามเล่มไว้เป็นขั้นตอนต่อเนื่อง ทั้ง **5 งานประจำวันในห้องเรียน** และ **5 ภาระงานประจำปีการศึกษา**\n` +
           `3. **หรือสลับไปโหมด "คลัง Prompt ทั้งหมด (${totalCount} ใบ)":** เพื่อค้นหาเฉพาะจุดทั้ง 3 เล่ม (รวมบทที่ 7 ประกันคุณภาพ & นิเทศ)`;
    matchedPlaybookSlugs = ['active-lesson-fast', 'qa-sar-onesqa-ready'];
    matchedPromptIds = ['b1_1_1'];
  } else if (q.includes('master') || q.includes('บริบท') || q.includes('ตั้งต้น')) {
    text = `✨ **แนะนำเริ่มต้น:** นอกจากคัดลอก \`Prompt 1.1 Master Context\` แล้ว ตอนนี้คุณครูกรอก **"โปรไฟล์ห้องเรียนของฉัน"** ที่แถบด้านบนได้ทันทีเพื่อให้ระบบเติม \`[วิชา]\` \`[ระดับชั้น]\` \`[บริบท]\` ให้อัตโนมัติทุกการ์ดครับ`;
    matchedPromptIds = ['b1_1_1', 'b1_2_30'];
  } else {
    const matchedPbs = matchPlaybooksLocally(query, 2);
    if (matchedPbs.length > 0) {
      matchedPlaybookSlugs = matchedPbs.map(pb => pb.slug);
      const topPb = matchedPbs[0];
      text = `🧭 **พบ Playbook ที่ตรงกับโจทย์ของคุณครูแล้วครับ:**\n` +
             `• **${topPb.title}** (${topPb.steps.length} ขั้นตอน · ใช้เวลา ${topPb.estimatedTime})\n` +
             `• ผลลัพธ์ที่ได้: ${topPb.outcome}\n\n` +
             `กดปุ่ม **"🧭 เปิด Playbook"** ด้านล่างเพื่อทำทีละขั้น หรือคัดลอก Prompt ที่เกี่ยวข้องได้เลยครับ:`;
      matchedPromptIds = topPb.steps.slice(0, 2).map(s => s.promptId);
    } else {
      const results = searchPromptsLocally(q, 3);
      if (results.length > 0) {
        text = `🔎 น้องครูพร้อมค้นพบ **Prompt ที่เกี่ยวข้องกับ "${escapeHtml(query)}"** ในคลัง ${totalCount} รายการ ดังนี้ครับ:`;
        matchedPromptIds = results.map(p => p.id);
      } else {
        text = `น้องครูพร้อมยินดีให้คำปรึกษาครับ! คุณครูลองพิมพ์สถานการณ์ที่เจอ เช่น **"เด็กเก่ง-อ่อนต่างกัน"**, **"ติว NT ป.3"**, **"สรุปรายงานโครงการ 1 หน้า"**, **"เตรียม สมศ. มฐ.3"**, หรือ **"สรุป PLC"** ได้เลยครับ 😊`;
        matchedPlaybookSlugs = ['active-lesson-fast', 'differentiated-classroom'];
        matchedPromptIds = ['b1_1_1'];
      }
    }
  }

  if (wasFallback) {
    text += `\n\n*(หมายเหตุ: เรียกใช้ Gemini API ด้วยคีย์ที่บันทึกไว้ไม่สำเร็จ กรุณาตรวจสอบว่าคีย์ขึ้นต้นด้วย AIzaSy... และยังมีโควตาในปุ่ม ⚙️ — ระบบจึงตอบผ่านโหมด Local AI ให้แทนทันทีครับ)*`;
  }

  return {
    text: text,
    playbooks: matchedPlaybookSlugs,
    prompts: matchedPromptIds
  };
}

function searchPromptsLocally(query, limit = 3) {
  if (typeof PROMPTS_DATA === 'undefined') return [];
  const q = query.toLowerCase().trim();
  if (!q) return [];

  return PROMPTS_DATA.filter(p => {
    return (
      (p.title && p.title.toLowerCase().includes(q)) ||
      (p.tags && p.tags.some(t => t.toLowerCase().includes(q))) ||
      (p.content && p.content.toLowerCase().includes(q))
    );
  }).slice(0, limit);
}

/* ─────────────────────────────────────────────
   HELPERS
───────────────────────────────────────────── */
function updateChatbotModePill() {
  const pill = document.getElementById('chatbot-mode-pill');
  if (!pill) return;
  const hasKey = !!(chatbotState.apiKey && chatbotState.apiKey.trim());
  pill.textContent = hasKey ? 'Gemini AI' : 'Local AI';
  pill.classList.toggle('byok-active', hasKey);
}

function openPlaybookFromChat(slug) {
  if (typeof switchHomeMode === 'function' && typeof openPlaybook === 'function') {
    switchHomeMode('playbooks', true);
    openPlaybook(slug);
    if (window.innerWidth <= 768) {
      toggleChatbot(false);
    }
    const detail = document.getElementById('playbook-detail-container');
    if (detail) {
      detail.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }
}

function copyPromptFromChat(promptId, btnEl) {
  if (typeof copyPrompt === 'function') {
    copyPrompt(promptId);
    if (btnEl) {
      const orig = btnEl.textContent;
      btnEl.textContent = '✅ คัดลอกแล้ว!';
      btnEl.classList.add('copied');
      setTimeout(() => {
        btnEl.textContent = orig;
        btnEl.classList.remove('copied');
      }, 2000);
    }
  }
}

function formatChatMessageText(text) {
  if (!text) return '';
  let escaped = escapeHtml(text);

  escaped = escaped.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
  escaped = escaped.replace(/\*(.*?)\*/g, '<em>$1</em>');
  escaped = escaped.replace(/`([^`]+)`/g, '<code>$1</code>');
  escaped = escaped.replace(/\n/g, '<br>');

  return escaped;
}

function formatTime(isoString) {
  if (!isoString) return '';
  try {
    const d = new Date(isoString);
    return d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
  } catch (e) {
    return '';
  }
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initChatbot);
} else {
  initChatbot();
}

window.initChatbot = initChatbot;
window.toggleChatbot = toggleChatbot;
window.copyPromptFromChat = copyPromptFromChat;
window.openPlaybookFromChat = openPlaybookFromChat;
window.sendChatMessage = sendChatMessage;
