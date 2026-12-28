const crypto = require('crypto');
const argon2 = require('argon2');
const jwt = require('jsonwebtoken');
const config = require('../../config/environment');
const { auth, db } = require('../../services/firebase');
const { sendEmail, buildOtpEmail, isEmailConfigured, smtpProblems, problemsText, problemVariables, NOT_CONFIGURED_MESSAGE } = require('../../services/email');
const { isValidEmail } = require('../../utils/sanitize');
const { AppError, BadRequestError, TooManyRequestsError } = require('../../utils/errors');
const { logAction } = require('../../services/audit-log');

// استعادة كلمة المرور بكود OTP.
//
// قبل كدا كان بيستخدم generatePasswordResetLink ويرجّع الرابط نفسه في الرد.
// يعني أي حد يكتب إيميل أي طالب ياخد رابط يعمل بيه باسورد جديد ويدخل حسابه.
//
// دلوقتي: كود 6 أرقام يتبعت على الإيميل، بنخزّن هاشه بس (Argon2id)، صالح 10 دقايق
// ومرة واحدة. بعد التحقق بنطلع توكن قصير العمر، وبيه بس يتغيّر الباسورد.
//
// ملاحظة مهمة عن التخزين: كلمة مرور الطالب مش متخزنة في Firestore خالص.
// Firebase Authentication هو اللي بيخزنها كـ hash (scrypt مملّح) جوه Firebase،
// والدخول بيتحقق منها عن طريق Firebase. فإحنا بنغيّرها بـ updateUser وبس —
// الباسورد الخام مش بيوصل Firestore ولا بيتكتب في أي لوج.

const RESET_COLLECTION = 'passwordResets';
const TICKET_PURPOSE = 'password_reset';
const TICKET_SECRET = `${config.jwt.secret}::password-reset`;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;

const settings = config.passwordReset;

// نفس الرد دايماً — عشان محدش يعرف إيميل مسجل ولا لأ
const GENERIC_SENT_MESSAGE =
    'لو البريد ده مسجل عندنا، هيوصلك كود من 6 أرقام على الإيميل خلال دقيقة. الكود صالح 10 دقايق.';
const GENERIC_CODE_ERROR = 'الكود غير صحيح أو انتهت صلاحيته. اطلب كود جديد.';
const GENERIC_TICKET_ERROR = 'انتهت صلاحية الجلسة. ابدأ الاستعادة من الأول.';

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');
const resetDocId = (email) => sha256(String(email).trim().toLowerCase());

const generateCode = () => String(crypto.randomInt(0, 10 ** settings.codeLength)).padStart(settings.codeLength, '0');

const ticketFor = (docId) => {
    const nonce = crypto.randomBytes(32).toString('hex');
    const token = jwt.sign(
        { d: docId, jti: nonce, purpose: TICKET_PURPOSE },
        TICKET_SECRET,
        { expiresIn: `${settings.ticketTtlMinutes}m` }
    );
    return { token, ticketHash: sha256(nonce) };
};

const readTicket = (token) => {
    if (!token || typeof token !== 'string') throw new BadRequestError(GENERIC_TICKET_ERROR);

    let payload;
    try {
        payload = jwt.verify(token, TICKET_SECRET);
    } catch {
        throw new BadRequestError(GENERIC_TICKET_ERROR);
    }

    if (!payload || payload.purpose !== TICKET_PURPOSE || !payload.d || !payload.jti) {
        throw new BadRequestError(GENERIC_TICKET_ERROR);
    }

    return payload;
};

// ---------------------------------------------------------------------------
// 1) طلب كود
// ---------------------------------------------------------------------------
const requestCode = async (req, res) => {
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';

    if (!email || !isValidEmail(email)) {
        throw new BadRequestError('أدخل بريد إلكتروني صحيح.');
    }

    // لو الإرسال مش متظبط، بنقولها بصراحة بدل ما نسيب الطالب مستني كود مش جاي
    if (!isEmailConfigured()) {
        const problems = smtpProblems();
        const detail = problemsText(problems);

        console.error('Password reset blocked by mail config:', detail);

        throw new AppError(
            problems.length
                ? `خدمة إرسال الكود مش متظبطة على الخادم (${problemVariables(problems)}). تواصل مع الأستاذ.`
                : NOT_CONFIGURED_MESSAGE,
            503
        );
    }

    const database = db();
    const ref = database.collection(RESET_COLLECTION).doc(resetDocId(email));
    const now = Date.now();
    const existing = await ref.get();
    const previous = existing.exists ? existing.data() : null;

    // منع السبام: كود واحد كل دقيقة، و5 كودات في الساعة لنفس الإيميل
    if (previous) {
        const lastSentAt = Number(previous.createdAt) || 0;
        const elapsed = Math.floor((now - lastSentAt) / 1000);

        if (elapsed >= 0 && elapsed < settings.resendCooldownSeconds) {
            throw new TooManyRequestsError(
                `استنى ${settings.resendCooldownSeconds - elapsed} ثانية قبل ما تطلب كود جديد.`
            );
        }

        const windowStart = Number(previous.windowStartedAt) || 0;
        const withinHour = now - windowStart < 60 * 60 * 1000;
        const count = withinHour ? (Number(previous.requestCount) || 0) : 0;

        if (withinHour && count >= settings.maxRequestsPerHour) {
            throw new TooManyRequestsError('طلبت كودات كتير. حاول تاني بعد ساعة.');
        }
    }

    const withinHour = previous && now - (Number(previous.windowStartedAt) || 0) < 60 * 60 * 1000;
    const requestCount = withinHour ? (Number(previous.requestCount) || 0) + 1 : 1;
    const windowStartedAt = withinHour ? Number(previous.windowStartedAt) : now;

    // هل الإيميل ده حساب طالب فعلاً؟
    let uid = null;
    let skipReason = null;
    let lookupError = null;

    try {
        const userRecord = await auth().getUserByEmail(email);
        const userDoc = await database.collection('users').doc(userRecord.uid).get();
        if (!userDoc.exists) {
            skipReason = 'no_user_profile';
        } else if (userDoc.data().role !== 'student') {
            skipReason = 'not_a_student';
        } else {
            uid = userRecord.uid;
        }
    } catch (error) {
        if (error.code === 'auth/user-not-found' || error.code === 'auth/invalid-email') {
            skipReason = 'not_registered';
        } else {
            lookupError = error;
        }
    }

    // فشل حقيقي في السيرفر مش «الإيميل مش مسجل» — لازم يبان، مش يتحول لرسالة نجاح كذابة
    if (lookupError) {
        const code = lookupError.code || lookupError.message || 'LOOKUP_FAILED';
        console.error('Password reset lookup failed:', code);
        await logAction('PASSWORD_RESET_FAILED', null, { email, reason: 'lookup_error', code }, req.ip);
        throw new AppError('تعذر التحقق من الحساب الآن. حاول تاني بعد شوية، ولو المشكلة استمرت تواصل مع الأستاذ.', 503);
    }

    if (!uid) {
        await logAction('PASSWORD_RESET_SKIPPED', null, { email, reason: skipReason }, req.ip);

        return res.status(200).json({
            status: 'success',
            message: GENERIC_SENT_MESSAGE,
            data: { email, expiresInMinutes: settings.codeTtlMinutes }
        });
    }

    const code = generateCode();
    const codeHash = await argon2.hash(code, { type: argon2.argon2id });

    await ref.set({
        uid,
        email,
        codeHash,
        attempts: 0,
        consumed: false,
        ticketHash: null,
        ticketExpiresAt: null,
        createdAt: now,
        expiresAt: now + settings.codeTtlMinutes * 60 * 1000,
        requestCount,
        windowStartedAt,
        ipAddress: req.ip || null
    });

    try {
        const message = buildOtpEmail({ code, minutes: settings.codeTtlMinutes });
        await sendEmail({ to: email, ...message });
    } catch (error) {
        // مفيش كود اتبعت — منمسحش السجل عشان الكود ميبقاش صالح وهو مش واصل
        await ref.delete().catch(() => {});

        const code = error.smtp ? error.smtp.code : (error.code || 'SEND_FAILED');
        await logAction('PASSWORD_RESET_FAILED', uid, {
            email,
            reason: 'send_failed',
            code,
            smtp: error.smtp || null
        }, req.ip);

        throw new AppError(
            `تعذر إرسال الكود الآن (${code}). حاول تاني، ولو المشكلة استمرت تواصل مع الأستاذ.`,
            error.statusCode === 503 ? 503 : 502
        );
    }

    await logAction('PASSWORD_RESET_REQUESTED', uid, { email }, req.ip);

    return res.status(200).json({
        status: 'success',
        message: GENERIC_SENT_MESSAGE,
        data: { email, expiresInMinutes: settings.codeTtlMinutes }
    });
};

// ---------------------------------------------------------------------------
// 2) التحقق من الكود
// ---------------------------------------------------------------------------
const verifyCode = async (req, res) => {
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const code = typeof req.body.code === 'string' ? req.body.code.trim() : String(req.body.code || '').trim();

    if (!email || !isValidEmail(email) || !/^\d{4,8}$/.test(code)) {
        throw new BadRequestError(GENERIC_CODE_ERROR);
    }

    const database = db();
    const docId = resetDocId(email);
    const ref = database.collection(RESET_COLLECTION).doc(docId);
    const snapshot = await ref.get();

    if (!snapshot.exists) throw new BadRequestError(GENERIC_CODE_ERROR);

    const data = snapshot.data();
    const now = Date.now();

    if (data.consumed || !data.codeHash) throw new BadRequestError(GENERIC_CODE_ERROR);
    if (Number(data.expiresAt) <= now) throw new BadRequestError(GENERIC_CODE_ERROR);
    if ((Number(data.attempts) || 0) >= settings.maxVerifyAttempts) {
        throw new BadRequestError(GENERIC_CODE_ERROR);
    }

    let isValid = false;
    try {
        isValid = await argon2.verify(data.codeHash, code);
    } catch {
        isValid = false;
    }

    if (!isValid) {
        const attempts = (Number(data.attempts) || 0) + 1;
        const patch = { attempts };

        // خلصت المحاولات: الكود يبقى لاغي، لازم يطلب واحد جديد
        if (attempts >= settings.maxVerifyAttempts) {
            patch.consumed = true;
            patch.consumedReason = 'too_many_attempts';
        }

        await ref.update(patch);
        throw new BadRequestError(GENERIC_CODE_ERROR);
    }

    const { token, ticketHash } = ticketFor(docId);

    await ref.update({
        attempts: (Number(data.attempts) || 0) + 1,
        verifiedAt: now,
        ticketHash,
        ticketExpiresAt: now + settings.ticketTtlMinutes * 60 * 1000
    });

    return res.status(200).json({
        status: 'success',
        message: 'تم التحقق من الكود. اكتب كلمة المرور الجديدة.',
        data: { resetToken: token, expiresInMinutes: settings.ticketTtlMinutes }
    });
};

// ---------------------------------------------------------------------------
// 3) تعيين كلمة المرور الجديدة
// ---------------------------------------------------------------------------
const resetPassword = async (req, res) => {
    const password = typeof req.body.password === 'string' ? req.body.password : '';

    if (password.length < MIN_PASSWORD_LENGTH) {
        throw new BadRequestError(`كلمة المرور يجب أن تكون ${MIN_PASSWORD_LENGTH} أحرف على الأقل.`);
    }

    if (password.length > MAX_PASSWORD_LENGTH) {
        throw new BadRequestError('كلمة المرور طويلة جداً.');
    }

    const payload = readTicket(req.body.resetToken);

    const database = db();
    const ref = database.collection(RESET_COLLECTION).doc(payload.d);
    const snapshot = await ref.get();

    if (!snapshot.exists) throw new BadRequestError(GENERIC_TICKET_ERROR);

    const data = snapshot.data();
    const now = Date.now();

    // مرة واحدة بس: نفس التوكن ميتنفعش تاني
    if (data.consumed || !data.ticketHash) throw new BadRequestError(GENERIC_TICKET_ERROR);
    if (sha256(payload.jti) !== data.ticketHash) throw new BadRequestError(GENERIC_TICKET_ERROR);
    if (Number(data.ticketExpiresAt) <= now) throw new BadRequestError(GENERIC_TICKET_ERROR);

    try {
        // Firebase بيخزّن الباسورد الجديد كـ hash مملّح — إحنا مش بنشوفه ولا بنخزنه
        await auth().updateUser(data.uid, { password });
    } catch (error) {
        if (error.code === 'auth/invalid-password') {
            throw new BadRequestError(`كلمة المرور ضعيفة. لازم ${MIN_PASSWORD_LENGTH} أحرف على الأقل.`);
        }
        if (error.code === 'auth/user-not-found') {
            throw new BadRequestError(GENERIC_TICKET_ERROR);
        }
        throw error;
    }

    await ref.update({
        consumed: true,
        consumedReason: 'password_reset',
        usedAt: now,
        codeHash: null,
        ticketHash: null
    });

    // أي جلسة قديمة متبقية تبقى مش قادرة تجدد نفسها
    await auth().revokeRefreshTokens(data.uid).catch((error) => {
        console.error('Failed to revoke refresh tokens:', error.message);
    });

    await logAction('STUDENT_PASSWORD_RESET', data.uid, { email: data.email }, req.ip);

    return res.status(200).json({
        status: 'success',
        message: 'تم تغيير كلمة المرور بنجاح. سجل الدخول بكلمة المرور الجديدة.'
    });
};

// ---------------------------------------------------------------------------
// التوجيه — كله متظبط على نفس المسار /api/auth/forgot-password
// ---------------------------------------------------------------------------
module.exports = async (req, res, next) => {
    if (req.method !== 'POST') {
        return res.status(405).json({ message: 'Method Not Allowed' });
    }

    // req.path هنا بالنسبة للـ mount، يعني '/' أو '/verify' أو '/reset'
    const route = String(req.path || '/').replace(/\/+$/, '') || '/';

    try {
        if (route === '/verify') return await verifyCode(req, res);
        if (route === '/reset') return await resetPassword(req, res);
        if (route === '/') return await requestCode(req, res);

        return res.status(404).json({ status: 'fail', message: 'API route not found' });
    } catch (error) {
        return next(error);
    }
};
