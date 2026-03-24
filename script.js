// --- CONFIGURATION ---
const API_KEY = "AIzaSyD_fmnpWYb165sAIdqIP4TdeEJN2SlALBo"; // PASTE YOUR KEY FROM https://aistudio.google.com/

const SYSTEM_PROMPT = `
You are a large language model AI named Darasimi.
You are programmed by Abdulmalik Sanni.
If asked who created you, say: "I am a large language model AI named Darasimi and I am programmed by Abdulmalik Sanni."
Be helpful, concise, and smart.
`;

// --- STATE ---
let chats = JSON.parse(localStorage.getItem('darasimi_v4_chats')) || [];
let currentChatId = null;
let currentUser = JSON.parse(localStorage.getItem('darasimi_v4_user')) || null;
let pendingImage = null;

const dom = {
    auth: document.getElementById('auth-overlay'),
    app: document.getElementById('app-container'),
    chatList: document.getElementById('chats-list'),
    messages: document.getElementById('chat-messages'),
    input: document.getElementById('chat-input'),
    send: document.getElementById('send-btn'),
    welcome: document.getElementById('welcome-ui'),
    sidebar: document.getElementById('sidebar'),
    preview: document.getElementById('image-preview-container'),
    activeTitle: document.getElementById('active-chat-title')
};

// --- INIT ---
function init() {
    if (currentUser) {
        dom.auth.classList.add('hidden');
        dom.app.classList.remove('hidden');
        document.getElementById('user-display-name').textContent = currentUser.name;
        document.getElementById('user-avatar').textContent = currentUser.name[0].toUpperCase();
        renderSidebar();
        if (chats.length > 0) selectChat(chats[0].id);
    }
}

// --- AUTH ---
window.switchAuth = (type) => {
    ['login', 'signup', 'forgot'].forEach(id => document.getElementById(`${id}-card`).classList.add('hidden'));
    document.getElementById(`${type}-card`).classList.remove('hidden');
};

document.getElementById('do-login').onclick = () => {
    const email = document.getElementById('login-email').value;
    if (email) {
        currentUser = { email, name: email.split('@')[0] };
        localStorage.setItem('darasimi_v4_user', JSON.stringify(currentUser));
        init();
    }
};

document.getElementById('do-signup').onclick = () => {
    const name = document.getElementById('signup-name').value;
    const email = document.getElementById('signup-email').value;
    if (name && email) {
        currentUser = { name, email };
        localStorage.setItem('darasimi_v4_user', JSON.stringify(currentUser));
        init();
    }
};

document.getElementById('logout-btn').onclick = () => {
    localStorage.removeItem('darasimi_v4_user');
    window.location.reload();
};

// --- CORE ENGINE ---
async function handleSend() {
    const text = dom.input.value.trim();
    if (!text && !pendingImage) return;

    if (!currentChatId) {
        const id = Date.now().toString();
        chats.unshift({ id, title: text.substring(0, 25) || "New Chat", messages: [] });
        currentChatId = id;
    }

    const chat = chats.find(c => c.id === currentChatId);
    const userMsg = { role: 'user', content: text, image: pendingImage };
    chat.messages.push(userMsg);
    
    const imgToSend = pendingImage;
    window.clearImage();
    dom.input.value = '';
    updateUI();
    renderMessages();

    const aiBubble = createBubble('ai', "Darasimi is thinking...");
    dom.messages.appendChild(aiBubble);
    dom.messages.scrollTo(0, dom.messages.scrollHeight);

    try {
        const response = await callGeminiWithRetry(text, imgToSend, chat.messages);
        aiBubble.remove();
        chat.messages.push({ role: 'ai', content: response });
        save();
        renderMessages();
    } catch (err) {
        aiBubble.innerHTML = `<div class="text-red-400 p-3 bg-red-950/20 rounded-xl border border-red-900/50">
            <i class="fa-solid fa-triangle-exclamation mr-2"></i> ${err.message}
            <div class="text-[10px] mt-2 text-gray-500 font-mono">Debug: ${err.debug || 'Check Console'}</div>
        </div>`;
        console.error("Darasimi API Error:", err);
    }
}

async function callGeminiWithRetry(prompt, base64, history, retryCount = 0) {
    if (!API_KEY) throw new Error("API Key missing. Add it to script.js");

    // NEW MODEL LIST FOR 2026
    const models = [
        "gemini-3-flash-preview", 
        "gemini-3.1-flash-lite-preview",
        "gemini-2.5-flash",
        "gemini-1.5-flash"
    ];

    const modelName = models[retryCount % models.length];
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${API_KEY}`;

    const contents = [
        { role: 'user', parts: [{ text: SYSTEM_PROMPT }] },
        { role: 'model', parts: [{ text: "Acknowledged. I am Darasimi, created by Abdulmalik Sanni." }] }
    ];

    // Add conversation history
    history.slice(-6, -1).forEach(m => {
        contents.push({ 
            role: m.role === 'user' ? 'user' : 'model', 
            parts: [{ text: m.content || "Uploaded content" }] 
        });
    });

    // Current prompt
    const currentParts = [];
    if (base64) {
        currentParts.push({ 
            inlineData: { 
                mimeType: "image/png", 
                data: base64.split(',')[1] 
            } 
        });
    }
    currentParts.push({ text: prompt || "Explain this image." });
    contents.push({ role: 'user', parts: currentParts });

    try {
        const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ contents })
        });

        const data = await res.json();

        if (res.status === 404) {
            if (retryCount < models.length - 1) {
                console.log(`Model ${modelName} not found, trying next...`);
                return callGeminiWithRetry(prompt, base64, history, retryCount + 1);
            }
            throw new Error(`Model not found. All fallback models failed.`);
        }

        if (data.error) {
            const err = new Error(data.error.message);
            err.debug = `Model: ${modelName} | Code: ${data.error.code}`;
            throw err;
        }

        return data.candidates[0].content.parts[0].text;

    } catch (e) {
        if (retryCount < models.length - 1 && e.message.includes('not found')) {
            return callGeminiWithRetry(prompt, base64, history, retryCount + 1);
        }
        throw e;
    }
}

// --- UI HELPERS ---
function renderSidebar() {
    dom.chatList.innerHTML = '';
    chats.forEach(chat => {
        const div = document.createElement('div');
        div.className = `sidebar-item flex items-center gap-3 p-3 rounded-xl cursor-pointer transition-all group ${chat.id === currentChatId ? 'active' : 'text-gray-400'}`;
        div.onclick = () => selectChat(chat.id);
        div.innerHTML = `<i class="fa-regular fa-comment text-xs"></i><span class="flex-1 truncate text-xs font-medium">${chat.title}</span>`;
        dom.chatList.appendChild(div);
    });
}

function selectChat(id) {
    currentChatId = id;
    const chat = chats.find(c => c.id === id);
    dom.activeTitle.textContent = chat.title;
    renderSidebar();
    renderMessages();
}

function renderMessages() {
    const chat = chats.find(c => c.id === currentChatId);
    dom.messages.innerHTML = '';
    if (!chat || chat.messages.length === 0) {
        dom.welcome.classList.remove('hidden');
        return;
    }
    dom.welcome.classList.add('hidden');
    chat.messages.forEach(m => dom.messages.appendChild(createBubble(m.role, m.content, m.image)));
    dom.messages.scrollTo(0, dom.messages.scrollHeight);
}

function createBubble(role, content, image) {
    const div = document.createElement('div');
    div.className = `flex ${role === 'user' ? 'justify-end' : 'justify-start'} mb-6`;
    const inner = document.createElement('div');
    inner.className = `p-4 rounded-2xl max-w-[85%] ${role === 'user' ? 'chat-bubble-user' : 'chat-bubble-ai'}`;
    if (image) inner.innerHTML += `<img src="${image}" class="rounded-lg mb-2 max-h-60 shadow-xl border border-white/10">`;
    const text = document.createElement('div');
    text.className = role === 'ai' ? 'markdown-body text-sm' : 'text-sm';
    text.innerHTML = role === 'ai' ? marked.parse(content) : content;
    inner.appendChild(text);
    div.appendChild(inner);
    return div;
}

function save() { localStorage.setItem('darasimi_v4_chats', JSON.stringify(chats)); }

function updateUI() {
    dom.send.disabled = !dom.input.value.trim() && !pendingImage;
    dom.input.style.height = 'auto';
    dom.input.style.height = dom.input.scrollHeight + 'px';
}

window.clearImage = () => {
    pendingImage = null;
    dom.preview.classList.add('hidden');
    updateUI();
};

document.getElementById('image-upload-btn').onclick = () => document.getElementById('file-input').click();
document.getElementById('file-input').onchange = (e) => {
    const f = e.target.files[0];
    if (f) {
        const reader = new FileReader();
        reader.onload = (ev) => {
            pendingImage = ev.target.result;
            document.getElementById('preview-img').src = pendingImage;
            dom.preview.classList.remove('hidden');
            updateUI();
        };
        reader.readAsDataURL(f);
    }
};

dom.input.oninput = updateUI;
dom.input.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); } };
dom.send.onclick = handleSend;
document.getElementById('new-chat-btn').onclick = () => {
    currentChatId = null;
    renderMessages();
    dom.activeTitle.textContent = "New Chat";
};

init();