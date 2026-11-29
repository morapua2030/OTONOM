/**
 * R5 drafts for the OWNER to review and approve in the admin (never published unapproved). Written for distance sales
 * under the Egyptian Consumer Protection Law (Law 181 of 2018); a legal review is recommended before approval. Lines
 * starting with "## " are headings (rendered by privacyBlocks).
 */
export const RETURNS_DRAFT = {
  ar: `مسودة — محتاجة موافقة المالك ومراجعة قانونية قبل النشر.

## الطلب والتأكيد
بعد ما تطلب، فريق OTONOM بيكلمك على الموبايل يأكد الطلب والعنوان. الطلب ما بيتشحنش قبل التأكيد.

## الاسترجاع والاستبدال
من حقك ترجّع أو تستبدل المنتج خلال 14 يوم من استلامه، لو هو بحالته وفي علبته ومعاه كل ملحقاته، من غير ما يكون اتركّب أو اتوصّل بالكهربا.
لو المنتج وصلك فيه عيب أو مختلف عن اللي طلبته، بنستبدله أو نرجّعلك فلوسه كاملة، وبنتحمّل مصاريف الشحن.
لو رجّعته من غير عيب، ممكن مصاريف الشحن تبقى على حسابك، وده بيتقالك قبل الاسترجاع.

## رجوع الفلوس
بنرجّع المبلغ بنفس طريقة الدفع (أو بطريقة نتفق عليها) خلال 14 يوم من استلامنا المنتج المرتجع.

## الضمان
مدة الضمان وشروطه: [يحددها المالك قبل الموافقة].

## إزاي تطلب استرجاع
كلّمنا على {contact} واذكر رقم الطلب.`,
  en: `DRAFT — needs the owner's approval and a legal review before publishing.

## Ordering and confirmation
After you order, the OTONOM team calls your mobile to confirm the order and the address. Nothing ships before that.

## Returns and exchanges
You may return or exchange a product within 14 days of receiving it, in its original condition and box with all accessories, not installed or powered.
If the product arrives faulty or different from your order, we replace it or refund you in full and pay the shipping.
For a return without a fault, the shipping cost may be yours; we tell you before the return.

## Refunds
We refund by the same payment method (or a method we agree on) within 14 days of receiving the returned product.

## Warranty
Warranty period and terms: [to be set by the owner before approval].

## How to ask for a return
Contact us at {contact} and quote your order code.`,
} as const;

export const PRIVACY_ORDERS_DRAFT = {
  ar: `## الطلبات من المتجر
لما تطلب كنترولر، بنحتاج اسمك وموبايلك وعنوان التوصيل (المحافظة والمنطقة والعنوان)، وإيميلك لو كتبته، وملاحظتك وطريقة الدفع اللي اخترتها.
بنستخدم البيانات دي بس علشان نأكد الطلب ونوصّله ونتابع الدفع والضمان والاسترجاع، وما بنبيعهاش ولا بنديها لحد غير شركة الشحن بالقدر اللازم للتوصيل.
بنحتفظ ببيانات الطلب طول ما هو مفتوح، وبعدها المدة اللي القانون والفواتير والضمان محتاجينها.`,
  en: `## Store orders
When you order a controller we need your name, mobile and delivery address (governorate, area, address), your e-mail if you give it, your note and the payment method you chose.
We use these only to confirm, deliver and follow up the order, its payment, warranty and returns. We do not sell them or share them, except with the courier as far as delivery needs.
We keep order data while the order is open, then for as long as the law, invoices and the warranty require.`,
} as const;

/** R6 privacy «الحسابات» part: a draft for the OWNER to approve (accounts stay hidden until then). */
export const PRIVACY_ACCOUNTS_DRAFT = {
  ar: `مسودة — محتاجة موافقة المالك قبل النشر.

## الحسابات (اختياري)
الحساب اختياري، وتقدر تطلب من غير حساب.
لو عملت حساب، بنحفظ: الإيميل، والاسم، وبيانات التوصيل اللي تختار تحفظها (الموبايل، المحافظة، المنطقة، العنوان)، والطلبات اللي عملتها وانت داخل أو اللي ربطتها بحسابك.
الدخول بكود بيوصلك على الإيميل أو بحساب جوجل. من جوجل بناخد الإيميل والاسم بس، ومش بنحفظ أي كلمة سر.
تقدر تمسح حسابك في أي وقت من صفحة «حسابي». الطلبات نفسها بتفضل عندنا لأنها جزء من سجلات البيع.`,
  en: `DRAFT — needs the owner's approval before publishing.

## Accounts (optional)
An account is optional; you can always order without one.
If you make an account we keep: your e-mail, your name, the delivery details you choose to save (mobile, governorate, area, address), and the orders you placed while signed in or linked to your account.
You sign in with a code sent to your e-mail or with your Google account. From Google we receive only your e-mail and name; we never store a password.
You can delete your account at any time from «My account». The orders themselves stay with us as part of the sales records.`,
} as const;
