const nodemailer = require('nodemailer');
const config = require('../config/environment');
const { AppError } = require('../utils/errors');

const BREVO_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';
const RESEND_ENDPOINT = 'https://api.resend.com/emails';

const senderAddress = () => config.email.from || null;

const senderName = () => String(config.email.fromName || '').trim();

const escapeHtml = (value) => String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const fromHeader = () => ({ name: senderName(), address: senderAddress() });

const smtpSettings = () => {
    const smtp = config.email.smtp || {};
    if (!smtp.host) return null;

    const port = Number(smtp.port) || 587;
    const secure = typeof smtp.secure === 'boolean' ? smtp.secure : port === 465;
    const requireTLS = !secure && (typeof smtp.requireTls === 'boolean' ? smtp.requireTls : port === 587);

    return {
        host: smtp.host,
        port,
        secure,
        requireTLS,
        name: smtp.heloName || undefined,
        user: smtp.user || null,
        pass: smtp.pass || null,
        connectionTimeout: smtp.connectionTimeoutMs || 6000,
        greetingTimeout: smtp.greetingTimeoutMs || 6000,
        socketTimeout: smtp.socketTimeoutMs || 10000,
        dnsTimeout: smtp.dnsTimeoutMs || 5000
    };
};

const smtpProblems = () => {
    const smtp = config.email.smtp || {};
    const problems = (config.email.problems || []).slice();

    if (smtp.host && smtp.user && !smtp.pass) {
        problems.push({ variable: 'SMTP_PASS', value: null, problem: 'SMTP_USER موجود لكن SMTP_PASS ناقص' });
    }

    if (smtp.host && !smtp.user && smtp.pass) {
        problems.push({ variable: 'SMTP_USER', value: null, problem: 'SMTP_PASS موجود لكن SMTP_USER ناقص' });
    }

    const senderFlagged = problems.some((item) => item.variable === 'EMAIL_FROM');

    if (smtp.host && !senderAddress() && !senderFlagged) {
        problems.push({ variable: 'EMAIL_FROM', value: null, problem: 'مفيش بريد مرسل صالح — اضبط EMAIL_FROM أو SMTP_USER' });
    }

    return problems;
};

const problemVariables = (problems) => [...new Set(problems.map((item) => item.variable))].join(', ');

const problemsText = (problems) => problems
    .map((item) => `${item.variable}: ${item.problem}${item.value ? ` (القيمة الحالية: "${item.value}")` : ''}`)
    .join(' | ');

const isEmailConfigured = () => Boolean(senderAddress() && smtpProblems().length === 0 && (smtpSettings() || config.email.brevoApiKey || config.email.resendApiKey));

const activeTransport = () => {
    if (smtpSettings()) return 'smtp';
    if (config.email.brevoApiKey) return 'brevo';
    if (config.email.resendApiKey) return 'resend';
    return null;
};

const stageFromCommand = (command) => {
    const value = String(command || '').toUpperCase();
    if (!value) return 'unknown';
    if (value.startsWith('CONN')) return 'connect';
    if (value.startsWith('EHLO') || value.startsWith('HELO')) return 'greeting';
    if (value.startsWith('STARTTLS')) return 'tls';
    if (value.startsWith('AUTH')) return 'auth';
    if (value.startsWith('MAIL') || value.startsWith('RCPT')) return 'envelope';
    if (value.startsWith('DATA')) return 'data';
    return 'unknown';
};

const HINTS = {
    EAUTH: 'السيرفر رفض اسم المستخدم أو كلمة المرور. لو الحساب Gmail أو Outlook لازم App Password مش كلمة المرور العادية.',
    EDNS: 'اسم سيرفر SMTP مش موجود في الـ DNS. راجع SMTP_HOST.',
    ECONNECTION: 'تعذر فتح اتصال بالسيرفر على المنفذ المحدد. راجع SMTP_HOST و SMTP_PORT وحاول 587 مع SMTP_SECURE=false أو 465 مع SMTP_SECURE=true.',
    ETIMEDOUT: 'السيرفر مفتحش اتصال أو مردش في الوقت المسموح. غالباً المنفذ مقفول من الاستضافة أو SMTP_PORT مش مطابق لوضع التشفير.',
    ESOCKET: 'الاتصال اتقفل أو التشفير مش متوافق. أشهر سبب: SMTP_PORT=465 مع SMTP_SECURE=false أو العكس.',
    EENVELOPE: 'السيرفر رفض عنوان المرسل أو المستلم. لو الإرسال من دومين مش بتاع السيرفر، لازم الدومين ده يكون موثّق عندهم أو استخدم نفس الدومين.',
    EMESSAGE: 'السيرفر رفض محتوى الرسالة.',
    ENOAUTH: 'السيرفر طلب تسجيل دخول قبل الإرسال. SMTP_USER أو SMTP_PASS مش واصلين للكود.'
};

const hintFor = (detail) => {
    const errno = String(detail.errno || '');

    if (errno === '-111' || /ECONNREFUSED/.test(errno)) {
        return 'السيرفر رفض الاتصال على المنفذ ده — يا إما المنفذ غلط يا إما السيرفر مش بيقبل اتصال من الاستضافة.';
    }

    if (errno === '-3008' || /ENOTFOUND|EAI_AGAIN/.test(errno)) {
        return 'اسم السيرفر مش موجود في الـ DNS — راجع SMTP_HOST.';
    }

    if (HINTS[detail.code]) return HINTS[detail.code];
    const status = Number(detail.responseCode);
    if (status === 535 || status === 534 || status === 530) return HINTS.EAUTH;
    if (status === 550 || status === 553 || status === 554) return HINTS.EENVELOPE;
    if (status === 421 || status === 450 || status === 451) return 'السيرفر رفض الإرسال مؤقتاً. حاول تاني بعد شوية.';
    if (/certificate|self signed|altnames|unable to verify/i.test(String(detail.response || ''))) {
        return 'شهادة TLS بتاعة السيرفر مش مقبولة. راجع اسم السيرفر في SMTP_HOST.';
    }
    if (detail.stage === 'connect' && detail.code === 'ETIMEDOUT') {
        return 'مفيش رد من السيرفر في الوقت المسموح — غالباً المنفذ مقفول من الاستضافة أو SMTP_HOST مش صح.';
    }

    if (detail.stage === 'greeting') return 'الاتصال اتفتح لكن السيرفر مردش بترحيب SMTP. راجع المنفذ ووضع التشفير.';
    return 'راجع SMTP_HOST و SMTP_PORT و SMTP_SECURE وبيانات الدخول.';
};

const describeSmtpError = (error, settings) => {
    const command = error && error.command ? String(error.command) : null;
    const response = error && error.response ? String(error.response).slice(0, 400) : null;

    const detail = {
        code: (error && (error.code || (error.responseCode ? `SMTP_${error.responseCode}` : null))) || 'UNKNOWN',
        errno: (error && error.errno) || null,
        syscall: (error && error.syscall) || null,
        command,
        responseCode: (error && error.responseCode) || null,
        response,
        stage: stageFromCommand(command),
        host: settings ? settings.host : null,
        port: settings ? settings.port : null,
        secure: settings ? settings.secure : null,
        requireTLS: settings ? settings.requireTLS : null
    };

    detail.hint = hintFor(detail);
    return detail;
};

const NOT_CONFIGURED_MESSAGE =
    'خدمة إرسال الكود غير مفعّلة على الخادم حالياً. تواصل مع الأستاذ لإعادة تعيين كلمة المرور.';

const smtpError = (detail) => {
    const error = new AppError(`تعذر إرسال الكود الآن (${detail.code}). حاول تاني، ولو المشكلة استمرت تواصل مع الأستاذ.`, 502);
    error.smtp = detail;
    return error;
};

let smtpTransport = null;
let smtpTransportKey = null;

const transportKey = (settings) => [
    settings.host,
    settings.port,
    settings.secure,
    settings.requireTLS,
    settings.user || '',
    settings.pass ? settings.pass.length : 0,
    settings.name || ''
].join('|');

const buildTransportOptions = (settings) => {
    const options = {
        host: settings.host,
        port: settings.port,
        secure: settings.secure,
        requireTLS: settings.requireTLS,
        pool: false,
        connectionTimeout: settings.connectionTimeout,
        greetingTimeout: settings.greetingTimeout,
        socketTimeout: settings.socketTimeout,
        dnsTimeout: settings.dnsTimeout,
        tls: { minVersion: 'TLSv1.2' }
    };

    if (settings.name) options.name = settings.name;
    if (settings.user && settings.pass) options.auth = { user: settings.user, pass: settings.pass };

    return options;
};

const getSmtpTransport = (settings) => {
    const key = transportKey(settings);
    if (smtpTransport && smtpTransportKey === key) return smtpTransport;

    smtpTransport = nodemailer.createTransport(buildTransportOptions(settings));
    smtpTransportKey = key;

    return smtpTransport;
};

const resetSmtpTransport = () => {
    smtpTransport = null;
    smtpTransportKey = null;
};

const sendWithSmtp = async ({ to, subject, html, text }) => {
    const settings = smtpSettings();
    const problems = smtpProblems();

    if (problems.length) {
        const error = new AppError(`إعدادات SMTP فيها مشكلة: ${problemsText(problems)}`, 503);
        error.smtp = { code: 'CONFIG', stage: 'config', problems, hint: problemsText(problems) };
        throw error;
    }

    try {
        const info = await getSmtpTransport(settings).sendMail({
            from: fromHeader(),
            to,
            subject,
            html,
            text
        });

        return {
            provider: 'smtp',
            messageId: info.messageId || null,
            response: info.response || null,
            accepted: info.accepted || [],
            rejected: info.rejected || []
        };
    } catch (error) {
        const detail = describeSmtpError(error, settings);
        console.error('SMTP send failed:', JSON.stringify(detail));
        resetSmtpTransport();
        throw smtpError(detail);
    }
};

const verifySmtp = async () => {
    const settings = smtpSettings();
    const problems = smtpProblems();

    if (problems.length) {
        return { ok: false, error: { code: 'CONFIG', stage: 'config', problems, hint: problemsText(problems) } };
    }

    const startedAt = Date.now();
    try {
        await getSmtpTransport(settings).verify();
        return {
            ok: true,
            elapsedMs: Date.now() - startedAt,
            host: settings.host,
            port: settings.port,
            secure: settings.secure,
            requireTLS: settings.requireTLS
        };
    } catch (error) {
        const detail = describeSmtpError(error, settings);
        resetSmtpTransport();
        return { ok: false, elapsedMs: Date.now() - startedAt, error: detail };
    }
};

const sendWithBrevo = async ({ to, subject, html, text }) => {
    const response = await fetch(BREVO_ENDPOINT, {
        method: 'POST',
        headers: {
            'api-key': config.email.brevoApiKey,
            'Content-Type': 'application/json',
            'Accept': 'application/json'
        },
        body: JSON.stringify({
            sender: { email: senderAddress(), name: senderName() },
            to: [{ email: to }],
            subject,
            htmlContent: html,
            textContent: text
        })
    });

    if (!response.ok) {
        const body = await response.text().catch(() => '');
        console.error('Brevo send failed:', response.status, body.slice(0, 300));
        const error = new AppError(`تعذر إرسال الكود الآن (BREVO_${response.status}). حاول تاني، ولو المشكلة استمرت تواصل مع الأستاذ.`, 502);
        error.smtp = { code: `BREVO_${response.status}`, stage: 'api', responseCode: response.status, response: body.slice(0, 400) };
        throw error;
    }

    return { provider: 'brevo', status: response.status };
};

const sendWithResend = async ({ to, subject, html, text }) => {
    const response = await fetch(RESEND_ENDPOINT, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${config.email.resendApiKey}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            from: `${senderName().replace(/"/g, '')} <${senderAddress()}>`,
            to: [to],
            subject,
            html,
            text
        })
    });

    if (!response.ok) {
        const body = await response.text().catch(() => '');
        console.error('Resend send failed:', response.status, body.slice(0, 300));
        const error = new AppError(`تعذر إرسال الكود الآن (RESEND_${response.status}). حاول تاني، ولو المشكلة استمرت تواصل مع الأستاذ.`, 502);
        error.smtp = { code: `RESEND_${response.status}`, stage: 'api', responseCode: response.status, response: body.slice(0, 400) };
        throw error;
    }

    return { provider: 'resend', status: response.status };
};

const sendEmail = async ({ to, subject, html, text }) => {
    const transport = activeTransport();

    if (!transport || !senderAddress()) {
        throw new AppError(NOT_CONFIGURED_MESSAGE, 503);
    }

    if (transport === 'smtp') return sendWithSmtp({ to, subject, html, text });
    if (transport === 'brevo') return sendWithBrevo({ to, subject, html, text });

    return sendWithResend({ to, subject, html, text });
};

const emailDiagnostics = () => {
    const smtp = config.email.smtp || {};
    const settings = smtpSettings();

    return {
        configured: isEmailConfigured(),
        transport: activeTransport(),
        fromAddress: senderAddress(),
        fromName: senderName(),
        problems: smtpProblems(),
        fromValid: Boolean(config.email.fromValid),
        smtp: {
            host: smtp.host || null,
            port: smtp.port || null,
            secure: settings ? settings.secure : null,
            requireTLS: settings ? settings.requireTLS : null,
            heloName: settings ? settings.name || null : null,
            user: smtp.user || null,
            hasPassword: Boolean(smtp.pass),
            connectionTimeoutMs: settings ? settings.connectionTimeout : null,
            greetingTimeoutMs: settings ? settings.greetingTimeout : null,
            socketTimeoutMs: settings ? settings.socketTimeout : null
        },
        env: {
            SMTP_HOST: Boolean(process.env.SMTP_HOST),
            SMTP_PORT: process.env.SMTP_PORT || null,
            SMTP_SECURE: process.env.SMTP_SECURE || null,
            SMTP_USER: Boolean(process.env.SMTP_USER),
            SMTP_PASS: Boolean(process.env.SMTP_PASS),
            EMAIL_FROM: process.env.EMAIL_FROM || null,
            EMAIL_FROM_NAME: process.env.EMAIL_FROM_NAME || null,
            BREVO_API_KEY: Boolean(process.env.BREVO_API_KEY),
            RESEND_API_KEY: Boolean(process.env.RESEND_API_KEY),
            APP_URL: process.env.APP_URL || null
        },
        raw: config.email.raw || null
    };
};

const buildOtpEmail = ({ code, minutes }) => {
    const subject = `كود استعادة كلمة المرور - ${senderName()}`;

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
          <div style="font-size:20px;font-weight:bold;color:#101C32;">${escapeHtml(senderName())}</div>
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
    problemsText,
    problemVariables,
    activeTransport,
    sendEmail,
    buildOtpEmail,
    verifySmtp,
    emailDiagnostics,
    smtpSettings,
    smtpProblems,
    resetSmtpTransport,
    NOT_CONFIGURED_MESSAGE
};
