const { authenticateAdmin } = require('../../middleware/authentication');
const { isAdmin } = require('../../middleware/authorization');
const { db } = require('../../services/firebase');

module.exports = async (req, res, next) => {
    if (req.method !== 'GET') {
        return res.status(405).json({ message: 'Method Not Allowed' });
    }

    authenticateAdmin(req, res, (err) => {
        if (err) return next(err);

        isAdmin(req, res, async (authErr) => {
            if (authErr) return next(authErr);

            try {
                const database = db();
                
                // بنجيب كل المقالات (المعلقة والمصححة) عشان الأستاذ يقدر يعدل أو يمسح
                const answersSnapshot = await database.collection('answers')
                    .where('type', '==', 'essay')
                    .get();

                const pendingEssays = [];

                for (const doc of answersSnapshot.docs) {
                    const answerData = doc.data();
                    
                    const userDoc = await database.collection('users').doc(answerData.studentId).get();
                    const assignmentDoc = await database.collection('assignments').doc(answerData.assignmentId).get();
                    const questionDoc = await database.collection('questions').doc(answerData.questionId).get();

                    pendingEssays.push({
                        answerId: doc.id,
                        studentName: userDoc.exists ? userDoc.data().fullName : 'غير معروف',
                        studentCode: userDoc.exists ? userDoc.data().studentCode : 'غير متاح',
                        studentPhone: userDoc.exists ? (userDoc.data().phone || '') : '',
                        studentId: answerData.studentId,
                        assignmentName: assignmentDoc.exists ? assignmentDoc.data().title : 'غير معروف',
                        assignmentId: answerData.assignmentId,
                        questionText: questionDoc.exists ? (questionDoc.data().text || '') : '',
                        questionImageUrl: questionDoc.exists
                            ? (questionDoc.data().imageUrl || null)
                            : (answerData.questionImageUrl || null),
                        textAnswer: answerData.textAnswer || '',
                        attachmentUrl: answerData.attachmentUrl || null,
                        score: answerData.score === undefined ? null : answerData.score,
                        feedback: answerData.feedback || '',
                        status: answerData.status || 'pending',
                        maxMarks: answerData.maxMarks,
                        submittedAt: answerData.createdAt
                    });
                }

                // المعلق الأول
                pendingEssays.sort((a, b) => {
                    const aPending = a.status === 'pending' ? 0 : 1;
                    const bPending = b.status === 'pending' ? 0 : 1;
                    if (aPending !== bPending) return aPending - bPending;
                    return String(b.submittedAt || '').localeCompare(String(a.submittedAt || ''));
                });

                return res.status(200).json({
                    status: 'success',
                    results: pendingEssays.length,
                    data: pendingEssays
                });

            } catch (error) {
                return next(error);
            }
        });
    });
};
