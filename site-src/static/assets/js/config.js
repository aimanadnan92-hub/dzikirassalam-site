/*
  Site settings the team may change without touching the pages.
  Nothing here is secret: this file is public. Never put API keys or payment credentials here.
*/
window.ASSALAM_CONFIG = {
  // TikTok @rawatan.assalam live status. Set to "live" when a session starts, "offline" when it ends.
  // TikTok has no supported public LIVE-status API, so this is set by hand. If a status endpoint is
  // built later (returning {"status":"live"} or {"status":"offline"}), put its URL in `endpoint`:
  // the page calls it once on load and never polls.
  tiktokLive: {
    status: "offline",
    endpoint: null
  },

  // WhatsApp Group invite for TikTok Live announcements.
  whatsappGroupUrl: "https://chat.whatsapp.com/BvhJQwIugFgFlZB7ALGay7",

  // Confirmed TikTok Live schedule. While null, no times are shown. Example:
  // liveSchedule: { ms: "Setiap Khamis, 9:15 malam", en: "Every Thursday, 9:15pm" },
  liveSchedule: null,

  // Visitor analytics: self-hosted Umami at https://pulse.ahader.cloud (no cookies, no personal data).
  // Set umamiWebsiteId to null to switch analytics off. Event names: docs/WEBSITE-OPERATIONS.md.
  analytics: {
    umamiWebsiteId: "34edc7e8-f26d-4719-8819-715e660f7bb4",
    umamiScript: "https://pulse.ahader.cloud/insight.js"
  },

  // Booking and payment: "whatsapp" today. See docs/PAYMENTS.md before changing.
  // If you set an endpoint here or in tiktokLive, also add its origin to EXTRA_CONNECT_HOSTS in
  // site-src/build.py, or the browser's security policy will block the call.
  checkout: {
    mode: "whatsapp",
    endpoint: null
  },

  // Borang Program Khas (/borang-program-khas/), 21 Dis 2026. endpoint is the Google Apps Script web
  // app URL (docs/borang-program-khas/); while null the form stays closed. The bank details and QR are
  // shown to people paying, so they are public by design. groupUrl: the programme's WhatsApp Group,
  // or null to show a "Hubungi kami" button instead.
  programKhas: {
    endpoint: "https://script.google.com/macros/s/AKfycbw2Uhsor3lQT0Bo5FmCM4ohpkaL3mQsCo-CGe-MfmXWKgi4cNJN-wZx3w9H_TpVSg/exec",
    bankName: "Maybank",
    accountName: "DZIKIR ASSALAM WORLDWIDE",
    accountNumber: "5570 3665 0410",
    qrImage: "/assets/img/duitnow-qr-dzikir-assalam-600.webp",
    groupUrl: "https://chat.whatsapp.com/DZ0vZRGqbVi8PQrqXU05HF"
  }
};
