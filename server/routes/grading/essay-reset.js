const { authenticateAdmin } = require('../../middleware/authentication');
const { isAdmin } = require('../../middleware/authorization');
const { ungradeEssay } = require('../../services/grading');
const { BadRequestError } = require('../../utils/errors');
const { logAction } = require('../../services/audit-log');

// مسح تصحيح مقالي (إرجاع الدرجة للمقال)
module.exports = async (req, res, next) => {
    if (req.method !== 'POST') {
        return res.status(405).json({ message: 'Method Not Allowed' });
    }

    authenticateAdmin(req, res, (err) => {
        if (err) return next(err);

        isAdmin(req, res, async (authErr) => {
            if (authErr) return next(authErr);

            try {
                const { answerId } = req.body;

                if (!answerId) {
                    throw new BadRequestError('بيانات التصحيح غير مكتملة.');
                }

                await ungradeEssay(answerId);

                await logAction('ESSAY_UNGRADED', req.admin.username, { answerId }, req.ip);

                return res.status(200).json({
                    status: 'success',
                    message: 'تم مسح تصحيح المقال.'
                });

            } catch (error) {
                return next(error);
            }
        });
    });
};
