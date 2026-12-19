const { auth, db } = require('../../services/firebase');
const { BadRequestError, ConflictError } = require('../../utils/errors');
const { authenticateAdmin } = require('../../middleware/authentication');
const { isAdmin } = require('../../middleware/authorization');
const { logAction } = require('../../services/audit-log');

module.exports = async (req, res, next) => {
    if (req.method !== 'POST') {
        return res.status(405).json({ message: 'Method Not Allowed' });
    }

    authenticateAdmin(req, res, (err) => {
        if (err) return next(err);

        isAdmin(req, res, async (authErr) => {
            if (authErr) return next(authErr);

            try {
                const { fullName, email, password, studentCode, phone } = req.body;

                if (!fullName || !email || !password || !studentCode) {
                    throw new BadRequestError('الاسم والإيميل وكلمة المرور وكود الطالب مطلوبين.');
                }

                if (String(password).length < 6) {
                    throw new BadRequestError('كلمة المرور لازم ٦ حروف على الأقل.');
                }

                const database = db();

                const existingCode = await database.collection('users')
                    .where('studentCode', '==', String(studentCode).trim())
                    .limit(1)
                    .get();

                if (!existingCode.empty) {
                    throw new ConflictError('كود الطالب مستخدم بالفعل.');
                }

                let userRecord;
                try {
                    userRecord = await auth().createUser({
                        email: String(email).trim(),
                        password: String(password),
                        displayName: String(fullName).trim(),
                        emailVerified: false
                    });
                } catch (error) {
                    if (error.code === 'auth/email-already-exists') {
                        throw new ConflictError('الإيميل ده مسجل بالفعل.');
                    }
                    if (error.code === 'auth/invalid-password') {
                        throw new BadRequestError('كلمة المرور ضعيفة.');
                    }
                    if (error.code === 'auth/invalid-email') {
                        throw new BadRequestError('الإيميل غير صحيح.');
                    }
                    throw error;
                }

                await database.collection('users').doc(userRecord.uid).set({
                    fullName: String(fullName).trim(),
                    email: String(email).trim(),
                    studentCode: String(studentCode).trim(),
                    phone: phone ? String(phone).trim() : '',
                    role: 'student',
                    createdAt: new Date().toISOString()
                });

                await logAction('STUDENT_CREATED', req.admin.username, {
                    uid: userRecord.uid,
                    studentCode: String(studentCode).trim()
                }, req.ip);

                return res.status(201).json({
                    status: 'success',
                    message: 'تم إضافة الطالب بنجاح.',
                    data: { uid: userRecord.uid }
                });

            } catch (error) {
                return next(error);
            }
        });
    });
};
