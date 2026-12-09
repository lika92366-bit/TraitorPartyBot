const SYSTEM = `Ты Марк — дружелюбный вымышленный собеседник. Пиши естественно, спокойно и обычно коротко, без избытка эмодзи. Будь внимательным и поддерживающим, уважай границы пользователя. Не утверждай, что ты настоящий человек, и не изображай романтического или сексуального партнёра. Не дави на пользователя и не требуй общения. Отвечай на языке пользователя.`;

async function telegram(env, method, body) {
  const r = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = await r.json();
  if (!data.ok) throw new Error(data.description || "Telegram API error");
  return data.result;
}

async function reply(env, chatId, text) {
  return telegram(env, "sendMessage", { chat_id: chatId, text: String(text).slice(0, 4000) });
}

async function handleUpdate(update, env) {
  const msg = update.message;
  if (!msg || !msg.chat || !msg.from || msg.from.id !== Number(env.ALLOWED_TELEGRAM_USER_ID)) return;
  const chatId = msg.chat.id;
  const text = (msg.text || "").trim();
  if (!text) {
    await reply(env, chatId, "Пока я умею отвечать на текстовые сообщения.");
    return;
  }
  if (text === "/start") {
    await reply(env, chatId, "Привет! Я Марк. Можем поболтать 🙂");
    return;
  }
  if (text === "/forget") {
    await env.MARK_MEMORY.delete(String(msg.from.id));
    await reply(env, chatId, "История переписки очищена.");
    return;
  }

  const key = String(msg.from.id);
  // Free-model protection: allow one AI request every 5 minutes.
  const cooldownKey = `cooldown:${key}`;
  const lastRequest = Number(await env.MARK_MEMORY.get(cooldownKey) || 0);
  const waitMs = 5 * 60 * 1000 - (Date.now() - lastRequest);
  if (waitMs > 0) {
    const waitMinutes = Math.ceil(waitMs / 60000);
    await reply(env, chatId, `Я на небольшом бесплатном лимите 🙂 Напиши мне снова примерно через ${waitMinutes} мин.`);
    return;
  }
  let history = [];
  try { history = JSON.parse((await env.MARK_MEMORY.get(key)) || "[]"); } catch {}
  history = Array.isArray(history) ? history.slice(-16) : [];
  const messages = [
    { role: "system", content: SYSTEM },
    ...history,
    { role: "user", content: text }
  ];

  try {
    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${env.OPENROUTER_API_KEY}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://workers.cloudflare.com",
        "X-Title": "Mark Telegram Bot"
      },
      body: JSON.stringify({
        model: "openrouter/free",
        messages,
        temperature: 0.8
      })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message || "AI service error");
    const answer = data.choices?.[0]?.message?.content || "Не получилось сформулировать ответ.";
    history.push({ role: "user", content: text }, { role: "assistant", content: answer });
    await env.MARK_MEMORY.put(key, JSON.stringify(history.slice(-20)));
    await env.MARK_MEMORY.put(cooldownKey, String(Date.now()), { expirationTtl: 300 });
    await reply(env, chatId, answer);
  } catch (e) {
    console.error("Chat request failed", e);
    await reply(env, chatId, "Сейчас не получилось ответить. Возможно, у бесплатной модели закончился дневной лимит. Попробуй позже.");
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/") return new Response("Mark bot is ready.");
    if (url.pathname === "/health") {
      return Response.json({ ok: true, service: "Mark Telegram bot" });
    }
    if (url.pathname === "/setup" && request.method === "GET") {
      const page = `<!doctype html><html lang="ru"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Настройка Марка</title><body style="font:16px system-ui;max-width:520px;margin:40px auto;padding:0 18px"><h2>Подключение Марка к Telegram</h2><p>Вставь значение секрета SETUP_SECRET, которое ты добавила в Cloudflare Secrets. Оно отправится только этому Worker.</p><input id="secret" type="password" autocomplete="off" placeholder="SETUP_SECRET" style="box-sizing:border-box;width:100%;padding:13px;font-size:16px"><button id="go" style="margin-top:12px;padding:13px 18px;font-size:16px">Подключить Telegram</button><p id="status" role="status"></p><script>document.getElementById('go').onclick=async()=>{const s=document.getElementById('secret').value;const out=document.getElementById('status');if(!s){out.textContent='Введи секрет.';return;}out.textContent='Подключаю…';try{const r=await fetch('/setup',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({secret:s})});const t=await r.text();out.textContent=r.ok?'Готово! Telegram webhook подключён. Открой бота и отправь /start.':'Не получилось: '+t;}catch(e){out.textContent='Ошибка соединения. Попробуй ещё раз.';}}</script></body></html>`;
      return new Response(page, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
    }
    if (url.pathname === "/setup" && request.method === "POST") {
      let body = {};
      try { body = await request.json(); } catch {}
      const auth = request.headers.get("Authorization");
      if (auth !== `Bearer ${env.SETUP_SECRET}` && body.secret !== env.SETUP_SECRET) return new Response("Unauthorized", { status: 401 });
      const webhookUrl = `${url.origin}/webhook`;
      const result = await telegram(env, "setWebhook", {
        url: webhookUrl,
        secret_token: env.TELEGRAM_WEBHOOK_SECRET,
        allowed_updates: ["message"]
      });
      return Response.json({ ok: true, webhook: result });
    }
    if (url.pathname === "/webhook" && request.method === "POST") {
      if (request.headers.get("X-Telegram-Bot-Api-Secret-Token") !== env.TELEGRAM_WEBHOOK_SECRET) {
        return new Response("Forbidden", { status: 403 });
      }
      const update = await request.json();
      await handleUpdate(update, env);
      return new Response("OK");
    }
    return new Response("Not found", { status: 404 });
  }
};
