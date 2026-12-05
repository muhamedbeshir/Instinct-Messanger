# ملف مراجعة ميتا (App Review) لتطبيق Viking Store: ماسنجر وإنستجرام وواتساب

> الشرح بالعربي، والنصوص الإنجليزي بتتلزق في ميتا زي ما هي.
> **الحالة يوم 29 نوفمبر 2026 (اتراجعت على لوحة ميتا والسيرفر): المسودة فيها الـ 10 بنود ومكتوب عليها Not submitted.** الـ Business (VikingStore) موثّق، والتطبيق Published.
> على السيرفر (30 نوفمبر): المتجر التجريبي رقم 1 عليه ماسنجر متوصل وبيرد بجد، ومفيش إنستجرام ولا أوردرات. متجر المراجع رقم 2 (`فايكنج`) اتعمل، على باقة **أعمال** ومدفوع لحد 1 يوليو 2027 (الخطوتين 1 و 2 في قسم 4 تمام)، وفيه 5 منتجات بصورها من موقع فايكنج (قسم `ملابس`) ورسالة التحويل بالعربي والإنجليزي. لسه من غير قنوات، و"الشخصية والتعليمات" (قسم 4 خطوة 4) ما اتغيرتش.
> **إعادة المراسلة على السيرفر من 30 نوفمبر، واتجربت بميتا مزيّفة بس.** النصوص (قسم 3) وخطوات المراجع (قسم 5) والفيديو (قسم 7) بتذكرها، فلازم تتجرب بإرسال حقيقي قبل التقديم. سطرها في صفحة الخصوصية اتضاف في الملف المحلي (1 ديسمبر)، ولسه ما اترفعش.
> **القرار:** نقدم التلات قنوات.
> ما تدوسش Next ولا Submit قبل ما قسم 1 يخلص. الإرسال معناه موافقتك على شروط ميتا (Platform Onboarding Terms).

## 1. قبل التقديم (بالترتيب)

| # | المطلوب | على مين | تم؟ |
|---|---|---|---|
| 1 | صفحتين `/privacy` و `/data-deletion` على السيرفر، ورابطهم في App settings ← Basic | Claude | ✅ |
| 2 | الصلاحيات في مسودة المراجعة (قسم 3) | Claude | ✅ |
| 3 | إضافة `pages_read_engagement` للـ Configuration (قسم 2) | Claude بعد موافقتك | ✅ |
| 4 | إصلاح ربط واتساب (قسم 8): الكود على السيرفر و `PROTECTED_WHATSAPP_IDS` مضبوط. التجربة الحقيقية في رقم 6 | Claude | ✅ |
| 5 | متجر المراجع + صفحة عليها حساب إنستجرام (قسم 4) | إنت و Claude | ☐ |
| 6 | تجربة حقيقية: ماسنجر وإنستجرام وأوردر، وواتساب برقم تجريبي | إنت و Claude | ☐ |
| 7 | تفعيل الدفع (Cloud Billing) على مفتاح Gemini لو مجاني | إنت | ☐ |
| 8 | تأكيد اسم الجهة والإيميل ومهلة الـ 30 يوم في صفحة الخصوصية | إنت | ☐ |
| 9 | مراجعة App icon و Contact email و App purpose (قسم 9) | إنت | ☐ |
| 10 | تصوير الفيديوهات (قسم 7) | إنت | ☐ |
| 11 | لزق النصوص ورفع الفيديوهات (أقسام 3 و 5 و 10) | Claude بعد موافقتك | ☐ |
| 12 | الإرسال | بعد موافقتك | ☐ |

- **Gemini:** [شروط Gemini API](https://ai.google.dev/gemini-api/terms) بتقول إن الخدمة المجانية ممكن تستخدم المحتوى لتحسين منتجات جوجل وممكن بشر يقروه، وإنه ما يتبعتلهاش بيانات شخصية. رسايل العملاء فيها بيانات شخصية، فلازم الخطة المدفوعة قبل العملاء الحقيقيين. بعد التفعيل نضيف في `public/privacy.html` إن جوجل ما بتستخدمش البيانات دي لتحسين منتجاتها.
- **حذف البيانات:** المحادثة بتتمسح من اللوحة، لكن **مفيش زرار لمسح الأوردرات**. لو عميل طلب مسح بياناته، سجل الأوردر لازم يتمسح يدوي من قاعدة بيانات المتجر.
- كل صلاحية محتاجة مكالمة API ناجحة خلال آخر 30 يوم، والعداد في ميتا (Review ← Testing) ممكن يتأخر لحد 24 ساعة. آخر قراءة يوم 29 نوفمبر، في نفس يوم أول رد ماسنجر حقيقي:
  - `whatsapp_business_messaging` و `whatsapp_business_management`: Completed.
  - `pages_messaging`، `pages_manage_metadata`، `pages_read_engagement`، `instagram_basic`: مكتوب `0 of 1 API call(s) required`.
  - `pages_show_list`، `instagram_manage_messages`، Business Asset User Profile Access: صفر.
  - نراجع العداد تاني بعد 24 ساعة وبعد تجربة إنستجرام.
- كل صلاحية بتتقبل أو تترفض لوحدها، وكل واحدة محتاجة استخدام ظاهر في فيديو.

## 2. الـ Configurations

| الاسم | الرقم | الحالة |
|---|---|---|
| ماسنجر وإنستجرام (`Instinct Messenger Instagram`) | `2020522438637933` | فيها 6 صلاحيات: `pages_show_list`، `pages_manage_metadata`، `pages_messaging`، `pages_read_engagement`، `instagram_basic`، `instagram_manage_messages`. توكن مستخدم (General) |
| واتساب (Embedded Signup) | `30202370966032739` | توكن System User مدته 60 يوم، وصلاحيتين الواتساب بس. متسجلة في `/admin/`، ومش محتاجين واحدة جديدة (قسم 8) |

`pages_read_engagement` اتضافت يوم 30 نوفمبر 2026، ومفيش حاجة تانية اتغيرت في الإعداد. أي صفحة اتربطت قبلها توكنها ما فيهوش الصلاحية: بتكمل رد عادي حسب آخر فحص (الاشتراك في الرسايل شغال)، لكن زرار "اختبار الاتصال" لماسنجر بيرجع خطأ `(#100)` لحد ما تتربط تاني.

## 3. الصلاحيات

### في المسودة دلوقتي

`pages_show_list`، `pages_manage_metadata`، `pages_messaging`، `pages_read_engagement`، `instagram_basic`، `instagram_manage_messages`، `whatsapp_business_messaging`، `whatsapp_business_management`، `public_profile`، و Feature **Business Asset User Profile Access** (علشان [اسم العميل](https://developers.facebook.com/documentation/business-messaging/messenger-platform/identity/user-profile) يظهر).

### اتشالت من المسودة بس (مش من التطبيق)

`email`، `business_management`، `manage_app_solution`، `whatsapp_business_manage_events`. ترجع من صفحة الـ use case لو احتجناها. دليل إنستجرام بيذكر `business_management` كـ dependency محتملة، ولسه ما اتأكدش إننا محتاجينها.

### وصف كل صلاحية (انسخ والزق)

**pages_show_list**

```text
Instinct Messenger lets a merchant connect their own Facebook Page so the store can answer customer messages. After the merchant signs in with Facebook Login for Business, we call GET /me/accounts to list only the Pages they granted, show the Page names in our dashboard, and let the merchant pick the one to connect. We do not use the list for anything else.
```

**pages_manage_metadata**

```text
When the merchant picks a Page, we call POST /{page-id}/subscribed_apps to subscribe our app to that Page's messages, message_echoes and messaging_postbacks webhooks. Without this, customer messages never reach the merchant's inbox and the store cannot reply. We do not change any other Page setting.
```

**pages_messaging**

```text
We receive messages that customers send to the merchant's Page and reply inside the 24-hour messaging window (messaging_type RESPONSE). An automated assistant answers product questions, sends product photos, shows a typing indicator and takes orders. The merchant's team can read the conversation and reply manually from our dashboard, and the assistant pauses when a person takes over. The store owner can also send one message, such as an offer, to customers who messaged the Page in the last 23 hours (messaging_type UPDATE), at most one such message per customer per day. Chats that are waiting for a person or where the team paused the assistant are excluded. These messages are never sent outside the 24-hour window.
```

**pages_read_engagement**

```text
We request this permission because instagram_basic depends on it. It is used only while connecting the merchant's Page, to read the Page's basic information and the Instagram professional account linked to it. We do not read, store or analyze Page posts, followers or insights.
```

**instagram_basic**

```text
When the merchant connects a Page, we read the id and username of the Instagram professional account linked to it. We show the username in the dashboard so the merchant can confirm the right account, and we use the id to route incoming Instagram messages to that merchant's store. We do not read posts or media from the account.
```

**instagram_manage_messages**

```text
We receive direct messages that customers send to the merchant's Instagram professional account and reply inside the 24-hour messaging window. An automated assistant answers product questions, sends product photos and takes orders. The merchant's team can read the conversation, reply manually from our dashboard and delete it. When a customer unsends a message, we delete our copy of its text and images. The store owner can also send one message, such as an offer, to customers who messaged the account in the last 23 hours, at most one per customer per day. These messages are never sent outside the 24-hour window.
```

**whatsapp_business_messaging**

```text
We receive messages that customers send to the merchant's WhatsApp business number and send replies inside the 24-hour customer service window: text and product photos. An automated assistant answers product questions and takes orders, and the merchant's team can reply manually from our dashboard. The store owner can also send one text message, such as an offer, to customers who wrote in the last 23 hours, at most one per customer per day. These messages are never sent outside the 24-hour window.
```

**whatsapp_business_management**

```text
When a merchant onboards through Embedded Signup, we use this permission to subscribe our app to the merchant's WhatsApp Business Account so that incoming messages for that account are delivered to our webhook, and to set up the phone number the merchant selected for messaging. We do not access accounts the merchant did not share with us.
```

> الجزء التاني من النص ده (إعداد الرقم) **ما يتلزقش** غير بعد ما خطوة تسجيل الرقم تتجرب برقم تجريبي (قسم 8).

**Business Asset User Profile Access**

```text
We read the name (or Instagram username) of a customer who messaged the connected Page or Instagram account, only to label that conversation and its order so the merchant knows who they are talking to. We do not use profile pictures, build profiles across businesses, or use the data for advertising.
```

## 4. متجر المراجع

1. سجّل من `https://bot.easyshop-eg.online/app/#/signup` بإيميل مخصص للمراجعة وكلمة سر جديدة، **وإنت اللي تكتبهم**.
2. من `/admin/` ← المتاجر ← المتجر: الباقة **احترافي** (3 قنوات)، و"ينتهي الاشتراك المدفوع" بعد 6 شهور على الأقل. التجريبي قناة واحدة بس، وإنستجرام بيتساب من غير رسالة.
3. 5 منتجات على الأقل بصور وأسعار ومقاسات وألوان، واظبط أسعار الشحن.
4. في "الشخصية والتعليمات" يرد بلغة العميل، وأول رسالة تقول إنه مساعد آلي والعميل يقدر يطلب موظف.
   وفي "سلوك البوت": "رسالة التحويل لموظف" تبقى بالإنجليزي والعربي (الرسالة دي ثابتة ومش بتتترجم لوحدها)، مثلاً `A team member will take over shortly. / حاضر، هحوّل حضرتك لحد من الفريق.`، و"يوقف البوت بعد التحويل" مفعّل.
5. صفحة فيسبوك Published مربوط بيها **حساب إنستجرام احترافي**، ومسموح فيه بالوصول للرسايل (Allow access to messages). الصفحة الواحدة بتتربط بمتجر واحد.
6. الإيميل وكلمة السر يتكتبوا **في فورم ميتا بس**، مش في الشات ولا في ملف. ما تدّيش حساب فيسبوك شخصي.

## 5. تعليمات المراجع (انسخ والزق)

```text
Instinct Messenger is a service for online stores. A merchant connects their own Facebook Page, Instagram professional account and WhatsApp business number; an automated assistant answers customers and records orders, and the merchant's team can take over at any time.

The dashboard is in Arabic. Each Arabic label is given below with its meaning. Facebook Login is not used to sign in to our website; use the test account provided in the credentials fields.

Dashboard: https://bot.easyshop-eg.online/app/

Messenger and Instagram
1. Sign in with the test email and password.
2. Open "القنوات" (Channels). In the card "الربط السريع" (Quick connect) click "اربط ماسنجر" (Connect Messenger).
3. Sign in with your own Facebook account in the Meta window and grant access to a Page you manage and its linked Instagram professional account.
4. In the window "اختار الصفحة" (Choose the Page) click "اربط" (Connect). If only one Page is granted, it connects automatically. Messenger and Instagram now show "متوصل" (Connected).
5. From another account, send the Page a Messenger message and send the Instagram account a direct message: "Hi, what products do you have?" An automated reply arrives, usually within 30 seconds. Ask for a photo of a product.
6. Order a product and give a name, phone number, governorate and address. Confirm the order, then open "الأوردرات" (Orders) to see it.
7. Send "I want to talk to a manager". The assistant says a team member will take over and pauses itself. Open "المحادثات" (Conversations): the chat is tagged "محتاج تدخل" (Needs attention). Open it, type a reply and click "إرسال" (Send); it arrives in the customer's chat. Click "تشغيل البوت" (Resume bot) to hand the chat back to the assistant.
8. On Instagram, unsend one of your messages. It is removed from the conversation in the dashboard.
9. Open "إعادة المراسلة" (Re-messaging), type a short message, click "إرسال" (Send) and confirm. Customers who messaged in the last 23 hours receive it in their chat. Chats waiting for a person are skipped.
10. In "المحادثات" (Conversations) open the chat and click "مسح المحادثة" (Delete conversation) to delete it and its images.
11. In "القنوات" (Channels) click "فصل" (Disconnect) next to each channel to disconnect it and delete its access token.

Privacy policy: https://bot.easyshop-eg.online/privacy
Data deletion: https://bot.easyshop-eg.online/data-deletion
```

**جزء الواتساب** يتضاف بعد ما الربط يتجرب على ميتا الحقيقية (قسم 8). ما نكتبش للمراجع خطوة ما جربناهاش:

```text
WhatsApp
1. In "القنوات" (Channels) click "اربط واتساب" (Connect WhatsApp) and complete Meta's Embedded Signup with your own business and a test number.
2. In the window "فعّل رقم واتساب" (Activate the WhatsApp number) enter a 6-digit two-step verification PIN (the existing one if the number already has it) and click "فعّل" (Activate).
3. Send a WhatsApp message to that number. An automated reply arrives and the conversation appears in "المحادثات" (Conversations), where you can also reply manually.
```

جرّب كل الخطوات بنفسك مرة قبل التقديم.

## 6. أسئلة التعامل مع البيانات (مسودة، راجعها)

| السؤال | الإجابة المقترحة |
|---|---|
| مين بيعالج البيانات معاك؟ | Google (Gemini API)، وشركة الاستضافة (اكتب اسمها)، وأي Telegram أو webhook المتجر مفعّله |
| الجهة المسؤولة | VikingStore, Egypt |
| طلبات الجهات الحكومية | إنت اللي تجاوب حسب اللي بيحصل فعلاً عندك. ما تختارش إجراء مش موجود |

خلي `notify_customer_on_status` مقفول: رسايل حالة الأوردر ممكن تتبعت بره نافذة الـ 24 ساعة.

## 7. الفيديوهات

[متطلبات ميتا](https://developers.facebook.com/documentation/resp-plat-initiatives/individual-processes/app-review/submission-guide): 1080p أو أكتر، عرض الشاشة المتسجلة 1440 بالكتير، من غير صوت، وكل صلاحية ظاهرة. لغة فيسبوك English، ومع كل خطوة تعليق مكتوب بالإنجليزي. **ما يظهرش** توكن ولا `/admin/` ولا App Secret ولا إشعارات شخصية.

قبل تصوير الربط، شيل التطبيق من Business integrations في حساب فيسبوك علشان شاشة الموافقة تظهر كاملة. أي صفحة متوصلة بالحساب ده هتقف لحد ما تتربط تاني.

### فيديو 1: ماسنجر

| # | اللي يتصور | التعليق | الصلاحية |
|---|---|---|---|
| 1 | دخول متجر المراجع | `Merchant signs in to the dashboard` | |
| 2 | القنوات ← اربط ماسنجر ← نافذة ميتا بالصلاحيات | `Merchant grants access with Facebook Login for Business` | |
| 3 | قايمة الصفحات (ادي صلاحية لصفحتين علشان تظهر) | `Only granted Pages are listed` | `pages_show_list` |
| 4 | ظهور "متوصل" | `App subscribes to the Page's message webhooks` | `pages_manage_metadata` |
| 5 | العميل يبعت والرد يوصل (الشاشتين مع بعض) | `Automated reply` | `pages_messaging` |
| 6 | اسم العميل في المحادثات | `Customer name identifies the conversation` | Business Asset User Profile Access |
| 7 | أوردر كامل ثم صفحة الأوردرات | `Order is recorded for the merchant` | |
| 8 | العميل يكتب `I want to talk to a manager` ← البوت بيقف لوحده ← رد يدوي ← "تشغيل البوت" | `Human takeover and manual reply` | `pages_messaging` |
| 9 | إعادة المراسلة ← رسالة تتبعت وتوصل للعميل | `One message to customers inside the 24-hour window` | `pages_messaging` |
| 10 | مسح المحادثة ثم فصل القناة | `Merchant deletes data and disconnects` | |

### فيديو 2: إنستجرام

[متطلباته](https://developers.facebook.com/documentation/business-messaging/instagram-messaging/app-review/apps-for-other-businesses): الدخول، إعطاء الصلاحيات، الإعداد، بدء محادثة، سحب رسالة، الرد والمسح. الرد الآلي لازم خلال 30 ثانية.

| # | اللي يتصور | التعليق | الصلاحية |
|---|---|---|---|
| 1 | الربط ونافذة ميتا، وظهور اسم حساب إنستجرام | `Linked Instagram account is shown` | `instagram_basic`، `pages_read_engagement` |
| 2 | العميل يبعت DM والرد يوصل | `Automated reply within 30 seconds` | `instagram_manage_messages` |
| 3 | العميل يسحب رسالة فتختفي من اللوحة | `Unsent message is deleted from our copy` | `instagram_manage_messages` |
| 4 | رد يدوي ثم مسح المحادثة | `Manual reply and deletion` | `instagram_manage_messages` |

مرة واحدة في تجربة المحاكي Gemini اتأخر 45 ثانية، فجرّب سرعة الرد قبل التصوير. الدليل بيذكر quick replies و ice breakers و persistent menu، والتطبيق ما فيهوش، فما نقولش إنها موجودة.

للتجربة قبل الموافقة استخدم حساب له دور على التطبيق.

### فيديو 3 و 4: واتساب

| # | اللي يتصور | البديل اللي ميتا بتقبله من غير كود | الصلاحية |
|---|---|---|---|
| 3 | رسالة تتبعت من التطبيق وتوصل على واتساب | أمر cURL من صفحة API Setup لرقم مستلم تجريبي | `whatsapp_business_messaging` |
| 4 | إنشاء Message Template | من WhatsApp Manager | `whatsapp_business_management` |

استخدم الرقم التجريبي بتاع ميتا. **الرقم الشغال على الموقع ما يتلمسش.** أمر cURL فيه توكن، فغطّيه في الفيديو.

## 8. واتساب: الناقص قبل العملاء

**الكود على السيرفر (29 نوفمبر 2026) واختباراته (بميتا مزيّفة) نجحت هناك. لسه ما اتجربش على ميتا الحقيقية.**

| الموضوع | اللي في الكود دلوقتي | الباقي |
|---|---|---|
| تسجيل الرقم | بعد الربط التاجر بيدخل PIN من 6 أرقام (زرار "فعّل الرقم")، والسيرفر بينادي `POST /{phone_number_id}/register`. الـ PIN ما بيتحفظش. ميتا بتسمح بـ 10 محاولات كل 72 ساعة | تجربة حقيقية |
| نسخة الربط | `extras: { setup: {} }` زي [مثال ميتا](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/implementation)، و[طلب من غير version بيتعامل كـ v4](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/versions). الـ Configuration الحالية من القالب اللي ميتا بتقترحه | تجربة حقيقية |
| مدة التوكن | لو له تاريخ انتهاء، السيرفر بيحاول يجدده قبلها بـ 20 يوم، وينبّه التاجر لو التجديد فشل وفاضل أقل من 10 أيام | التوكن 60 يوم: "Create configuration" ما بتعرضش اختيار واتساب (General بس)، والقالب الوحيد المناسب 60 يوم. التجديد ما اتأكدش إنه شغال لتوكن Embedded Signup |
| شرط ميتا | | العملاء محتاجين تبقى Tech Provider. الأدمن والمطورين على التطبيق يقدروا يجربوا بحساباتهم |
| إعداد OAuth | باقي الإعدادات مطابقة للمستندات | "Embedded browser OAuth login" مقفول والمستندات بتقول Yes. ما اتغيرش |
| ملكية الرقم | الربط بيرفض رقم مش تبع حساب الواتساب المختار | |
| رقم الموقع | `PROTECTED_WHATSAPP_IDS` بيمنع ربط أو تسجيل الحسابات المكتوبة فيه. متظبط على السيرفر | |
| أرقام تطبيق WhatsApp Business (coexistence) | مش مدعومة | |
| حدث `account_update` | مستندات ميتا بتطلب الاشتراك فيه، والكود ما بيستقبلوش | webhook التطبيق رايح للموقع، فمفيش تغيير من غير موافقتك |
| الدفع | كل تاجر لازم يضيف وسيلة دفع في WhatsApp Manager | على التاجر |

الفيديوهين 3 و 4 ممكن يتصوروا بالبدائل من غير تجربة الربط.

**ثابت:** webhook الواتساب بتاع التطبيق رايح لموقع vikingstore.net وما نغيرهوش. الكود بيبعت عنوان منفصل لكل حساب بيتربط بالبوت.

## 9. App settings ← Basic

| الخانة | الحالة |
|---|---|
| Privacy policy URL | ✅ `https://bot.easyshop-eg.online/privacy` |
| Data deletion instructions URL | ✅ `https://bot.easyshop-eg.online/data-deletion` |
| App icon | فيه أيقونة مرفوعة. اتأكد إنها 1024×1024 ومن غير أي لوجو أو علامة لميتا (المقاس ما بيبانش من الصفحة) |
| Contact email | مكتوب. اتأكد إنه إيميل بتفتحه فعلاً |
| App domains | ✅ `www.vikingstore.net` و `bot.easyshop-eg.online` |
| Category | ✅ Business and pages |
| App purpose | مش ظاهرة في الصفحة (29 نوفمبر). لو ميتا سألت وقت الإرسال: Clients (التطبيق بيخدم متاجر تانية) |
| Website | سيبه زي ما هو، ورابط اللوحة في تعليمات المراجع |

للرجوع: الرابطين كانوا `https://vikingstore.net/p/syas-alkhsosy-viking-store`.

## 10. بعد الموافقة

- جرّب بحساب فيسبوك ملوش أي دور في التطبيق: يربط صفحة ويبعت ويستقبل.
- لو اترفضت صلاحية، ميتا بتكتب السبب. نصلحه ونقدم تاني.

## 11. حاجات لسه ما اتأكدتش منها

- إنستجرام ما اتربطش ولا اتجرب على ميتا الحقيقية.
- أوردر حقيقي من ماسنجر يتسجل في اللوحة.
- هل محتاجين `business_management` لصفحات تبع Business.
- هل ميتا هتقبل Arabic UI بتعليقات إنجليزي (القرار للمراجع).
- مقاس أيقونة التطبيق الحالية.
