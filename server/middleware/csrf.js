const { ForbiddenError } = require('../utils/errors');

function allowedOrigins() {
    const list = [process.env.APP_URL || 'https://wrchemistry.vercel.app'];
    if (process.env.NODE_ENV !== 'production') {
        list.push('http://localhost:3000', 'http://127.0.0.1:3000');
    }
    return list.map((o) => String(o).trim().replace(/\/+$/, '')).filter(Boolean);
}

const csrfProtection = (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
        return next();
    }

    const raw = req.headers.origin || req.headers.referer;
    if (!raw) {
        return next(new ForbiddenError('فشل التحقق الأمني للطلب (CSRF). يرجى تحديث الصفحة.'));
    }

    let source;
    try {
        source = new URL(raw).origin;
    } catch {
        return next(new ForbiddenError('فشل التحقق الأمني للطلب (CSRF). يرجى تحديث الصفحة.'));
    }

    if (allowedOrigins().includes(source)) {
        return next();
    }

    return next(new ForbiddenError('فشل التحقق الأمني للطلب (CSRF). يرجى تحديث الصفحة.'));
};

module.exports = { csrfProtection };
