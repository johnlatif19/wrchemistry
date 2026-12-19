const { db } = require('../../services/firebase');
const { signInWithPassword, setStudentCookie } = require('../../services/student-auth');
const { BadRequestError, UnauthorizedError } = require('../../utils/errors');
const { logAction } = require('../../services/audit-log');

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

        setStudentCookie(res, idToken);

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
