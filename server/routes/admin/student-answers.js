const { authenticateAdmin } = require('../../middleware/authentication');
const { isAdmin } = require('../../middleware/authorization');
const { db } = require('../../services/firebase');
const { BadRequestError } = require('../../utils/errors');

// كل إجابات طالب في واجب واحد: الاختياري والمقالي، مع نص السؤال والدرجة.
module.exports = async (req, res, next) => {
    if (req.method !== 'GET') {
        return res.status(405).json({ message: 'Method Not Allowed' });
    }

    authenticateAdmin(req, res, (err) => {
        if (err) return next(err);

        isAdmin(req, res, async (authErr) => {
            if (authErr) return next(authErr);

            try {
                const { assignmentId, studentId } = req.query;

                if (!assignmentId || !studentId) {
                    throw new BadRequestError('الواجب والطالب مطلوبين.');
                }

                const database = db();

                const [userDoc, assignmentDoc] = await Promise.all([
                    database.collection('users').doc(studentId).get(),
                    database.collection('assignments').doc(assignmentId).get()
                ]);

                const questionsSnapshot = await database.collection('questions')
                    .where('assignmentId', '==', assignmentId)
                    .get();

                const questionsMap = {};
                questionsSnapshot.forEach(doc => {
                    const q = doc.data();
                    questionsMap[doc.id] = {
                        text: q.text || '',
                        type: q.type,
                        imageUrl: q.imageUrl || null,
                        order: q.order || 0,
                        marks: q.marks || 0
                    };
                });

                const answersSnapshot = await database.collection('answers')
                    .where('assignmentId', '==', assignmentId)
                    .where('studentId', '==', studentId)
                    .get();

                const answers = [];
                answersSnapshot.forEach(doc => {
                    const a = doc.data();
                    const q = questionsMap[a.questionId] || {};
                    answers.push({
                        answerId: doc.id,
                        questionId: a.questionId,
                        questionText: q.text || a.questionText || '',
                        questionType: q.type || a.type,
                        questionImageUrl: q.imageUrl || a.questionImageUrl || null,
                        order: q.order || 0,
                        type: a.type,
                        selectedChoice: a.selectedChoice || null,
                        textAnswer: a.textAnswer || null,
                        attachmentUrl: a.attachmentUrl || null,
                        correctAnswer: a.correctAnswer || null,
                        isCorrect: a.isCorrect === undefined ? null : a.isCorrect,
                        score: a.score === undefined ? null : a.score,
                        maxMarks: a.maxMarks || q.marks || 0,
                        status: a.status || null,
                        feedback: a.feedback || null,
                        gradedAt: a.gradedAt || null
                    });
                });

                answers.sort((x, y) => (x.order || 0) - (y.order || 0));

                const submissionSnapshot = await database.collection('submissions')
                    .where('assignmentId', '==', assignmentId)
                    .where('studentId', '==', studentId)
                    .limit(1)
                    .get();

                let submission = null;
                if (!submissionSnapshot.empty) {
                    const sub = submissionSnapshot.docs[0];
                    submission = { id: sub.id, ...sub.data() };
                }

                return res.status(200).json({
                    status: 'success',
                    data: {
                        student: {
                            id: studentId,
                            fullName: userDoc.exists ? (userDoc.data().fullName || 'غير معروف') : 'غير معروف',
                            phone: userDoc.exists ? (userDoc.data().phone || '') : ''
                        },
                        assignment: {
                            id: assignmentId,
                            title: assignmentDoc.exists ? (assignmentDoc.data().title || 'غير معروف') : 'غير معروف'
                        },
                        submission,
                        answers
                    }
                });

            } catch (error) {
                return next(error);
            }
        });
    });
};
