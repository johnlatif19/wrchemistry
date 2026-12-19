const { authenticateStudent } = require('../../middleware/authentication');
const { db } = require('../../services/firebase');
const { BadRequestError, NotFoundError, ConflictError } = require('../../utils/errors');

module.exports = async (req, res, next) => {
    // متحمّل على /api/assignments مع غيره، فلازم نتأكد إن الطلب لينا
    if (!req.path.endsWith('-start')) return next();

    if (req.method !== 'POST') {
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

            const now = new Date();
            const assignmentData = assignmentDoc.data();
            const startDate = new Date(assignmentData.startDate);
            const endDate = new Date(assignmentData.endDate);

            if (now < startDate) {
                throw new BadRequestError('لم يبدأ وقت هذا الواجب بعد.');
            }

            if (now > endDate) {
                throw new BadRequestError('انتهى وقت هذا الواجب.');
            }

            const existingSubmission = await database.collection('submissions')
                .where('assignmentId', '==', assignmentId)
                .where('studentId', '==', req.user.uid)
                .limit(1)
                .get();

            if (!existingSubmission.empty) {
                throw new ConflictError('لقد قمت بتسليم هذا الواجب بالفعل.');
            }

            const attemptsSnapshot = await database.collection('attempts')
                .where('assignmentId', '==', assignmentId)
                .where('studentId', '==', req.user.uid)
                .get();

            const attempts = [];
            attemptsSnapshot.forEach(doc => attempts.push({ id: doc.id, ...doc.data() }));

            // لو فيه محاولة شغالة، نرجّعها بالوقت المتبقي بدل ما نعمل واحدة جديدة.
            // قبل كدا كل تحديث للصفحة كان بيفتح محاولة جديدة ويصفّر الوقت.
            const inProgress = attempts.find(a => a.status === 'in_progress');

            if (inProgress) {
                const elapsedSeconds = Math.floor((now - new Date(inProgress.startedAt)) / 1000);
                const totalSeconds = (Number(assignmentData.duration) || 60) * 60;
                const remainingSeconds = Math.max(0, totalSeconds - elapsedSeconds);

                return res.status(200).json({
                    status: 'success',
                    message: 'تم استئناف المحاولة.',
                    data: {
                        attemptId: inProgress.id,
                        duration: assignmentData.duration,
                        remainingSeconds,
                        resumed: true,
                        monitorPolicy: assignmentData.monitorPolicy
                    }
                });
            }

            // عدد المحاولات المسموح بها
            const maxAttempts = Number(assignmentData.maxAttempts) || 1;
            if (attempts.length >= maxAttempts) {
                throw new ConflictError(`استنفدت عدد المحاولات المسموح بها (${maxAttempts}).`);
            }

            const attemptRef = database.collection('attempts').doc();
            await attemptRef.set({
                assignmentId,
                studentId: req.user.uid,
                startedAt: now.toISOString(),
                status: 'in_progress'
            });

            return res.status(201).json({
                status: 'success',
                message: 'تم بدء الواجب بنجاح.',
                data: {
                    attemptId: attemptRef.id,
                    duration: assignmentData.duration,
                    remainingSeconds: (Number(assignmentData.duration) || 60) * 60,
                    monitorPolicy: assignmentData.monitorPolicy
                }
            });

        } catch (error) {
            return next(error);
        }
    });
};
