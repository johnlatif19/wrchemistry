const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

const requiredEnvVars = [
    'FIREBASE_CONFIG',
    'CLOUDINARY_CLOUD_NAME',
    'CLOUDINARY_API_KEY',
    'CLOUDINARY_API_SECRET',
    'ADMIN_USERNAME',
    'ADMIN_PASSWORD_HASH',
    'JWT_SECRET'
];

function validateEnvironment() {
    const missingVars = [];
    const invalidVars = [];

    requiredEnvVars.forEach((varName) => {
        const value = process.env[varName];
        if (!value || value.trim() === '') {
            missingVars.push(varName);
        }
    });

    if (missingVars.length > 0) {
        console.error('ERROR: Missing required environment variables:');
        missingVars.forEach((varName) => console.error(`- ${varName}`));
        console.error('Application cannot start without these variables.');
        process.exit(1);
    }

    try {
        const firebaseConfig = JSON.parse(process.env.FIREBASE_CONFIG);
        if (!firebaseConfig.project_id || !firebaseConfig.private_key || !firebaseConfig.client_email) {
            invalidVars.push('FIREBASE_CONFIG (missing required fields)');
        }
    } catch (error) {
        invalidVars.push('FIREBASE_CONFIG (invalid JSON format)');
    }

    if (process.env.JWT_SECRET.length < 32) {
        invalidVars.push('JWT_SECRET (must be at least 32 characters long)');
    }

    if (!process.env.ADMIN_PASSWORD_HASH.startsWith('$argon2id$')) {
        invalidVars.push('ADMIN_PASSWORD_HASH (must be an Argon2id hash)');
    }

    if (invalidVars.length > 0) {
        console.error('ERROR: Invalid environment variable configuration:');
        invalidVars.forEach((varName) => console.error(`- ${varName}`));
        process.exit(1);
    }

    if (process.env.NODE_ENV === 'production') {
        if (process.env.JWT_SECRET === 'secret' || process.env.JWT_SECRET === 'development') {
            console.error('ERROR: Weak JWT_SECRET detected in production. Exiting.');
            process.exit(1);
        }
    }
}

validateEnvironment();

const DEFAULT_SENDER_NAME = 'Mr. Walid Al-Roudi';

const HOSTNAME_PATTERN = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
const IPV4_PATTERN = /^(\d{1,3}\.){3}\d{1,3}$/;
const EMAIL_PATTERN = /^[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;

const unwrap = (value) => String(value).trim().replace(/^["']+|["']+$/g, '').trim();

const readVariable = (name) => {
    const raw = process.env[name];
    if (raw == null) return { name, raw: null, value: null, prefixed: false };
    const value = unwrap(raw);
    const prefix = new RegExp(`^${name}\\s*=\\s*`, 'i');
    const prefixed = prefix.test(value);
    return { name, raw: String(raw), value: prefixed ? value.replace(prefix, '').trim() : value, prefixed };
};

const isHostname = (value) => HOSTNAME_PATTERN.test(value) || IPV4_PATTERN.test(value) || value.toLowerCase() === 'localhost';

const isPortNumber = (value) => /^\d{1,5}$/.test(value) && Number(value) >= 1 && Number(value) <= 65535;

const isEmailAddress = (value) => EMAIL_PATTERN.test(String(value || '').trim());

const parseSender = (value) => {
    const raw = unwrap(value || '');
    if (!raw) return { name: null, address: null };

    const withName = raw.match(/^(.*)<([^<>]+)>\s*$/);
    if (withName) {
        const name = withName[1].trim().replace(/^"(.*)"$/, '$1').trim();
        return { name: name || null, address: withName[2].trim() };
    }

    return { name: null, address: raw };
};

const smtpHost = readVariable('SMTP_HOST');
const smtpPort = readVariable('SMTP_PORT');
const smtpUser = readVariable('SMTP_USER');
const smtpPass = readVariable('SMTP_PASS');
const smtpSecure = readVariable('SMTP_SECURE');
const emailFrom = readVariable('EMAIL_FROM');
const emailFromName = readVariable('EMAIL_FROM_NAME');

const mailProblems = [];
const addProblem = (variable, value, problem) => mailProblems.push({ variable, value: value == null ? null : String(value), problem });
const flagged = (name) => mailProblems.some((item) => item.variable === name);

const flagPrefixed = (variable) => {
    if (variable.prefixed) addProblem(variable.name, variable.raw, 'القيمة فيها "KEY=" في أولها — لازم تحط الاسم في خانة الـ Key والقيمة بس في خانة الـ Value');
};

[smtpHost, smtpPort, smtpUser, smtpPass, smtpSecure, emailFrom, emailFromName].forEach(flagPrefixed);

const swapped = Boolean(smtpHost.value && isPortNumber(smtpHost.value) && smtpPort.value && isHostname(smtpPort.value));

if (swapped) {
    addProblem('SMTP_HOST', smtpHost.value, `القيمتين متبدلين: SMTP_HOST فيه المنفذ و SMTP_PORT فيه اسم السيرفر (${smtpPort.value})`);
} else {
    if (smtpHost.value && !isHostname(smtpHost.value) && !flagged('SMTP_HOST')) {
        if (isPortNumber(smtpHost.value)) {
            addProblem('SMTP_HOST', smtpHost.value, 'ده رقم منفذ مش اسم سيرفر — السيرفر مكانه في SMTP_HOST والمنفذ في SMTP_PORT');
        } else {
            addProblem('SMTP_HOST', smtpHost.value, 'مش اسم سيرفر صحيح — اكتب حاجة زي smtp.gmail.com');
        }
    }

    if (smtpPort.value && !isPortNumber(smtpPort.value) && !flagged('SMTP_PORT')) {
        addProblem('SMTP_PORT', smtpPort.value, 'مش رقم منفذ صحيح — اكتب 587 أو 465');
    }
}

if (smtpSecure.value && !['true', 'false'].includes(smtpSecure.value.toLowerCase())) {
    addProblem('SMTP_SECURE', smtpSecure.value, 'القيمة لازم تكون true أو false');
}

const senderParsed = parseSender(emailFrom.value);
const fromIsValid = Boolean(!emailFrom.prefixed && senderParsed.address && isEmailAddress(senderParsed.address));

if (emailFrom.value && !fromIsValid && !flagged('EMAIL_FROM')) {
    addProblem('EMAIL_FROM', emailFrom.raw, 'مش بريد إلكتروني صحيح — اكتب البريد بس زي name@gmail.com');
}

const resolveEmailSender = () => {
    const name = emailFromName.value || senderParsed.name || DEFAULT_SENDER_NAME;

    if (emailFrom.value) {
        return { address: fromIsValid ? senderParsed.address : null, name };
    }

    const user = smtpUser.value;
    return { address: user && isEmailAddress(user) ? user : null, name };
};

const emailSender = resolveEmailSender();

const appHost = (() => {
    try {
        const host = new URL(process.env.APP_URL || '').hostname;
        return host && host.includes('.') ? host : null;
    } catch {
        return null;
    }
})();

const optionalBool = (value) => (value == null || String(value).trim() === '' ? null : String(value).trim().toLowerCase() === 'true');

const optionalNumber = (value) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

const config = {
    env: process.env.NODE_ENV || 'development',
    appUrl: process.env.APP_URL || 'http://localhost:3000',
    port: process.env.PORT || 3000,
    isProduction: process.env.NODE_ENV === 'production',
    
    firebase: {
        config: process.env.FIREBASE_CONFIG,
        // مفتاح الويب العام (مش سر) — بيستخدم في التحقق من كلمة مرور الطالب
        apiKey: process.env.FIREBASE_API_KEY || null
    },
    
    cloudinary: {
        cloudName: process.env.CLOUDINARY_CLOUD_NAME,
        apiKey: process.env.CLOUDINARY_API_KEY,
        apiSecret: process.env.CLOUDINARY_API_SECRET
    },
    
    admin: {
        username: process.env.ADMIN_USERNAME,
        passwordHash: process.env.ADMIN_PASSWORD_HASH
    },

    // إرسال كود استعادة كلمة المرور. اختيارية عن قصد:
    // لو مش موجودة، الموقع بيشتغل عادي وصفحة الاستعادة بتقول للطالب يتواصل مع الأستاذ.
    // الترتيب: SMTP الأول، وبعده Brevo، وبعده Resend.
    email: {
        smtp: {
            host: smtpHost.value || null,
            port: optionalNumber(smtpPort.value) || 587,
            secure: optionalBool(smtpSecure.value),
            requireTls: optionalBool(process.env.SMTP_REQUIRE_TLS),
            heloName: process.env.SMTP_HELO_NAME ? unwrap(process.env.SMTP_HELO_NAME) : appHost,
            user: smtpUser.value || null,
            pass: smtpPass.value || null,
            connectionTimeoutMs: optionalNumber(process.env.SMTP_CONNECTION_TIMEOUT_MS) || 6000,
            greetingTimeoutMs: optionalNumber(process.env.SMTP_GREETING_TIMEOUT_MS) || 6000,
            socketTimeoutMs: optionalNumber(process.env.SMTP_SOCKET_TIMEOUT_MS) || 10000,
            dnsTimeoutMs: optionalNumber(process.env.SMTP_DNS_TIMEOUT_MS) || 5000
        },
        problems: mailProblems,
        fromValid: Boolean(emailSender.address),
        raw: {
            SMTP_HOST: smtpHost.raw,
            SMTP_PORT: smtpPort.raw,
            SMTP_USER: smtpUser.raw,
            SMTP_PASS: smtpPass.raw ? '***' : null,
            SMTP_SECURE: smtpSecure.raw,
            EMAIL_FROM: emailFrom.raw,
            EMAIL_FROM_NAME: emailFromName.raw
        },
        brevoApiKey: process.env.BREVO_API_KEY || null,
        resendApiKey: process.env.RESEND_API_KEY || null,
        from: emailSender.address,
        fromName: emailSender.name
    },
    
    jwt: {
        secret: process.env.JWT_SECRET,
        expiresIn: '15m',
        refreshExpiresIn: '7d'
    },
    
    passwordReset: {
        codeLength: 6,
        codeTtlMinutes: 10,
        ticketTtlMinutes: 15,
        maxVerifyAttempts: 5,
        resendCooldownSeconds: 60,
        maxRequestsPerHour: 5
    },

    security: {
        rateLimitWindowMs: 15 * 60 * 1000,
        rateLimitMax: 100,
        loginRateLimitMax: 5,
        maxFileSize: 5 * 1024 * 1024,
        allowedImageTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif']
    }
};

module.exports = config;
