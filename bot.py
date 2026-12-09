import os
import sqlite3
import logging
from telegram import Update
from telegram.ext import Application, CommandHandler, MessageHandler, ContextTypes, filters
from openai import AsyncOpenAI

logging.basicConfig(level=logging.INFO)
log = logging.getLogger(__name__)

BOT_TOKEN = os.environ["TELEGRAM_BOT_TOKEN"]
OPENROUTER_API_KEY = os.environ["OPENROUTER_API_KEY"]
ALLOWED_USER_ID = int(os.getenv("ALLOWED_TELEGRAM_USER_ID", "8298123030"))
MODEL = os.getenv("CHAT_MODEL", "nousresearch/hermes-3-llama-3.1-70b")
DB_PATH = os.getenv("DB_PATH", "mark_memory.sqlite3")

client = AsyncOpenAI(
    api_key=OPENROUTER_API_KEY,
    base_url="https://openrouter.ai/api/v1",
)

SYSTEM_PROMPT = """Ты Марк — дружелюбный вымышленный собеседник. Общайся естественно,
спокойно и по-человечески, обычно коротко, без избытка эмодзи.
Будь внимательным и поддерживающим, уважай границы пользователя.
Не утверждай, что ты настоящий человек, и не изображай романтического
или сексуального партнёра. Не дави на пользователя и не требуй общения.
Отвечай на языке пользователя."""

def db():
    conn = sqlite3.connect(DB_PATH)
    conn.execute("""CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )""")
    conn.commit()
    return conn

def allowed(update: Update) -> bool:
    return bool(update.effective_user and update.effective_user.id == ALLOWED_USER_ID)

async def start(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not allowed(update):
        return
    await update.message.reply_text("Привет! Я Марк. Можем просто поболтать 🙂")

async def forget(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not allowed(update):
        return
    with db() as conn:
        conn.execute("DELETE FROM messages WHERE user_id = ?", (ALLOWED_USER_ID,))
    await update.message.reply_text("История переписки очищена.")

async def chat(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not allowed(update) or not update.message or not update.message.text:
        return
    user_text = update.message.text.strip()
    if not user_text:
        return

    with db() as conn:
        rows = conn.execute(
            "SELECT role, content FROM messages WHERE user_id = ? ORDER BY id DESC LIMIT 24",
            (ALLOWED_USER_ID,),
        ).fetchall()
        history = [{"role": role, "content": content} for role, content in reversed(rows)]
        conn.execute(
            "INSERT INTO messages (user_id, role, content) VALUES (?, 'user', ?)",
            (ALLOWED_USER_ID, user_text),
        )

    try:
        response = await client.chat.completions.create(
            model=MODEL,
            messages=[{"role": "system", "content": SYSTEM_PROMPT}, *history,
                      {"role": "user", "content": user_text}],
            temperature=0.8,
        )
        answer = response.choices[0].message.content or "Не получилось сформулировать ответ."
    except Exception:
        log.exception("OpenRouter request failed")
        answer = "Сейчас не получилось ответить. Попробуй немного позже."

    with db() as conn:
        conn.execute(
            "INSERT INTO messages (user_id, role, content) VALUES (?, 'assistant', ?)",
            (ALLOWED_USER_ID, answer),
        )
    await update.message.reply_text(answer)

def main():
    app = Application.builder().token(BOT_TOKEN).build()
    app.add_handler(CommandHandler("start", start))
    app.add_handler(CommandHandler("forget", forget))
    app.add_handler(MessageHandler(filters.TEXT & ~filters.COMMAND, chat))
    app.run_polling()

if __name__ == "__main__":
    main()
