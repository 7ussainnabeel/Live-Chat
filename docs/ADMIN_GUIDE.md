# Administrator & Channel Integration Guide

## Channel Setup
1. **WAHA (Self-Hosted WhatsApp)**: Add a `WAHA` connection with your WAHA server URL, API key, and session name. Click **Show WAHA QR** in Integrations to pair WhatsApp. Credentials are encrypted with AES-256-GCM on the backend and never exposed to clients.
2. **Official WhatsApp Business Cloud API**: Configure `phoneNumberId`, `accessToken`, `verifyToken`, and `appSecret`. Point Meta webhook to `https://YOUR_DOMAIN/api/webhooks/meta/<connectionId>`.
3. **Instagram Messaging & Facebook Messenger**: Configure Meta OAuth Page/IG access token and `appSecret` using the same Meta webhook endpoint.
4. **TikTok Business Messaging**: Requires approved TikTok Business Messaging API access (`im.chat.read`, `im.chat.write`) and `businessId`. Unapproved accounts cannot send or receive DMs; unofficial scraping is intentionally not supported.
5. **Website Live Chat Widget**: Create a `WEB_WIDGET` connection and copy the `<script src=".../widget.js" data-site-key="...">` snippet into your website.

## AI Operating Modes & Emergency Shutdown
- **Fully Automatic**: AI answers incoming messages using RAG knowledge bases and escalates on low confidence or handover keywords.
- **AI Copilot**: AI drafts suggested replies and pushes them to human agents via Socket.IO without sending automatically.
- **Human Only**: Automatic AI replies are disabled.
- **Hybrid**: AI handles initial messages and automatically pauses as soon as a human agent replies or takes ownership.
- **Emergency AI Shutdown**: Available in **Settings** to immediately halt all AI replies across the organization.
