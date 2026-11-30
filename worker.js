export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "POST" && url.pathname === "/api/pattern-alert") {
      try {
        const data = await request.json();
        const patternText = Array.isArray(data.pattern)
          ? data.pattern.join(" -> ")
          : String(data.pattern || "");

        const message =
          `🔐 تنبيه نمط دخول المالك والأدمن (vicksmarket)\n` +
          `النمط (3 خانات): ${patternText}\n` +
          `الوقت: ${data.timestamp || new Date().toISOString()}`;

        const token = env.TELEGRAM_TC || env.TELEGRAM_TOKEN;
        const chatId = env.CHAT_ID;

        if (!token || !chatId) {
          return new Response(
            JSON.stringify({ ok: false, error: "Missing TELEGRAM_TC or CHAT_ID" }),
            { status: 500, headers: { "Content-Type": "application/json" } }
          );
        }

        const tgRes = await fetch(
          `https://api.telegram.org/bot${token}/sendMessage`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              chat_id: chatId,
              text: message,
            }),
          }
        );

        const tgData = await tgRes.json();
        return new Response(JSON.stringify({ ok: tgRes.ok, tgData }), {
          status: tgRes.ok ? 200 : 500,
          headers: { "Content-Type": "application/json" },
        });
      } catch (err) {
        return new Response(JSON.stringify({ ok: false, error: err.message }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        });
      }
    }

    return env.ASSETS
      ? env.ASSETS.fetch(request)
      : new Response("Not found", { status: 404 });
  },
};
