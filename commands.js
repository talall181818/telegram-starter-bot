
import axios from "axios";
import { InlineKeyboard } from "grammy";

const KEY = process.env.TWELVEDATA_API_KEY;

function menu() {
  return new InlineKeyboard()
    .text("💱 EUR/USD", "eurusd").row()
    .text("📊 Smarty", "smarty").row()
    .text("📈 AI Index", "ai");
}

function durations() {
  return new InlineKeyboard()
    .text("30 ثانية", "time:30")
    .text("60 ثانية", "time:60")
    .text("120 ثانية", "time:120").row()
    .text("رجوع", "menu");
}

function ema(values, period) {
  const k = 2 / (period + 1);
  let result = values[0];

  for (let i = 1; i < values.length; i++) {
    result = values[i] * k + result * (1 - k);
  }

  return result;
}

function analyze(values) {
  const rows = values.slice(0, -1);
  const closes = rows.map(x => Number(x.close));

  if (closes.length < 25) {
    throw new Error("بيانات الشموع غير كافية");
  }

  const e9 = ema(closes.slice(-30), 9);
  const e21 = ema(closes.slice(-40), 21);

  let gain = 0;
  let loss = 0;

  for (let i = closes.length - 14; i < closes.length; i++) {
    const change = closes[i] - closes[i - 1];

    if (change > 0) gain += change;
    else loss -= change;
  }

  const rsi = loss === 0
    ? 100
    : 100 - 100 / (1 + gain / loss);

  const last = rows.at(-1);
  const prev = rows.at(-2);

  let up = 0;
  let down = 0;

  if (e9 > e21) up += 25;
  if (e9 < e21) down += 25;

  if (+last.close > e9) up += 15;
  if (+last.close < e9) down += 15;

  if (+last.close > +last.open) up += 15;
  if (+last.close < +last.open) down += 15;

  if (+last.high > +prev.high) up += 20;
  if (+last.low < +prev.low) down += 20;

  if (rsi >= 50 && rsi <= 68) up += 15;
  if (rsi <= 50 && rsi >= 32) down += 15;

  if (rsi < 30) up += 10;
  if (rsi > 70) down += 10;

  const ready =
    Math.max(up, down) >= 75 &&
    Math.abs(up - down) >= 20;

  return {
    up,
    down,
    rsi,
    price: +last.close,
    side: up > down ? "شراء UP" : "بيع DOWN",
    ready
  };
}

async function getEURUSD() {
  if (!KEY) {
    throw new Error("مفتاح Twelve Data غير موجود");
  }

  const response = await axios.get(
    "https://api.twelvedata.com/time_series",
    {
      params: {
        symbol: "EUR/USD",
        interval: "1min",
        outputsize: 60,
        apikey: KEY
      },
      timeout: 15000
    }
  );

  if (!Array.isArray(response.data.values)) {
    throw new Error(
      response.data.message || "تعذر جلب الأسعار"
    );
  }

  const values = [...response.data.values].reverse();

  return analyze(values);
}

export function registerCommands(bot) {

  bot.command("start", async ctx => {
    await ctx.reply(
      "🤖 أهلاً بك في Masaad Scanner\n\nاختر السوق:",
      { reply_markup: menu() }
    );
  });

  bot.command("help", async ctx => {
    await ctx.reply(
      "اختر السوق ثم مدة التحليل.\nالبوت يعطي إشارات احتمالية فقط ولا ينفذ صفقات."
    );
  });

  bot.command("ping", async ctx => {
    await ctx.reply("🟢 Masaad يعمل بنجاح");
  });

  bot.callbackQuery("menu", async ctx => {
    await ctx.answerCallbackQuery();

    await ctx.editMessageText(
      "اختر السوق للتحليل:",
      { reply_markup: menu() }
    );
  });

  bot.callbackQuery("eurusd", async ctx => {
    await ctx.answerCallbackQuery();

    await ctx.editMessageText(
      "💱 EUR/USD\nاختر مدة التحليل:",
      { reply_markup: durations() }
    );
  });

  bot.callbackQuery("smarty", async ctx => {
    await ctx.answerCallbackQuery();

    await ctx.editMessageText(
      "📊 Smarty\nمصدر الأسعار المباشر غير مربوط حالياً.",
      { reply_markup: menu() }
    );
  });

  bot.callbackQuery("ai", async ctx => {
    await ctx.answerCallbackQuery();

    await ctx.editMessageText(
      "📈 AI Index\nمصدر الأسعار المباشر غير مربوط حالياً.",
      { reply_markup: menu() }
    );
  });

  bot.callbackQuery(/^time:(30|60|120)$/, async ctx => {
    await ctx.answerCallbackQuery();

    const seconds = ctx.callbackQuery.data.split(":")[1];

    await ctx.editMessageText("⏳ جارٍ تحليل EUR/USD...");

    try {
      const result = await getEURUSD();

      const direction = result.ready
        ? result.side
        : "انتظار";

      await ctx.editMessageText(
        `🤖 Masaad Scanner\n\n` +
        `💱 السوق: EUR/USD\n` +
        `📊 الاتجاه: ${direction}\n\n` +
        `🟢 قوة الشراء: ${result.up}/100\n` +
        `🔴 قوة البيع: ${result.down}/100\n` +
        `💰 السعر: ${result.price}\n` +
        `📉 RSI: ${result.rsi.toFixed(2)}\n` +
        `⏱ المدة المختارة: ${seconds} ثانية\n\n` +
        `⚠️ إشارة احتمالية وليست ضماناً للربح.\n` +
        `المصدر Twelve Data وليس ExpertOption OTC.`,
        { reply_markup: menu() }
      );

    } catch (error) {
      await ctx.editMessageText(
        "❌ تعذر التحليل:\n" + error.message,
        { reply_markup: menu() }
      );
    }
  });
}
