const config = require('../config/environment');
const { UnauthorizedError, AppError } = require('../utils/errors');

const STUDENT_COOKIE = 'student_id_token';

// تسجيل دخول حقيقي عند Firebase ويرجّع ID token صالح.
// لازم كده عشان نتحقق من كلمة المرور فعلاً — مش بس نتأكد إن الإيميل موجود.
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

const setStudentCookie = (res, idToken) => {
    res.cookie(STUDENT_COOKIE, idToken, {
        httpOnly: true,
        secure: config.isProduction,
        sameSite: 'lax',
        maxAge: 55 * 60 * 1000,
        path: '/'
    });
};

module.exports = {
    STUDENT_COOKIE,
    signInWithPassword,
    setStudentCookie
};
