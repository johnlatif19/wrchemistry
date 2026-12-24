const { authenticateAdmin } = require('../../middleware/authentication');
const { isAdmin } = require('../../middleware/authorization');
const { db } = require('../../services/firebase');
const { BadRequestError, NotFoundError } = require('../../utils/errors');
const { buildQuestionDocs } = require('../../services/question-payload');
const { deleteImage } = require('../../services/cloudinary');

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
                    const body = { ...req.body };
                    delete body.id;
                    delete body.teacherId;

                    // الأسئلة بتتحدث لوحدها في collection/questions، مش جوه وثيقة الواجب
                    const newQuestions = Array.isArray(body.questions) ? body.questions : null;
                    delete body.questions;

                    if (Object.keys(body).length > 0) {
                        await assignmentRef.update({
                            ...body,
                            updatedAt: new Date().toISOString()
                        });
                    }

                    if (newQuestions) {
                        // كل سؤال لازم يكون صورة + حرف الإجابة الصحيحة (أو مقالي)
                        const questionDocs = buildQuestionDocs(newQuestions, assignmentId);

                        // بنستبدل الأسئلة القديمة بالجديدة بالكامل
                        const oldQuestions = await database.collection('questions')
                            .where('assignmentId', '==', assignmentId)
                            .get();

                        const oldPublicIds = [];
                        oldQuestions.forEach(doc => {
                            const publicId = doc.data().imagePublicId;
                            if (publicId) oldPublicIds.push(publicId);
                        });

                        const deleteBatch = database.batch();
                        oldQuestions.forEach(doc => deleteBatch.delete(doc.ref));
                        await deleteBatch.commit();

                        if (questionDocs.length > 0) {
                            const addBatch = database.batch();
                            questionDocs.forEach((questionDoc) => {
                                const questionRef = database.collection('questions').doc();
                                addBatch.set(questionRef, questionDoc);
                            });
                            await addBatch.commit();
                        }

                        // صور الأسئلة اللي اتشالت بتتمسح من Cloudinary (لو قدرت)
                        const keptIds = new Set(questionDocs.map(q => q.imagePublicId).filter(Boolean));
                        const removedIds = oldPublicIds.filter(id => !keptIds.has(id));
                        await Promise.all(removedIds.map(id => deleteImage(id)));
                    }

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
