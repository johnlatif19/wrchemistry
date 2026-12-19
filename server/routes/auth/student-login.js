const config = require('../../config/environment');
const { db } = require('../../services/firebase');
const { BadRequestError, UnauthorizedError } = require('../../utils/errors');
const { AppError } = require('../../utils/errors');
const { logAction } = require('../../services/audit-log');

const STUDENT_COOKIE = 'student_id_token';

// بيعمل تسجيل دخول حقيقي عند Firebase ويرجّع ID token صالح.
// قبل كدا الكود كان بيجيب المستخدم بالإيميل ويدّي توكن من غير ما يتحقق
// من كلمة المرور خالص — يعني أي حد يعرف إيميل طالب كان يدخل مكانه.
const signInWithPassword = async (email, password) => {
    const apiKey = config.firebase.apiKey;
    if (!apiKey) {
        throw new AppError('إعدادات الدخول غير مكتملة على الخادم (FIREBASE_API_KEY).', 503);
    }

    const response = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`,
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password, returnSecureToken: true })
        }
    );

    const payload = await response.json().catch(() => ({}));

    if (!response.ok) {
        const code = payload && payload.error && payload.error.message;
        if (code === 'TOO_MANY_ATTEMPTS_TRY_LATER') {
            throw new AppError('محاولات كثيرة. حاول تاني بعد شوية.', 429);
        }
        throw new UnauthorizedError('البريد الإلكتروني أو كلمة المرور غير صحيحة.');
    }

    return { idToken: payload.idToken, uid: payload.localId };
};

module.exports = async (req, res, next) => {
    if (req.method !== 'POST') {
        return res.status(405).json({ message: 'Method Not Allowed' });
    }

    try {
        const { email, password } = req.body;

        if (!email || !password) {
            throw new BadRequestError('البريد الإلكتروني وكلمة المرور مطلوبان.');
        }

        const { idToken, uid } = await signInWithPassword(email, password);

        const database = db();
        const userDoc = await database.collection('users').doc(uid).get();

        if (!userDoc.exists || userDoc.data().role !== 'student') {
            throw new UnauthorizedError('هذا الحساب غير مصرح له بالدخول كطالب.');
        }

        res.cookie(STUDENT_COOKIE, idToken, {
            httpOnly: true,
            secure: config.isProduction,
            sameSite: 'lax',
            maxAge: 55 * 60 * 1000,
            path: '/'
        });

        await logAction('STUDENT_LOGIN', uid, {}, req.ip);

        return res.status(200).json({
            status: 'success',
            message: 'تم تسجيل الدخول بنجاح.',
            data: { uid, token: idToken }
        });

    } catch (error) {
        return next(error);
    }
};
