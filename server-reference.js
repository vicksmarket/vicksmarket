// مرجع تنفيذ الخادم (Node + Express). الواجهة ترسل النية فقط؛ كل الحسابات والصلاحيات هنا.
// شغّل الواجهة على هذا الخادم بضبط VICKS_API_CONFIG: { enabled: true, baseUrl: 'https://your-api' }
const express = require('express');
const app = express();
app.use(express.json());

const MAX_POINTS_PER_PURCHASE = 2500;
const MAX_POINTS_BALANCE = 5000;
const PACKS = [{ points: 500, price: 375 }, { points: 250, price: 200 }, { points: 100, price: 85 }, { points: 50, price: 45 }];
const CATALOG = {            // أسعار كل البنود تُقرأ من هنا فقط (لا من الواجهة)
  verification: (p) => 0,     // اربطها بجداول الخطط الفعلية
  special_id: () => 0, mall_publish_plan: () => 0, mall_subscription: () => 0,
  product_quota: () => 0, story_quota: () => 0,
};
const priceFor = (points) => {
  let rem = points, total = 0;
  for (const k of PACKS) { const n = Math.floor(rem / k.points); total += n * k.price; rem -= n * k.points; }
  return total + rem;
};

// استبدل بـ: التحقق من الجلسة/JWT وقاعدة البيانات الحقيقية (مع معاملات atomic)
const requireAuth = (req, res, next) => { if (!req.user) return res.status(401).json({ ok: false, error: 'غير مصرح' }); next(); };

app.post('/api/secure/action', requireAuth, async (req, res) => {
  const { type, payload = {} } = req.body;
  const merchant = await db.getMerchant(req.user.id);          // الصلاحية: التاجر يعدّل حسابه فقط
  switch (type) {
    case 'buy_points': {
      const pts = Math.floor(Number(payload.points));
      if (!(pts > 0) || pts > MAX_POINTS_PER_PURCHASE) return res.json({ ok: false, error: 'الحد الأقصى للشراء في العملية الواحدة هو 2,500 نقطة' });
      if (merchant.points + pts > MAX_POINTS_BALANCE) return res.json({ ok: false, error: 'تجاوز الحد الأقصى لرصيد النقاط' });
      const priceEgp = priceFor(pts);
      // تحقق من الدفع الفعلي (بوابة الدفع/المحفظة) قبل إضافة النقاط
      await db.chargeAndCredit(merchant.id, { method: payload.method, priceEgp, pts });
      return res.json({ ok: true, priceEgp, profile: await db.profile(merchant.id) });
    }
    case 'spend_points': {
      const cost = CATALOG[payload.item?.type]?.(payload.item);
      if (cost == null) return res.json({ ok: false, error: 'بند غير معروف' });
      if (merchant.points < cost) return res.json({ ok: false, error: 'رصيد النقاط غير كافٍ' });
      await db.spendAndGrant(merchant.id, cost, payload.item);   // خصم + منح الميزة في معاملة واحدة
      return res.json({ ok: true, profile: await db.profile(merchant.id) });
    }
    case 'publish_product': {
      const pct = Number(payload.discountPercent) || 0;
      const base = Math.max(1, Number(payload.price) || 1);
      const price = pct > 0 && pct < 100 ? Math.max(1, Math.round(base * (1 - pct / 100))) : base;
      const cost = await db.publishCost(payload.shelf);
      if (merchant.points < cost) return res.json({ ok: false, error: 'رصيد النقاط غير كافٍ' });
      const product = await db.publishProduct(merchant.id, { ...payload, price, originalPrice: base, discountPercent: pct }, cost);
      return res.json({ ok: true, product, profile: await db.profile(merchant.id) });
    }
    default: return res.status(400).json({ ok: false, error: 'عملية غير مدعومة' });
  }
});
app.listen(3000);
