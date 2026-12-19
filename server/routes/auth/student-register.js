const { auth, db } = require('../../services/firebase');
const { BadRequestError, ConflictError, ForbiddenError } = require('../../utils/errors');
const { isValidEmail, isValidPhone } = require('../../utils/sanitize');
const { logAction } = require('../../services/audit-log');
const { signInWithPassword, setStudentCookie } = require('../../services/student-auth');

module.exports = async (req, res, next) => {
    if (req.method !== 'POST') {
        return res.status(405).json({ message: 'Method Not Allowed' });
    }

    try {
        const { fullName, email, phone, password } = req.body;

        if (!fullName || !email || !phone || !password) {
            throw new BadRequestError('جميع الحقول مطلوبة.');
        }

        if (!isValidEmail(email)) {
            throw new BadRequestError('البريد الإلكتروني غير صالح.');
        }

        if (!isValidPhone(phone)) {
            throw new BadRequestError('رقم الهاتف غير صالح.');
        }

        if (password.length < 8) {
            throw new BadRequestError('كلمة المرور يجب أن تكون 8 أحرف على الأقل.');
        }

        const database = db();

        // لو الأستاذ قفل التسجيل من الإعدادات، مفيش حد يعمل حساب بنفسه
        const settingsDoc = await database.collection('settings').doc('global').get();
        if (settingsDoc.exists && settingsDoc.data().allowRegistration === false) {
            throw new ForbiddenError('التسجيل مغلق حالياً. تواصل مع الأستاذ.');
        }

        const userRecord = await auth().createUser({
            email,
            password,
            displayName: fullName
        });

        await database.collection('users').doc(userRecord.uid).set({
            fullName,
            email,
            phone,
            role: 'student',
            createdAt: new Date().toISOString()
        });

        // بعد إنشاء الحساب بنسجّل دخوله فوراً عشان الجلسة تبقى شغالة
        const { idToken } = await signInWithPassword(email, password);
        setStudentCookie(res, idToken);

        await logAction('STUDENT_REGISTERED', userRecord.uid, { email }, req.ip);

        return res.status(201).json({
            status: 'success',
            message: 'تم إنشاء الحساب بنجاح.',
            data: { uid: userRecord.uid, token: idToken }
        });

    } catch (error) {
        if (error.code === 'auth/email-already-exists') {
            return next(new ConflictError('البريد الإلكتروني مستخدم بالفعل.'));
        }
        return next(error);
    }
};
