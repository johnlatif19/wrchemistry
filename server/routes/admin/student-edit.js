const { authenticateAdmin } = require('../../middleware/authentication');
const { isAdmin } = require('../../middleware/authorization');
const { db, auth } = require('../../services/firebase');
const { NotFoundError, BadRequestError } = require('../../utils/errors');
const { logAction } = require('../../services/audit-log');

module.exports = async (req, res, next) => {
    authenticateAdmin(req, res, (err) => {
        if (err) return next(err);

        isAdmin(req, res, async (authErr) => {
            if (authErr) return next(authErr);

            const studentId = req.query.id;
            // مش طلب تعديل — سيب اللي بعده (قائمة الطلاب) ياخده
            if (!studentId) {
                return next();
            }

            try {
                const database = db();
                const studentRef = database.collection('users').doc(studentId);
                const studentDoc = await studentRef.get();

                if (!studentDoc.exists) {
                    throw new NotFoundError('الطالب غير موجود.');
                }

                if (req.method === 'PUT' || req.method === 'PATCH') {
                    const { fullName, studentCode, phone, email, password } = req.body;
                    const updateData = {};

                    if (fullName) updateData.fullName = fullName;
                    if (studentCode) updateData.studentCode = studentCode;
                    if (phone !== undefined && phone !== null) updateData.phone = phone;
                    if (email) updateData.email = email;

                    // الإيميل وكلمة المرور بيتغيروا في Firebase Auth كمان، مش في Firestore بس
                    const authUpdate = {};
                    if (email) authUpdate.email = String(email).trim();
                    if (password) {
                        if (String(password).length < 6) {
                            throw new BadRequestError('كلمة المرور لازم ٦ حروف على الأقل.');
                        }
                        authUpdate.password = String(password);
                    }

                    if (Object.keys(updateData).length === 0 && Object.keys(authUpdate).length === 0) {
                        throw new BadRequestError('لا توجد بيانات لتحديثها.');
                    }

                    if (Object.keys(authUpdate).length > 0) {
                        try {
                            await auth().updateUser(studentId, authUpdate);
                        } catch (error) {
                            if (error.code === 'auth/email-already-exists') {
                                throw new BadRequestError('الإيميل ده مسجل بالفعل لطالب تاني.');
                            }
                            if (error.code === 'auth/invalid-email') {
                                throw new BadRequestError('الإيميل غير صحيح.');
                            }
                            if (error.code === 'auth/user-not-found') {
                                throw new BadRequestError('حساب الطالب مش موجود في Firebase Auth.');
                            }
                            throw error;
                        }
                    }

                    if (Object.keys(updateData).length > 0) {
                        await studentRef.update(updateData);
                    }
                    await logAction('STUDENT_UPDATED', req.admin.username, { studentId, updateData }, req.ip);

                    return res.status(200).json({
                        status: 'success',
                        message: 'تم تحديث بيانات الطالب بنجاح.'
                    });
                }

                if (req.method === 'DELETE') {
                    // لازم يتحذف من Firebase Auth كمان، وإلا يفضل يقدر يسجل دخول
                    try {
                        await auth().deleteUser(studentId);
                    } catch (error) {
                        if (error.code !== 'auth/user-not-found') throw error;
                    }
                    await studentRef.delete();
                    await logAction('STUDENT_DELETED', req.admin.username, { studentId }, req.ip);
                    return res.status(200).json({
                        status: 'success',
                        message: 'تم حذف الطالب بنجاح.'
                    });
                }

                return res.status(405).json({ message: 'Method Not Allowed' });

            } catch (error) {
                return next(error);
            }
        });
    });
};
