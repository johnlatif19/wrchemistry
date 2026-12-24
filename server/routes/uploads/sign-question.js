const { authenticateAdmin } = require('../../middleware/authentication');
const { isAdmin } = require('../../middleware/authorization');
const { generateUploadSignature } = require('../../services/cloudinary');
const { BadRequestError } = require('../../utils/errors');
const config = require('../../config/environment');

// صور أسئلة الكتاب بتترفع من صفحة الأدمن.
// الملف نفسه بيروح لـ Cloudinary من المتصفح مباشرة بالتصريح الموقّع ده،
// فمش بيتحمل على السيرفر ومفيش مشكلة مع حدود Vercel.
const MAX_QUESTION_IMAGE_SIZE = 10 * 1024 * 1024;

module.exports = async (req, res, next) => {
    if (req.method !== 'POST') {
        return res.status(405).json({ message: 'Method Not Allowed' });
    }

    authenticateAdmin(req, res, (err) => {
        if (err) return next(err);

        isAdmin(req, res, async (authErr) => {
            if (authErr) return next(authErr);

            try {
                const { fileType, fileSize } = req.body;

                if (!fileType || !fileSize) {
                    throw new BadRequestError('بيانات صورة السؤال غير مكتملة.');
                }

                if (!config.security.allowedImageTypes.includes(fileType)) {
                    throw new BadRequestError('صورة السؤال لازم تكون JPG أو PNG أو WEBP أو GIF.');
                }

                if (Number(fileSize) > MAX_QUESTION_IMAGE_SIZE) {
                    throw new BadRequestError('حجم صورة السؤال أكبر من 10 ميجابايت. صوّرها بجودة أقل.');
                }

                const signatureData = generateUploadSignature('wrchemistry/questions');

                return res.status(200).json({
                    status: 'success',
                    data: {
                        signature: signatureData.signature,
                        timestamp: signatureData.timestamp,
                        folder: signatureData.folder,
                        apiKey: signatureData.apiKey,
                        cloudName: signatureData.cloudName
                    }
                });

            } catch (error) {
                return next(error);
            }
        });
    });
};
