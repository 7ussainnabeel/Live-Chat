import { io, Socket } from 'socket.io-client';

interface WidgetConfig {
  siteKey: string;
  companyName: string;
  agentsOnline: boolean;
  collectVisitorInfo: boolean;
  requireConsent: boolean;
  branding: {
    primaryColor?: string;
    logoUrl?: string;
    welcomeMessage?: string;
    offlineMessage?: string;
  };
}

interface WidgetMessage {
  id: string;
  senderType: string;
  content: string;
  createdAt: string;
}

(function initOmniChatWidget() {
  const script = document.currentScript as HTMLScriptElement | null;
  const siteKey = script?.getAttribute('data-site-key') || '';
  const apiUrl = (script?.getAttribute('data-api-url') || window.location.origin).replace(/\/$/, '');
  if (!siteKey) return;

  const visitorKey = `omnichat_visitor_${siteKey}`;
  let visitorId = localStorage.getItem(visitorKey);
  if (!visitorId) {
    visitorId = 'vis_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    localStorage.setItem(visitorKey, visitorId);
  }

  const host = document.createElement('div');
  host.id = 'omnichat-widget-root';
  document.body.appendChild(host);
  const shadow = host.attachShadow({ mode: 'open' });

  let isOpen = false;
  let config: WidgetConfig | null = null;
  let messages: WidgetMessage[] = [];
  let socket: Socket | null = null;
  let conversationId: string | null = null;
  let consentGiven = !localStorage.getItem(`omnichat_consent_${siteKey}`) ? false : true;

  const render = () => {
    const color = config?.branding?.primaryColor || '#2563EB';
    shadow.innerHTML = `
      <style>
        :host { all: initial; font-family: system-ui, -apple-system, sans-serif; }
        .launcher {
          position: fixed; bottom: 20px; right: 20px; z-index: 999999;
          width: 56px; height: 56px; border-radius: 9999px; border: none;
          background: ${color}; color: #fff; cursor: pointer;
          box-shadow: 0 8px 24px rgba(0,0,0,0.2); font-size: 22px;
        }
        .panel {
          position: fixed; bottom: 88px; right: 20px; z-index: 999999;
          width: 360px; max-width: calc(100vw - 32px); height: 500px;
          background: #fff; color: #0f172a; border-radius: 16px;
          box-shadow: 0 12px 36px rgba(0,0,0,0.18); display: ${isOpen ? 'flex' : 'none'};
          flex-direction: column; overflow: hidden; border: 1px solid #e2e8f0;
        }
        .header {
          background: ${color}; color: #fff; padding: 14px 16px;
          display: flex; justify-content: space-between; align-items: center;
        }
        .messages { flex: 1; padding: 12px; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; background: #f8fafc; }
        .msg { max-width: 80%; padding: 8px 12px; border-radius: 12px; font-size: 13px; line-height: 1.4; }
        .msg.customer { align-self: flex-end; background: ${color}; color: #fff; }
        .msg.agent { align-self: flex-start; background: #fff; border: 1px solid #e2e8f0; }
        .form { padding: 10px; border-top: 1px solid #e2e8f0; display: flex; gap: 6px; background: #fff; }
        .input { flex: 1; padding: 8px 10px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 13px; }
        .send { background: ${color}; color: #fff; border: none; border-radius: 8px; padding: 8px 14px; cursor: pointer; font-size: 13px; }
      </style>
      <div class="panel">
        <div class="header">
          <div>
            <div style="font-weight:700;font-size:14px">${config?.companyName || 'Live Support'}</div>
            <div style="font-size:11px;opacity:0.9">${config?.agentsOnline ? 'Online now' : 'We reply as soon as possible'}</div>
          </div>
          <button id="close-btn" style="background:none;border:none;color:#fff;cursor:pointer;font-size:18px">×</button>
        </div>
        <div class="messages" id="msg-list">
          <div class="msg agent">${
            config?.agentsOnline
              ? config?.branding?.welcomeMessage || 'Hi! How can we help you today?'
              : config?.branding?.offlineMessage || 'Leave us a message and we will get back to you.'
          }</div>
          ${messages
            .map(
              (m) =>
                `<div class="msg ${m.senderType === 'CUSTOMER' ? 'customer' : 'agent'}">${m.content.replace(/</g, '&lt;')}</div>`,
            )
            .join('')}
        </div>
        ${
          config?.requireConsent && !consentGiven
            ? `<div style="padding:12px;background:#fff;border-top:1px solid #e2e8f0;font-size:12px;">
                 <p style="margin:0 0 8px 0;">By chatting, you consent to our support privacy notice.</p>
                 <button id="consent-btn" class="send" style="width:100%">Accept & Start Chat</button>
               </div>`
            : `<form class="form" id="chat-form">
                 <input class="input" id="chat-input" placeholder="Write a message..." />
                 <button class="send" type="submit">Send</button>
               </form>`
        }
      </div>
      <button class="launcher" id="launcher-btn">💬</button>
    `;

    shadow.getElementById('launcher-btn')?.addEventListener('click', () => {
      isOpen = !isOpen;
      render();
    });
    shadow.getElementById('close-btn')?.addEventListener('click', () => {
      isOpen = false;
      render();
    });
    shadow.getElementById('consent-btn')?.addEventListener('click', () => {
      consentGiven = true;
      localStorage.setItem(`omnichat_consent_${siteKey}`, '1');
      render();
    });
    shadow.getElementById('chat-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = shadow.getElementById('chat-input') as HTMLInputElement | null;
      const text = input?.value.trim();
      if (!text) return;
      input!.value = '';

      const res = await fetch(`${apiUrl}/api/widget/${siteKey}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          visitorId,
          content: text,
          consentGiven: true,
          clientMessageId: `${visitorId}_${Date.now()}`,
        }),
      });
      const data = (await res.json()) as { conversation?: { id: string }; message?: WidgetMessage };
      if (data.conversation?.id && !conversationId) {
        conversationId = data.conversation.id;
        connectSocket(conversationId);
      }
      if (data.message) {
        messages.push(data.message);
        render();
      }
    });
  };

  const connectSocket = (convId: string) => {
    if (socket) return;
    socket = io(`${apiUrl}/ws`, {
      auth: { siteKey, conversationId: convId },
      transports: ['websocket', 'polling'],
    });
    socket.on('message:created', (msg: WidgetMessage) => {
      if (!messages.some((m) => m.id === msg.id)) {
        messages.push(msg);
        render();
      }
    });
  };

  Promise.all([
    fetch(`${apiUrl}/api/widget/${siteKey}/config`).then((r) => (r.ok ? r.json() : null)),
    fetch(`${apiUrl}/api/widget/${siteKey}/history/${visitorId}`).then((r) => (r.ok ? r.json() : null)),
  ]).then(([cfg, hist]) => {
    config = cfg;
    if (hist?.id) {
      conversationId = hist.id;
      messages = hist.messages || [];
      connectSocket(hist.id);
    }
    render();
  });
})();
