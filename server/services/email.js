// إرسال إيميل حقيقي (كود استعادة كلمة المرور).
// مفيش أي مكتبة زيادة — بنستخدم HTTP API مباشرة، وده أسهل حاجة تشتغل على Vercel.
//
// بنشوف أول حاجة BREVO_API_KEY، ولو مش موجود نشوف RESEND_API_KEY.
// لو الاتنين مش موجودين، بنرجّع خطأ واضح بدل ما نبعت بهدوء ونخلي الطالب مستني كود مش جاي.

const config = require('../config/environment');
const { AppError } = require('../utils/errors');

const BREVO_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';
const RESEND_ENDPOINT = 'https://api.resend.com/emails';

const isEmailConfigured = () => Boolean(
    (config.email.brevoApiKey || config.email.resendApiKey) && config.email.from
);

// رسالة واحدة واضحة للطالب لو الإعدادات ناقصة — من غير ما نقول أي تفاصيل تقنية
const NOT_CONFIGURED_MESSAGE =
    'خدمة إرسال الكود غير مفعّلة على الخادم حالياً. تواصل مع الأستاذ لإعادة تعيين كلمة المرور.';

const sendWithBrevo = async ({ to, subject, html, text }) => {
    const response = await fetch(BREVO_ENDPOINT, {
        method: 'POST',
        headers: {
            'api-key': config.email.brevoApiKey,
            'Content-Type': 'application/json',
            'Accept': 'application/json'
        },
        body: JSON.stringify({
            sender: { email: config.email.from, name: config.email.fromName },
            to: [{ email: to }],
            subject,
            htmlContent: html,
            textContent: text
        })
    });

    if (!response.ok) {
        const body = await response.text().catch(() => '');
        console.error('Brevo send failed:', response.status, body.slice(0, 300));
        throw new AppError('تعذر إرسال الكود الآن. حاول تاني بعد شوية.', 502);
    }
};

const sendWithResend = async ({ to, subject, html, text }) => {
    const response = await fetch(RESEND_ENDPOINT, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${config.email.resendApiKey}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            from: `${config.email.fromName} <${config.email.from}>`,
            to: [to],
            subject,
            html,
            text
        })
    });

    if (!response.ok) {
        const body = await response.text().catch(() => '');
        console.error('Resend send failed:', response.status, body.slice(0, 300));
        throw new AppError('تعذر إرسال الكود الآن. حاول تاني بعد شوية.', 502);
    }
};

const sendEmail = async ({ to, subject, html, text }) => {
    if (!isEmailConfigured()) {
        throw new AppError(NOT_CONFIGURED_MESSAGE, 503);
    }

    if (config.email.brevoApiKey) {
        return sendWithBrevo({ to, subject, html, text });
    }

    return sendWithResend({ to, subject, html, text });
};

// قالب الكود — بسيط ومقروء على الموبايل
const buildOtpEmail = ({ code, minutes }) => {
    const subject = 'كود استعادة كلمة المرور - MR. Walid Al Roudi';

    const text =
        `كود استعادة كلمة المرور بتاعك هو: ${code}\n\n` +
        `الكود صالح لمدة ${minutes} دقايق وممكن تستخدمه مرة واحدة بس.\n` +
        'لو انت اللي طلبته، اكتبه في صفحة الاستعادة.\n' +
        'لو مش انت اللي طلبته، اتجاهل الإيميل ده وكلمة المرور بتاعتك زي ما هي.';

    const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#f4f7f6;font-family:Tahoma,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f7f6;padding:24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px;background:#ffffff;border-radius:16px;border:1px solid #e2e8f0;padding:32px;">
        <tr><td align="center" style="padding-bottom:8px;">
          <div style="font-size:20px;font-weight:bold;color:#101C32;">MR. Walid Al Roudi</div>
          <div style="font-size:13px;color:#64748b;padding-top:4px;">منصة الكيمياء</div>
        </td></tr>
        <tr><td align="center" style="padding:16px 0 8px;">
          <div style="font-size:16px;color:#101C32;font-weight:bold;">كود استعادة كلمة المرور</div>
        </td></tr>
        <tr><td align="center" style="padding:8px 0 16px;">
          <div style="display:inline-block;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:16px 28px;font-size:34px;letter-spacing:10px;font-weight:bold;color:#2563EB;font-family:Courier,monospace;">${code}</div>
        </td></tr>
        <tr><td align="center" style="padding:0 0 16px;font-size:14px;color:#64748b;line-height:1.8;">
          الكود صالح لمدة <strong style="color:#101C32;">${minutes} دقايق</strong> وممكن تستخدمه <strong style="color:#101C32;">مرة واحدة بس</strong>.
        </td></tr>
        <tr><td align="center" style="padding:12px 0 0;border-top:1px solid #e2e8f0;font-size:12px;color:#94a3b8;line-height:1.8;">
          لو مش انت اللي طلبت الكود، اتجاهل الإيميل ده. كلمة المرور بتاعتك مش هتتغير.
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

    return { subject, html, text };
};

module.exports = {
    isEmailConfigured,
    sendEmail,
    buildOtpEmail,
    NOT_CONFIGURED_MESSAGE
};
