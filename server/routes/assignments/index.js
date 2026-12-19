const { authenticateStudent } = require('../../middleware/authentication');
const { authenticateAdmin } = require('../../middleware/authentication');
const { isAdmin } = require('../../middleware/authorization');
const { db } = require('../../services/firebase');
const { BadRequestError } = require('../../utils/errors');
const { logAction } = require('../../services/audit-log');

module.exports = async (req, res, next) => {
    if (req.method === 'GET') {
        return authenticateStudent(req, res, async (err) => {
            if (err) return next(err);
            try {
                const { status } = req.query;
                const database = db();
                const now = new Date().toISOString();

                // استعلام واحد على status بس، والفلترة والترتيب في الكود.
                // أي where على أكتر من حقل مع orderBy محتاج composite index في Firestore،
                // ولو مش متعمول بيرجع 500. كده مفيش أي اعتماد على indexes.
                const snapshot = await database.collection('assignments')
                    .where('status', '==', 'published')
                    .get();

                // الواجبات اللي الطالب سلّمها خلاص مش بتظهر في المتاح
                const doneIds = new Set();
                const mySubmissions = await database.collection('submissions')
                    .where('studentId', '==', req.user.uid)
                    .get();
                mySubmissions.forEach(d => {
                    const sub = d.data();
                    if (sub.assignmentId) doneIds.add(sub.assignmentId);
                });

                const assignments = [];
                snapshot.forEach(doc => {
                    const data = doc.data();

                    const hasStart = Boolean(data.startDate);
                    const hasEnd = Boolean(data.endDate);
                    if (status === 'upcoming' && !(hasStart && data.startDate > now)) return;
                    if (status === 'available' && !((!hasStart || data.startDate <= now) && (!hasEnd || data.endDate >= now))) return;
                    if (status === 'completed' && !(hasEnd && data.endDate < now)) return;
                    if (!['upcoming', 'available', 'completed'].includes(status)) return;
                    if (status === 'available' && doneIds.has(doc.id)) return;

                    assignments.push({
                        id: doc.id,
                        title: data.title,
                        description: data.description,
                        startDate: data.startDate,
                        endDate: data.endDate,
                        duration: data.duration,
                        maxAttempts: data.maxAttempts
                    });
                });

                assignments.sort((a, b) => String(a.endDate || '9999').localeCompare(String(b.endDate || '9999')));

                return res.status(200).json({
                    status: 'success',
                    data: assignments
                });
            } catch (error) {
                return next(error);
            }
        });
    }

    if (req.method === 'POST') {
        return authenticateAdmin(req, res, (err) => {
            if (err) return next(err);
            isAdmin(req, res, async (authErr) => {
                if (authErr) return next(authErr);

                try {
                    const { title, description, maxAttempts, randomOrder, monitorPolicy, questions } = req.body;

                    if (!title || !questions || questions.length === 0) {
                        throw new BadRequestError('بيانات الواجب غير مكتملة.');
                    }

                    const database = db();
                    const assignmentRef = database.collection('assignments').doc();
                    const assignmentId = assignmentRef.id;

                    const assignmentData = {
                        title,
                        description: description || '',
                        startDate: null,
                        endDate: null,
                        duration: null,
                        maxAttempts: Number(maxAttempts) || 1,
                        randomOrder: Boolean(randomOrder),
                        monitorPolicy: monitorPolicy || 'warning',
                        status: 'published',
                        teacherId: req.admin.username,
                        createdAt: new Date().toISOString()
                    };

                    await assignmentRef.set(assignmentData);

                    const batch = database.batch();
                    questions.forEach((q, index) => {
                        const questionRef = database.collection('questions').doc();
                        batch.set(questionRef, {
                            assignmentId,
                            type: q.type,
                            source: q.source || 'manual',
                            text: q.text || '',
                            imageUrl: q.imageUrl || null,
                            choices: q.choices || [],
                            correctAnswer: q.correctAnswer || null,
                            marks: Number(q.marks) || 1,
                            explanation: q.explanation || '',
                            order: index
                        });
                    });

                    await batch.commit();

                    await logAction('ASSIGNMENT_CREATED', req.admin.username, { assignmentId, title }, req.ip);

                    return res.status(201).json({
                        status: 'success',
                        message: 'تم إنشاء الواجب بنجاح.',
                        data: { id: assignmentId }
                    });

                } catch (error) {
                    return next(error);
                }
            });
        });
    }

    return res.status(405).json({ message: 'Method Not Allowed' });
};
