const { authenticateAdmin } = require('../../middleware/authentication');
const { isAdmin } = require('../../middleware/authorization');
const { db } = require('../../services/firebase');
const { BadRequestError, NotFoundError } = require('../../utils/errors');

module.exports = async (req, res, next) => {
    // لازم نتأكد إن الطلب لواجب واحد قبل أي authentication،
    // وإلا /api/assignments (قائمة الطلاب) هيرجع 401 بدل ما يكمل لـ index.js
    if (!req.query.id) return next();

    authenticateAdmin(req, res, (err) => {
        if (err) return next(err);

        isAdmin(req, res, async (authErr) => {
            if (authErr) return next(authErr);

            const assignmentId = req.query.id;

            try {
                const database = db();
                const assignmentRef = database.collection('assignments').doc(assignmentId);
                const assignmentDoc = await assignmentRef.get();

                if (!assignmentDoc.exists) {
                    throw new NotFoundError('الواجب غير موجود.');
                }

                if (req.method === 'GET') {
                    const questionsSnapshot = await database.collection('questions')
                        .where('assignmentId', '==', assignmentId)
                        .get();

                    const questions = [];
                    questionsSnapshot.forEach(doc => {
                        questions.push({ id: doc.id, ...doc.data() });
                    });
                    questions.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

                    return res.status(200).json({
                        status: 'success',
                        data: {
                            id: assignmentDoc.id,
                            ...assignmentDoc.data(),
                            questions
                        }
                    });
                }

                if (req.method === 'PUT' || req.method === 'PATCH') {
                    const updateData = req.body;
                    delete updateData.id;
                    delete updateData.teacherId;
                    
                    await assignmentRef.update({
                        ...updateData,
                        updatedAt: new Date().toISOString()
                    });

                    return res.status(200).json({
                        status: 'success',
                        message: 'تم تحديث الواجب بنجاح.'
                    });
                }

                if (req.method === 'DELETE') {
                    await assignmentRef.delete();
                    return res.status(200).json({
                        status: 'success',
                        message: 'تم حذف الواجب بنجاح.'
                    });
                }

                return next();

            } catch (error) {
                return next(error);
            }
        });
    });
};
