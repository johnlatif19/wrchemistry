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

                // من غير orderBy عشان مانحتاجش composite index
                const snapshot = await database.collection('assignments').get();

                const assignments = [];
                snapshot.forEach(doc => {
                    const data = doc.data();
                    assignments.push({
                        id: doc.id,
                        title: data.title,
                        description: data.description,
                        startDate: data.startDate,
                        endDate: data.endDate,
                        duration: data.duration,
                        maxAttempts: data.maxAttempts,
                        status: data.status,
                        createdAt: data.createdAt
                    });
                });

                // عدد الأسئلة لكل واجب
                await Promise.all(assignments.map(async (a) => {
                    try {
                        const agg = await database.collection('questions')
                            .where('assignmentId', '==', a.id)
                            .count()
                            .get();
                        a.questionsCount = agg.data().count;
                    } catch (e) {
                        a.questionsCount = null;
                    }
                }));

                assignments.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

                return res.status(200).json({
                    status: 'success',
                    results: assignments.length,
                    data: assignments
                });

            } catch (error) {
                return next(error);
            }
        });
    });
};
