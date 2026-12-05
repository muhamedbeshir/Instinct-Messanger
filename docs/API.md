# API و Webhooks للعملاء

## مفاتيح API

من `/app/#/integrations` ← **مفاتيح API** ← **مفتاح جديد**. المفتاح بيظهر مرة واحدة، شكله `im_...`.

كل الطلبات:

```
Authorization: Bearer im_xxxxxxxx
```

المفتاح مربوط بمتجر واحد، وبيقف لو الاشتراك مش نشط أو المفتاح اتلغى.

## نقاط النهاية

| Method | Path | الوصف |
|---|---|---|
| GET | `/api/v1/me` | بيانات المتجر وحالة الاشتراك |
| GET | `/api/v1/products?limit=200` | المنتجات المتاحة |
| GET | `/api/v1/orders?status=&q=&limit=` | الأوردرات |
| GET | `/api/v1/orders/:number` | أوردر واحد برقمه |
| PATCH | `/api/v1/orders/:number` | تحديث `status`, `notes`, `shipping_company`, `tracking_number` |

مثال:

```bash
curl -H "Authorization: Bearer im_xxx" https://bot.example.com/api/v1/orders?status=جديد
```

## Webhooks

من `/app/#/integrations` ← إعدادات الإشعارات: حط `order_webhook_url` و`order_webhook_secret`.

كل حدث بيتبعت `POST` JSON، ولو فيه سر بيتبعت في الهيدر `x-webhook-secret` وفي الجسم `secret`.

الأحداث:

- `order.created` — عند إنشاء أوردر (من صفحة الأوردر أو البوت)
- `order.updated` — تغيير حالة/بيانات الأوردر
- `order.refunded` — استرداد/مرتجع

شكل الجسم (مختصر):

```json
{
  "event": "order.created",
  "number": "ORD-1001",
  "created_at": "2026-12-05T10:00:00.000Z",
  "customer": { "name": "...", "phone": "...", "governorate": "...", "address": "..." },
  "items": [{ "name": "...", "qty": 1, "unit_price": 900, "line_total": 900 }],
  "subtotal": 900, "discount": 0, "tax": 0, "shipping": 45, "total": 945,
  "status": "جديد", "tracking": { "company": "", "number": "" },
  "invoice_no": "INV-1001", "currency": "EGP"
}
```

> الـ Webhook بيتبعت من طابور المهام مع إعادة محاولة، فلو نظامك رجّع خطأ هيعيد تاني.
