import {
  analyzeImage,
  compressImage,
  detectPagesBackend,
  generateImage,
  generateReply,
  hasAnyProvider,
  normalizeBaseUrl,
  runOCR,
  translateText,
} from './api.js';
import { escapeHtml, renderMarkdown } from './markdown.js';
import {
  clearConversations,
  loadConversations,
  loadCurrentId,
  loadMemory,
  loadSettings,
  migrateLegacyStorage,
  saveConversations,
  saveMemory,
  saveSetting,
} from './storage.js';
import { createSpeechRecognizer, speak, stopAllAudio } from './voice.js';

migrateLegacyStorage();

const $ = (id) => document.getElementById(id);

const els = {
  sidebar: $('sidebar'),
  sidebarBackdrop: $('sidebarBackdrop'),
  menuBtn: $('menuBtn'),
  closeSidebarBtn: $('closeSidebarBtn'),
  newChatBtn: $('newChatBtn'),
  newChatTopBtn: $('newChatTopBtn'),
  convSearch: $('convSearch'),
  convList: $('convList'),
  openSettingsSideBtn: $('openSettingsSideBtn'),
  setupStatusDot: $('setupStatusDot'),
  privateSideBtn: $('privateSideBtn'),
  privateSideLabel: $('privateSideLabel'),
  lockSideBtn: $('lockSideBtn'),
  lockTopBtn: $('lockTopBtn'),
  voiceTopBtn: $('voiceTopBtn'),
  providerSelect: $('providerSelect'),
  privateBadge: $('privateBadge'),
  setupBanner: $('setupBanner'),
  setupBannerBtn: $('setupBannerBtn'),
  welcomeScreen: $('welcomeScreen'),
  chatWrap: $('chatWrap'),
  chat: $('chat'),
  form: $('composerForm'),
  prompt: $('promptInput'),
  sendBtn: $('sendBtn'),
  micBtn: $('micBtn'),
  galleryBtn: $('galleryBtn'),
  cameraBtn: $('cameraBtn'),
  fileBtn: $('fileBtn'),
  galleryInput: $('galleryInput'),
  cameraInput: $('cameraInput'),
  fileInput: $('fileInput'),
  attachPreview: $('attachPreview'),
  attachImg: $('attachImg'),
  attachName: $('attachName'),
  removeAttach: $('removeAttach'),
  settingsModal: $('settingsModal'),
  closeSettingsBtn: $('closeSettingsBtn'),
  saveSettingsBtn: $('saveSettingsBtn'),
  backendStatus: $('backendStatus'),
  geminiKeyInput: $('geminiKeyInput'),
  groqKeyInput: $('groqKeyInput'),
  proxyUrlInput: $('proxyUrlInput'),
  settingsProvider: $('settingsProvider'),
  ttsSelect: $('ttsSelect'),
  autoSpeakToggle: $('autoSpeakToggle'),
  memoryInfo: $('memoryInfo'),
  clearMemoryBtn: $('clearMemoryBtn'),
  pinActionBtn: $('pinActionBtn'),
  removePinBtn: $('removePinBtn'),
  exportDataBtn: $('exportDataBtn'),
  clearAllConvsBtn: $('clearAllConvsBtn'),
  pinScreen: $('pinScreen'),
  pinTitle: $('pinTitle'),
  pinError: $('pinError'),
  pinDots: $('pinDots'),
  pinPad: $('pinPad'),
  pinCancelBtn: $('pinCancelBtn'),
  toast: $('toast'),
};

const state = {
  settings: loadSettings(),
  memory: loadMemory(),
  conversations: loadConversations(),
  currentConvId: '',
  privateMode: false,
  privateMessages: [],
  voiceOn: true,
  busy: false,
  abortCtrl: null,
  session: 0,
  attachedImage: null,
  attachedText: null,
  attachedFileName: '',
  pagesBackend: { ok: false, providers: { groq: false, gemini: false } },
  searchQuery: '',
};

let toastTimer = null;
function toast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), 2200);
}

function isMobile() {
  return window.innerWidth < 900;
}

function openSidebar() {
  if (isMobile()) {
    els.sidebar.classList.add('open');
    els.sidebarBackdrop.classList.remove('hidden');
  } else {
    els.sidebar.classList.remove('collapsed');
  }
}

function closeSidebar() {
  if (isMobile()) {
    els.sidebar.classList.remove('open');
    els.sidebarBackdrop.classList.add('hidden');
  } else {
    els.sidebar.classList.add('collapsed');
  }
}

function toggleSidebar() {
  if (isMobile()) {
    if (els.sidebar.classList.contains('open')) closeSidebar();
    else openSidebar();
  } else {
    els.sidebar.classList.toggle('collapsed');
  }
}

function getCurrentConv() {
  return state.conversations.find((c) => c.id === state.currentConvId) || null;
}

function getActiveMessages() {
  if (state.privateMode) return state.privateMessages;
  return getCurrentConv()?.messages || [];
}

function setActiveMessages(messages) {
  if (state.privateMode) {
    state.privateMessages = messages;
    return;
  }
  let conv = getCurrentConv();
  if (!conv) {
    conv = createConversationObject();
    state.conversations.unshift(conv);
    state.currentConvId = conv.id;
  }
  conv.messages = messages;
  conv.ts = Date.now();
  if (!conv.title) {
    const firstUser = messages.find((m) => m.role === 'user');
    if (firstUser) {
      conv.title = firstUser.content.trim().slice(0, 42) || 'محادثة جديدة';
    }
  }
  state.conversations.sort((a, b) => b.ts - a.ts);
  saveConversations(state.conversations, state.currentConvId);
  renderConvList();
}

function createConversationObject() {
  return {
    id: `c${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: '',
    messages: [],
    ts: Date.now(),
  };
}

function startNewConversation() {
  abortActiveStream();
  stopAllAudio();
  state.session += 1;
  clearAttachment();

  if (state.privateMode) {
    state.privateMessages = [];
  } else {
    const existingEmpty = state.conversations.find((c) => c.messages.length === 0);
    if (existingEmpty) {
      state.currentConvId = existingEmpty.id;
      existingEmpty.ts = Date.now();
    } else {
      const conv = createConversationObject();
      state.conversations.unshift(conv);
      state.currentConvId = conv.id;
    }
    saveConversations(state.conversations, state.currentConvId);
  }

  renderConvList();
  renderChat();
  if (isMobile()) closeSidebar();
  els.prompt.focus();
}

function selectConversation(id) {
  if (state.privateMode) {
    state.privateMode = false;
    updatePrivateUI();
  }
  if (id === state.currentConvId && getActiveMessages().length) {
    if (isMobile()) closeSidebar();
    return;
  }
  abortActiveStream();
  stopAllAudio();
  state.session += 1;
  state.currentConvId = id;
  saveConversations(state.conversations, state.currentConvId);
  renderConvList();
  renderChat();
  if (isMobile()) closeSidebar();
}

function renameConversation(id) {
  const conv = state.conversations.find((c) => c.id === id);
  if (!conv) return;
  const next = window.prompt('اسم المحادثة الجديد:', conv.title || 'محادثة جديدة');
  if (next === null) return;
  conv.title = next.trim().slice(0, 60) || 'محادثة جديدة';
  saveConversations(state.conversations, state.currentConvId);
  renderConvList();
}

function deleteConversation(id) {
  state.conversations = state.conversations.filter((c) => c.id !== id);
  if (state.currentConvId === id) {
    if (state.conversations.length) {
      state.currentConvId = state.conversations[0].id;
    } else {
      const conv = createConversationObject();
      state.conversations = [conv];
      state.currentConvId = conv.id;
    }
    renderChat();
  }
  saveConversations(state.conversations, state.currentConvId);
  renderConvList();
  toast('تم حذف المحادثة');
}

function renderConvList() {
  const query = state.searchQuery.trim().toLowerCase();
  const items = state.conversations.filter((c) => {
    if (c.messages.length === 0 && c.id !== state.currentConvId) return false;
    if (!query) return true;
    const title = (c.title || 'محادثة جديدة').toLowerCase();
    return title.includes(query);
  });

  if (!items.length) {
    els.convList.innerHTML = `<div class="conv-empty">${query ? 'لا توجد نتائج مطابقة' : 'لا توجد محادثات بعد'}</div>`;
    return;
  }

  els.convList.innerHTML = '';
  for (const conv of items) {
    const row = document.createElement('div');
    row.className = `conv-item${!state.privateMode && conv.id === state.currentConvId ? ' active' : ''}`;
    row.setAttribute('role', 'button');
    row.tabIndex = 0;

    const titleEl = document.createElement('span');
    titleEl.className = 'conv-title';
    titleEl.textContent = conv.title || 'محادثة جديدة';

    const acts = document.createElement('div');
    acts.className = 'conv-actions';

    const renameBtn = document.createElement('button');
    renameBtn.type = 'button';
    renameBtn.className = 'conv-act-btn';
    renameBtn.setAttribute('aria-label', 'إعادة تسمية');
    renameBtn.innerHTML = '<svg class="ic"><use href="#editI"/></svg>';
    renameBtn.onclick = (e) => {
      e.stopPropagation();
      renameConversation(conv.id);
    };

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'conv-act-btn danger';
    delBtn.setAttribute('aria-label', 'حذف');
    delBtn.innerHTML = '<svg class="ic"><use href="#trashI"/></svg>';
    delBtn.onclick = (e) => {
      e.stopPropagation();
      deleteConversation(conv.id);
    };

    acts.append(renameBtn, delBtn);
    row.append(titleEl, acts);
    row.onclick = () => selectConversation(conv.id);
    row.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        selectConversation(conv.id);
      }
    };
    els.convList.appendChild(row);
  }
}

function updateSetupUI() {
  const configured = hasAnyProvider(state.settings, state.pagesBackend);
  els.setupBanner.classList.toggle('hidden', configured);
  els.setupStatusDot.className = `status-dot ${configured ? 'ok' : 'warn'}`;

  if (state.settings.proxyUrl) {
    els.backendStatus.className = 'backend-status ok';
    els.backendStatus.textContent = `متصل عبر Proxy خارجي: ${normalizeBaseUrl(state.settings.proxyUrl)}`;
  } else if (state.pagesBackend.ok) {
    const active = [];
    if (state.pagesBackend.providers.gemini) active.push('Gemini');
    if (state.pagesBackend.providers.groq) active.push('Groq');
    els.backendStatus.className = active.length ? 'backend-status ok' : 'backend-status';
    els.backendStatus.textContent = active.length
      ? `تم اكتشاف Cloudflare Pages Backend تلقائياً (${active.join(' + ')})`
      : 'تم اكتشاف Backend لكن لم يتم ضبط مفاتيح البيئة بعد.';
  } else if (state.settings.geminiKey || state.settings.groqKey) {
    const local = [];
    if (state.settings.geminiKey) local.push('Gemini');
    if (state.settings.groqKey) local.push('Groq');
    els.backendStatus.className = 'backend-status ok';
    els.backendStatus.textContent = `يتم استخدام مفاتيحك المحلية من المتصفح (${local.join(' + ')})`;
  } else {
    els.backendStatus.className = 'backend-status';
    els.backendStatus.textContent = 'لم يتم ضبط أي مفتاح API أو رابط Proxy بعد.';
  }
}

function updatePrivateUI() {
  els.privateBadge.classList.toggle('hidden', !state.privateMode);
  els.privateSideLabel.textContent = state.privateMode ? 'إيقاف المحادثة الخاصة' : 'محادثة خاصة';
}

function updateSendButton() {
  if (state.busy) {
    els.sendBtn.disabled = false;
    els.sendBtn.classList.add('stop');
    els.sendBtn.setAttribute('aria-label', 'إيقاف');
    els.sendBtn.innerHTML = '<svg class="ic"><use href="#stopI"/></svg>';
  } else {
    els.sendBtn.classList.remove('stop');
    els.sendBtn.setAttribute('aria-label', 'إرسال');
    els.sendBtn.innerHTML = '<svg class="ic"><use href="#arrowUpI"/></svg>';
    const empty = !els.prompt.value.trim() && !state.attachedImage && !state.attachedText;
    els.sendBtn.disabled = empty;
  }
}

function scrollToBottom() {
  els.chatWrap.scrollTop = els.chatWrap.scrollHeight;
}

function showChatView(show) {
  els.welcomeScreen.classList.toggle('hidden', show);
  els.chatWrap.classList.toggle('hidden', !show);
}

function createUserBubble(text, { imageUrl = null, fileName = '' } = {}) {
  const el = document.createElement('div');
  el.className = 'msg user';
  if (imageUrl) {
    const img = document.createElement('img');
    img.src = imageUrl;
    img.alt = 'صورة مرفقة';
    el.appendChild(img);
  }
  if (fileName) {
    const tag = document.createElement('div');
    tag.className = 'attach-tag';
    tag.innerHTML = `<svg class="ic" style="width:14px;height:14px"><use href="#fileI"/></svg>`;
    const name = document.createElement('span');
    name.textContent = fileName;
    tag.appendChild(name);
    el.appendChild(tag);
  }
  const body = document.createElement('div');
  body.textContent = text;
  el.appendChild(body);
  return el;
}

function createBotBubble({ text = '', modelLabel = '', streaming = false, imageUrl = null, isLast = false } = {}) {
  const el = document.createElement('div');
  el.className = 'msg bot';

  const meta = document.createElement('div');
  meta.className = 'msg-meta';
  const dot = document.createElement('span');
  dot.className = 'msg-meta-dot';
  const label = document.createElement('span');
  label.textContent = modelLabel || 'Talha AI';
  meta.append(dot, label);
  el.appendChild(meta);

  const content = document.createElement('div');
  content.className = 'msg-content';
  if (imageUrl) {
    content.innerHTML = `<img src="${escapeHtml(imageUrl)}" alt="${escapeHtml(text || 'صورة مولّدة')}">`;
  } else if (streaming) {
    content.classList.add('typing-caret');
    content.textContent = text;
  } else {
    content.innerHTML = renderMarkdown(text);
  }
  el.appendChild(content);

  const actions = document.createElement('div');
  actions.className = 'msg-actions';
  if (!streaming && !imageUrl) {
    populateBotActions(actions, text, isLast);
  }
  el.appendChild(actions);

  return { el, content, metaLabel: label, actions };
}

function populateBotActions(actionsEl, text, showRegen = false) {
  actionsEl.innerHTML = '';

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'act-btn';
  copyBtn.innerHTML = '<svg class="ic"><use href="#copyI"/></svg><span>نسخ</span>';
  copyBtn.onclick = async () => {
    await copyText(text);
    toast('تم نسخ الرد');
  };

  const listenBtn = document.createElement('button');
  listenBtn.type = 'button';
  listenBtn.className = 'act-btn';
  listenBtn.innerHTML = '<svg class="ic"><use href="#soundI"/></svg><span>استمع</span>';
  listenBtn.onclick = () => speak(text, state.settings.tts);

  actionsEl.append(copyBtn, listenBtn);

  if (showRegen) {
    const regenBtn = document.createElement('button');
    regenBtn.type = 'button';
    regenBtn.className = 'act-btn';
    regenBtn.innerHTML = '<svg class="ic"><use href="#refreshI"/></svg><span>إعادة التوليد</span>';
    regenBtn.onclick = () => regenerateLast();
    actionsEl.appendChild(regenBtn);
  }
}

function renderBotError(contentEl, message, metaLabelEl = null) {
  if (metaLabelEl) metaLabelEl.textContent = 'تنبيه';
  contentEl.classList.remove('typing-caret');
  contentEl.innerHTML = '';
  const box = document.createElement('div');
  box.className = 'msg-error';
  const msg = document.createElement('span');
  msg.textContent = message;
  box.appendChild(msg);

  if (/مفتاح|Proxy|الإعدادات/i.test(message)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-pill btn-ghost';
    btn.textContent = 'فتح الإعدادات';
    btn.onclick = openSettings;
    box.appendChild(btn);
  }
  contentEl.appendChild(box);
}

function renderChat() {
  const messages = getActiveMessages();
  els.chat.innerHTML = '';

  if (!messages.length) {
    showChatView(false);
    return;
  }

  showChatView(true);
  messages.forEach((m, idx) => {
    if (m.role === 'user') {
      els.chat.appendChild(createUserBubble(m.content, { fileName: m.fileName || '' }));
    } else {
      const isLast = idx === messages.length - 1;
      const bubble = createBotBubble({
        text: m.content,
        modelLabel: m.modelLabel || '',
        imageUrl: m.imageUrl || null,
        isLast,
      });
      els.chat.appendChild(bubble.el);
    }
  });
  scrollToBottom();
}

function clearAttachment() {
  state.attachedImage = null;
  state.attachedText = null;
  state.attachedFileName = '';
  els.attachImg.src = '';
  els.attachImg.classList.add('hidden');
  els.attachPreview.classList.add('hidden');
  els.galleryInput.value = '';
  els.cameraInput.value = '';
  els.fileInput.value = '';
  updateSendButton();
}

function showImageAttachment(file) {
  const reader = new FileReader();
  reader.onload = (ev) => {
    state.attachedImage = ev.target.result;
    state.attachedText = null;
    state.attachedFileName = file.name || 'صورة';
    els.attachImg.src = ev.target.result;
    els.attachImg.classList.remove('hidden');
    els.attachName.textContent = state.attachedFileName;
    els.attachPreview.classList.remove('hidden');
    updateSendButton();
    els.prompt.focus();
  };
  reader.readAsDataURL(file);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
}

function extractMemory(text) {
  const match = text.match(/(?:اسمي|أنا|انا)\s+([\u0600-\u06FFa-zA-Z]{2,20})/);
  if (match && match[1]) {
    state.memory.name = match[1];
    saveMemory(state.memory);
  }
}

function abortActiveStream() {
  if (state.abortCtrl) {
    state.abortCtrl.abort();
    state.abortCtrl = null;
  }
}

function autoResizeTextarea() {
  els.prompt.style.height = 'auto';
  els.prompt.style.height = `${Math.min(els.prompt.scrollHeight, 168)}px`;
}

async function sendMessage(rawInput, { skipUserAppend = false } = {}) {
  const text = (rawInput || '').trim();
  if (state.busy) return;
  if (!text && !state.attachedImage && !state.attachedText) return;

  stopAllAudio();
  const currentSession = state.session;
  state.busy = true;
  state.abortCtrl = new AbortController();
  const { signal } = state.abortCtrl;
  updateSendButton();

  const imgRaw = state.attachedImage;
  const docText = state.attachedText;
  const docName = state.attachedFileName;

  if (!skipUserAppend) {
    els.prompt.value = '';
    autoResizeTextarea();
    clearAttachment();
  }
  if (text) extractMemory(text);

  showChatView(true);

  const historyBefore = getActiveMessages().slice();

  // Case 1: Image analysis
  if (imgRaw) {
    const userDisplay = text || 'حلل هذه الصورة';
    if (!skipUserAppend) {
      els.chat.appendChild(createUserBubble(userDisplay, { imageUrl: imgRaw }));
    }
    const bot = createBotBubble({ text: 'جاري تحليل الصورة...', streaming: true, modelLabel: 'Vision' });
    els.chat.appendChild(bot.el);
    scrollToBottom();

    try {
      const compressed = await compressImage(imgRaw, 1024);
      const result = await analyzeImage({
        imgDataUrl: compressed,
        prompt: text || 'صف هذه الصورة وأجب عن أي سؤال فيها بوضوح.',
        memory: state.memory,
        settings: state.settings,
        pagesBackend: state.pagesBackend,
        signal,
      });
      if (currentSession !== state.session) return;
      bot.content.classList.remove('typing-caret');
      bot.content.innerHTML = renderMarkdown(result.text);
      bot.metaLabel.textContent = result.modelLabel;
      populateBotActions(bot.actions, result.text, true);
      setActiveMessages([
        ...historyBefore,
        { role: 'user', content: userDisplay },
        { role: 'assistant', content: result.text, modelLabel: result.modelLabel },
      ]);
      if (state.voiceOn && state.settings.autoSpeak) speak(result.text, state.settings.tts);
    } catch (err) {
      if (currentSession === state.session) {
        if (err.name === 'AbortError') {
          bot.metaLabel.textContent = 'تم الإيقاف';
          bot.content.classList.remove('typing-caret');
          bot.content.textContent = 'تم إيقاف التحليل.';
        } else {
          renderBotError(bot.content, err.message, bot.metaLabel);
        }
      }
    } finally {
      finishBusy();
    }
    return;
  }

  // Case 2: OCR command
  if (!docText && /(اقرأ النص|استخرج النص|اقرا النص|\bocr\b)/i.test(text)) {
    if (!skipUserAppend) els.chat.appendChild(createUserBubble(text));
    const bot = createBotBubble({ text: 'اختر صورة لاستخراج النص...', streaming: true, modelLabel: 'OCR' });
    els.chat.appendChild(bot.el);
    scrollToBottom();

    const picker = document.createElement('input');
    picker.type = 'file';
    picker.accept = 'image/*';
    picker.onchange = async (e) => {
      const file = e.target.files?.[0];
      if (!file) {
        bot.content.classList.remove('typing-caret');
        bot.content.textContent = 'تم إلغاء الاختيار.';
        finishBusy();
        return;
      }
      const reader = new FileReader();
      reader.onload = async (ev) => {
        try {
          bot.content.textContent = 'جاري قراءة النص من الصورة...';
          const extracted = await runOCR(ev.target.result);
          const finalText = extracted || 'لم يُعثر على نص واضح في الصورة.';
          bot.content.classList.remove('typing-caret');
          bot.content.innerHTML = renderMarkdown(`\`\`\`text\n${finalText}\n\`\`\``);
          populateBotActions(bot.actions, finalText, false);
        } catch (err) {
          renderBotError(bot.content, err.message, bot.metaLabel);
        } finally {
          finishBusy();
        }
      };
      reader.readAsDataURL(file);
    };
    picker.click();
    return;
  }

  // Case 3: Image generation command
  const imgMatch = !docText && text.match(/^(?:ارسم|اصنع|ولد|انشئ|أرسم|صور لي|ارسم لي|تخيل)\s+(.+)/i);
  if (imgMatch) {
    if (!skipUserAppend) els.chat.appendChild(createUserBubble(text));
    const bot = createBotBubble({ text: 'جاري توليد الصورة...', streaming: true, modelLabel: 'Image Flux' });
    els.chat.appendChild(bot.el);
    scrollToBottom();

    try {
      const cleanPrompt = imgMatch[1].trim();
      const imageUrl = await generateImage(cleanPrompt, {
        settings: state.settings,
        pagesBackend: state.pagesBackend,
      });
      if (currentSession !== state.session) return;
      bot.content.classList.remove('typing-caret');
      bot.content.innerHTML = `<img src="${escapeHtml(imageUrl)}" alt="${escapeHtml(cleanPrompt)}">`;
      setActiveMessages([
        ...historyBefore,
        { role: 'user', content: text },
        { role: 'assistant', content: `تم توليد صورة: ${cleanPrompt}`, imageUrl, modelLabel: 'Image Flux' },
      ]);
    } catch {
      if (currentSession === state.session) renderBotError(bot.content, 'تعذر توليد الصورة حالياً. حاول مرة أخرى.', bot.metaLabel);
    } finally {
      finishBusy();
    }
    return;
  }

  // Case 4: Quick translation command
  const trMatch = !docText && text.match(/^(?:ترجم|ترجمي)\s+(.+)/);
  if (trMatch) {
    if (!skipUserAppend) els.chat.appendChild(createUserBubble(text));
    const bot = createBotBubble({ text: 'جاري الترجمة...', streaming: true, modelLabel: 'Translate' });
    els.chat.appendChild(bot.el);
    scrollToBottom();

    const toLang = /إنجليزية|الانجليزية|english/i.test(text) ? 'en' : 'ar';
    const translated = await translateText(trMatch[1], toLang);
    bot.content.classList.remove('typing-caret');
    if (translated) {
      bot.content.innerHTML = renderMarkdown(translated);
      populateBotActions(bot.actions, translated, false);
      setActiveMessages([
        ...historyBefore,
        { role: 'user', content: text },
        { role: 'assistant', content: translated, modelLabel: 'Translate' },
      ]);
    } else {
      renderBotError(bot.content, 'تعذرت الترجمة حالياً.', bot.metaLabel);
    }
    finishBusy();
    return;
  }

  // Case 5: Standard streaming chat (with optional attached document text)
  const userDisplay = text || `لخّص الملف: ${docName}`;
  const fullPrompt = docText ? `${text || 'لخّص هذا النص بوضوح:'}\n\n${docText}` : text;

  if (!skipUserAppend) {
    els.chat.appendChild(createUserBubble(userDisplay, { fileName: docText ? docName : '' }));
  }

  const bot = createBotBubble({ text: '', streaming: true, modelLabel: 'جاري التفكير...' });
  els.chat.appendChild(bot.el);
  scrollToBottom();

  let streamedText = '';
  let activeModel = '';

  try {
    const result = await generateReply({
      history: historyBefore.filter((m) => !m.imageUrl),
      prompt: fullPrompt,
      memory: state.memory,
      settings: state.settings,
      pagesBackend: state.pagesBackend,
      signal,
      onProvider: (label) => {
        activeModel = label;
        bot.metaLabel.textContent = label;
      },
      onChunk: (chunk) => {
        if (currentSession !== state.session) return;
        streamedText = chunk;
        bot.content.textContent = chunk;
        scrollToBottom();
      },
    });

    if (currentSession !== state.session) return;
    bot.content.classList.remove('typing-caret');
    bot.content.innerHTML = renderMarkdown(result.text);
    bot.metaLabel.textContent = result.modelLabel;
    populateBotActions(bot.actions, result.text, true);

    setActiveMessages([
      ...historyBefore,
      { role: 'user', content: userDisplay, fileName: docText ? docName : '' },
      { role: 'assistant', content: result.text, modelLabel: result.modelLabel },
    ]);

    if (state.voiceOn && state.settings.autoSpeak) {
      speak(result.text, state.settings.tts);
    }
  } catch (err) {
    if (currentSession !== state.session) return;
    if (err.name === 'AbortError') {
      bot.content.classList.remove('typing-caret');
      if (streamedText.trim()) {
        bot.content.innerHTML = renderMarkdown(streamedText);
        populateBotActions(bot.actions, streamedText, true);
        setActiveMessages([
          ...historyBefore,
          { role: 'user', content: userDisplay, fileName: docText ? docName : '' },
          { role: 'assistant', content: streamedText, modelLabel: activeModel || 'تم الإيقاف' },
        ]);
      } else {
        bot.el.remove();
        toast('تم إيقاف الرد');
      }
    } else {
      renderBotError(bot.content, err.message, bot.metaLabel);
    }
  } finally {
    finishBusy();
  }
}

function finishBusy() {
  state.busy = false;
  state.abortCtrl = null;
  updateSendButton();
}

function regenerateLast() {
  if (state.busy) return;
  const msgs = getActiveMessages();
  if (msgs.length < 2) return;
  let lastUserIdx = -1;
  for (let i = msgs.length - 1; i >= 0; i--) {
    if (msgs[i].role === 'user') {
      lastUserIdx = i;
      break;
    }
  }
  if (lastUserIdx < 0) return;
  const lastPrompt = msgs[lastUserIdx].content;
  const trimmed = msgs.slice(0, lastUserIdx);
  setActiveMessages(trimmed);
  renderChat();
  sendMessage(lastPrompt);
}

/* ==================== Settings Modal ==================== */
function openSettings() {
  els.geminiKeyInput.value = state.settings.geminiKey;
  els.groqKeyInput.value = state.settings.groqKey;
  els.proxyUrlInput.value = state.settings.proxyUrl;
  els.settingsProvider.value = state.settings.provider;
  els.ttsSelect.value = state.settings.tts;
  els.autoSpeakToggle.checked = state.settings.autoSpeak;
  els.memoryInfo.textContent = state.memory.name
    ? `الاسم المحفوظ: ${state.memory.name}`
    : 'لا توجد معلومات محفوظة حالياً.';
  els.pinActionBtn.textContent = state.settings.pin ? 'تغيير رمز القفل' : 'تعيين رمز قفل';
  els.removePinBtn.classList.toggle('hidden', !state.settings.pin);
  updateSetupUI();
  els.settingsModal.classList.remove('hidden');
}

function closeSettings() {
  els.settingsModal.classList.add('hidden');
}

function saveSettingsFromModal() {
  const geminiKey = els.geminiKeyInput.value.trim();
  const groqKey = els.groqKeyInput.value.trim();
  const proxyUrl = normalizeBaseUrl(els.proxyUrlInput.value);
  const provider = els.settingsProvider.value;
  const tts = els.ttsSelect.value;
  const autoSpeak = els.autoSpeakToggle.checked;

  state.settings = { ...state.settings, geminiKey, groqKey, proxyUrl, provider, tts, autoSpeak };
  saveSetting('geminiKey', geminiKey);
  saveSetting('groqKey', groqKey);
  saveSetting('proxyUrl', proxyUrl);
  saveSetting('provider', provider);
  saveSetting('tts', tts);
  saveSetting('autoSpeak', autoSpeak);

  els.providerSelect.value = provider;
  updateSetupUI();
  closeSettings();
  toast('تم حفظ الإعدادات');
}

/* ==================== PIN Modal ==================== */
let pinMode = 'unlock'; // 'unlock' | 'set'
let pinBuffer = '';

function openPinPad(mode) {
  pinMode = mode;
  pinBuffer = '';
  els.pinError.textContent = '';
  els.pinTitle.textContent = mode === 'set' ? 'أدخل رمز قفل جديد (4 أرقام)' : 'أدخل رمز القفل';
  els.pinCancelBtn.classList.toggle('hidden', mode === 'unlock');
  els.pinScreen.classList.remove('hidden');
  renderPinDots();
}

function renderPinDots() {
  els.pinDots.querySelectorAll('span').forEach((dot, idx) => {
    dot.classList.toggle('on', idx < pinBuffer.length);
  });
}

function buildPinPad() {
  els.pinPad.innerHTML = '';
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '⌫'].forEach((key) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = key;
    btn.onclick = () => {
      els.pinError.textContent = '';
      if (key === 'C') pinBuffer = '';
      else if (key === '⌫') pinBuffer = pinBuffer.slice(0, -1);
      else if (pinBuffer.length < 4) pinBuffer += key;
      renderPinDots();

      if (pinBuffer.length === 4) {
        if (pinMode === 'set') {
          state.settings.pin = pinBuffer;
          saveSetting('pin', pinBuffer);
          els.pinScreen.classList.add('hidden');
          els.pinActionBtn.textContent = 'تغيير رمز القفل';
          els.removePinBtn.classList.remove('hidden');
          toast('تم تفعيل رمز القفل');
        } else if (pinBuffer === state.settings.pin) {
          els.pinScreen.classList.add('hidden');
        } else {
          pinBuffer = '';
          renderPinDots();
          els.pinError.textContent = 'رمز غير صحيح';
        }
      }
    };
    els.pinPad.appendChild(btn);
  });
}

/* ==================== Event Wiring ==================== */
els.menuBtn.onclick = toggleSidebar;
els.closeSidebarBtn.onclick = closeSidebar;
els.sidebarBackdrop.onclick = closeSidebar;
els.newChatBtn.onclick = startNewConversation;
els.newChatTopBtn.onclick = startNewConversation;

els.convSearch.oninput = (e) => {
  state.searchQuery = e.target.value;
  renderConvList();
};

els.openSettingsSideBtn.onclick = () => {
  if (isMobile()) closeSidebar();
  openSettings();
};
els.setupBannerBtn.onclick = openSettings;
els.closeSettingsBtn.onclick = closeSettings;
els.saveSettingsBtn.onclick = saveSettingsFromModal;
els.settingsModal.onclick = (e) => {
  if (e.target === els.settingsModal) closeSettings();
};

// Toggle password visibility inside settings modal
els.settingsModal.querySelectorAll('[data-toggle-vis]').forEach((btn) => {
  btn.onclick = () => {
    const input = $(btn.dataset.toggleVis);
    if (!input) return;
    input.type = input.type === 'password' ? 'text' : 'password';
  };
});

els.providerSelect.onchange = () => {
  state.settings.provider = els.providerSelect.value;
  saveSetting('provider', state.settings.provider);
};

els.voiceTopBtn.onclick = () => {
  state.voiceOn = !state.voiceOn;
  els.voiceTopBtn.classList.toggle('muted', !state.voiceOn);
  if (!state.voiceOn) stopAllAudio();
  toast(state.voiceOn ? 'تم تشغيل الصوت' : 'تم كتم الصوت');
};

els.privateSideBtn.onclick = () => {
  state.privateMode = !state.privateMode;
  state.privateMessages = [];
  updatePrivateUI();
  renderConvList();
  renderChat();
  if (isMobile()) closeSidebar();
  toast(state.privateMode ? 'وضع المحادثة الخاصة مفعّل' : 'تمت العودة للمحادثات العادية');
};

const handleLock = () => {
  if (isMobile()) closeSidebar();
  if (state.settings.pin) openPinPad('unlock');
  else openPinPad('set');
};
els.lockSideBtn.onclick = handleLock;
els.lockTopBtn.onclick = handleLock;
els.pinActionBtn.onclick = () => openPinPad('set');
els.removePinBtn.onclick = () => {
  state.settings.pin = '';
  saveSetting('pin', '');
  els.pinActionBtn.textContent = 'تعيين رمز قفل';
  els.removePinBtn.classList.add('hidden');
  toast('تم إلغاء رمز القفل');
};
els.pinCancelBtn.onclick = () => els.pinScreen.classList.add('hidden');

els.clearMemoryBtn.onclick = () => {
  state.memory = {};
  saveMemory(state.memory);
  els.memoryInfo.textContent = 'لا توجد معلومات محفوظة حالياً.';
  toast('تم مسح الذاكرة');
};

els.exportDataBtn.onclick = () => {
  const blob = new Blob([JSON.stringify(state.conversations, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `talha-ai-chats-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  toast('تم تصدير المحادثات');
};

els.clearAllConvsBtn.onclick = () => {
  if (!window.confirm('هل تريد حذف جميع المحادثات المحفوظة؟')) return;
  clearConversations();
  const conv = createConversationObject();
  state.conversations = [conv];
  state.currentConvId = conv.id;
  saveConversations(state.conversations, state.currentConvId);
  renderConvList();
  renderChat();
  toast('تم مسح جميع المحادثات');
};

// Prompt chips
document.querySelectorAll('.prompt-card').forEach((card) => {
  card.onclick = () => sendMessage(card.dataset.q);
});

// Delegated copy button for code blocks
els.chat.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-copy-code]');
  if (!btn) return;
  const code = btn.closest('.code-block')?.querySelector('code')?.textContent || '';
  await copyText(code);
  const label = btn.querySelector('span');
  if (label) {
    label.textContent = 'تم النسخ';
    setTimeout(() => { label.textContent = 'نسخ'; }, 1400);
  }
});

// Composer
els.prompt.addEventListener('input', () => {
  autoResizeTextarea();
  updateSendButton();
});
els.prompt.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !isMobile()) {
    e.preventDefault();
    if (!state.busy) sendMessage(els.prompt.value);
  }
});
els.form.addEventListener('submit', (e) => {
  e.preventDefault();
  if (state.busy) {
    abortActiveStream();
  } else {
    sendMessage(els.prompt.value);
  }
});

// Attachments
els.galleryBtn.onclick = () => els.galleryInput.click();
els.cameraBtn.onclick = () => els.cameraInput.click();
els.fileBtn.onclick = () => els.fileInput.click();
els.galleryInput.onchange = (e) => {
  const file = e.target.files?.[0];
  if (file) showImageAttachment(file);
};
els.cameraInput.onchange = (e) => {
  const file = e.target.files?.[0];
  if (file) showImageAttachment(file);
};
els.fileInput.onchange = async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const text = await file.text();
  state.attachedText = text.slice(0, 12000);
  state.attachedImage = null;
  state.attachedFileName = file.name;
  els.attachImg.classList.add('hidden');
  els.attachName.textContent = file.name;
  els.attachPreview.classList.remove('hidden');
  updateSendButton();
  els.prompt.focus();
};
els.removeAttach.onclick = clearAttachment;

// Speech Recognition
const recognizer = createSpeechRecognizer({
  onResult: (transcript) => sendMessage(transcript),
  onStateChange: (listening) => els.micBtn.classList.toggle('listening', listening),
});
if (recognizer) {
  els.micBtn.onclick = () => recognizer.toggle();
} else {
  els.micBtn.classList.add('hidden');
}

// Escape closes modals
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !els.settingsModal.classList.contains('hidden')) {
    closeSettings();
  }
});

/* ==================== Bootstrap ==================== */
function init() {
  buildPinPad();

  if (!state.conversations.length) {
    const conv = createConversationObject();
    state.conversations = [conv];
    state.currentConvId = conv.id;
  } else {
    const savedId = loadCurrentId();
    state.currentConvId = state.conversations.some((c) => c.id === savedId)
      ? savedId
      : state.conversations[0].id;
  }

  els.providerSelect.value = state.settings.provider || 'auto';
  updatePrivateUI();
  updateSetupUI();
  updateSendButton();
  renderConvList();
  renderChat();

  if (isMobile()) {
    els.sidebar.classList.remove('open');
  }

  detectPagesBackend().then((info) => {
    state.pagesBackend = info;
    updateSetupUI();
  });

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
}

init();
