const { authenticateStudent } = require('../../middleware/authentication');
const { db } = require('../../services/firebase');
const { NotFoundError, BadRequestError } = require('../../utils/errors');

module.exports = async (req, res, next) => {
    if (!req.path.endsWith('-questions')) return next();

    if (req.method !== 'GET') {
        return res.status(405).json({ message: 'Method Not Allowed' });
    }

    authenticateStudent(req, res, async (err) => {
        if (err) return next(err);

        try {
            const assignmentId = req.query.id;
            if (!assignmentId) {
                throw new BadRequestError('معرف الواجب مطلوب.');
            }

            const database = db();
            const assignmentDoc = await database.collection('assignments').doc(assignmentId).get();
            
            if (!assignmentDoc.exists) {
                throw new NotFoundError('الواجب غير موجود.');
            }

            const existingSubmission = await database.collection('submissions')
                .where('assignmentId', '==', assignmentId)
                .where('studentId', '==', req.user.uid)
                .limit(1)
                .get();

            if (!existingSubmission.empty) {
                throw new BadRequestError('لا يمكنك عرض الأسئلة بعد تسليم الواجب.');
            }

            // where + orderBy على حقلين مختلفين محتاج composite index،
            // فبنجيب الأسئلة بالـ assignmentId بس وبنرتبهم في الكود
            const questionsSnapshot = await database.collection('questions')
                .where('assignmentId', '==', assignmentId)
                .get();

            const assignmentData = assignmentDoc.data();
            const questions = [];

            questionsSnapshot.forEach(doc => {
                const qData = doc.data();
                const imageUrl = qData.imageUrl || null;
                questions.push({
                    id: doc.id,
                    type: qData.type,
                    imageUrl,
                    // سؤال بصورة: الاختيارات جوّا الصورة، فالطالب بيختار حرف
                    options: imageUrl && qData.type === 'mcq' ? 'letters' : 'text',
                    // النص والاختيارات بترجع للأسئلة القديمة بس
                    text: imageUrl ? '' : (qData.text || ''),
                    choices: imageUrl ? [] : (qData.choices || []),
                    marks: qData.marks,
                    order: qData.order
                });
            });

            if (assignmentData.randomOrder) {
                questions.sort(() => Math.random() - 0.5);
            } else {
                questions.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
            }

            return res.status(200).json({
                status: 'success',
                data: questions
            });

        } catch (error) {
            return next(error);
        }
    });
};
