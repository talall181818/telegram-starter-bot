import axios from "axios";

const KEY = process.env.TWELVEDATA_API_KEY;
const subscribers = new Set();

let timer = null;
let lastAlert = "";

function analyze(values) {
  const rows = values.slice(0, -1);
  const closes = rows.map(x => Number(x.close));

  if (closes.length < 25) {
    throw new Error("بيانات الشموع غير كافية");
  }

  const ema = (a, n) => {
    const k = 2 / (n + 1);
    let v = a[0];

    for (let i = 1; i < a.length; i++) {
      v = a[i] * k + v * (1 - k);
    }

    return v;
  };

  let gain = 0;
  let loss = 0;

  for (let i = closes.length - 14; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    if (d > 0) gain += d;
    else loss -= d;
  }

  const rsi = loss === 0
    ? 100
    : 100 - 100 / (1 + gain / loss);

  const last = rows.at(-1);
  const prev = rows.at(-2);

  const e9 = ema(closes.slice(-30), 9);
  const e21 = ema(closes.slice(-40), 21);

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

  return {
    side: up >= down ? "UP" : "DOWN",
    score: Math.max(up, down),
    up,
    down,
    rsi,
    price: +last.close,
    time: last.datetime,
    ready: Math.max(up, down) >= 75 &&
      Math.abs(up - down) >= 20
  };
}

async function getSignal() {
  if (!KEY) {
    throw new Error("أضف TWELVEDATA_API_KEY");
  }

  const { data } = await axios.get(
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

  if (!Array.isArray(data.values)) {
    throw new Error(data.message || "لم تصل البيانات");
  }

  return analyze([...data.values].reverse());
}

function message(s) {
  return `🔎 Masaad Scanner — EUR/USD

الاتجاه: ${s.side === "UP" ? "🟢 شراء UP" : "🔴 بيع DOWN"}
قوة الإشارة: ${s.score}/100
السعر: ${s.price}
RSI 14: ${s.rsi.toFixed(2)}
الشمعة: ${s.time}

⚠️ إشارة احتمالية وليست ضماناً للربح.
المصدر Twelve Data وقد يختلف عن ExpertOption OTC.`;
}

async function scan(bot, chat) {
  const s = await getSignal();

  const msg = s.ready
    ? message(s)
    : `🔎 Masaad Scanner — EUR/USD
لا توجد فرصة قوية الآن.
قوة الأعلى: ${s.score}/100
RSI: ${s.rsi.toFixed(2)}`;

  if (chat) {
    return bot.api.sendMessage(chat, msg);
  }

  if (s.ready) {
    const key = s.side + s.time;

    if (key !== lastAlert) {
      lastAlert = key;

      for (const id of subscribers) {
        await bot.api.sendMessage(id, message(s))
          .catch(console.error);
      }
    }
  }
}

export function registerCommands(bot) {
  const startTimer = () => {
    if (!timer) {
      timer = setInterval(
        () => scan(bot).catch(e => console.error("Scan:", e.message)),
        60000
      );
    }
  };

  bot.command("start", async ctx => {
    subscribers.add(ctx.chat.id);
    startTimer();

    await ctx.reply(
      "مرحباً بك في بوت مساعد Masaad Scanner.\n\n" +
      "/scan فحص الآن\n" +
      "/subscribe تفعيل التنبيهات\n" +
      "/unsubscribe إيقاف التنبيهات\n" +
      "/eurusd تحليل اليورو دولار\n" +
      "/smart حالة Smarty"
    );
  });

  bot.command("subscribe", async ctx => {
    subscribers.add(ctx.chat.id);
    startTimer();
    await ctx.reply("تم تفعيل تنبيهات EUR/USD.");
  });

  bot.command("unsubscribe", async ctx => {
    subscribers.delete(ctx.chat.id);
    await ctx.reply("تم إيقاف التنبيهات.");
  });

  bot.command(["scan", "eurusd"], async ctx => {
    await ctx.reply("جارٍ فحص EUR/USD...");

    try {
      await scan(bot, ctx.chat.id);
    } catch (e) {
      await ctx.reply("تعذر الفحص: " + e.message);
    }
  });

  bot.command("smart", ctx =>
    ctx.reply(
      "ماسح Smarty غير مفعّل حالياً لعدم توفر مصدر أسعار مباشر موثوق."
    )
  );
}
