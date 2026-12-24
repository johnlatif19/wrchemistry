const multer = require('multer');
const { authenticateAdmin } = require('../../middleware/authentication');
const { isAdmin } = require('../../middleware/authorization');
const { cloudinary } = require('../../services/cloudinary');
const { validateFile } = require('../../utils/validate-file');
const { BadRequestError, InternalServerError } = require('../../utils/errors');

// صور الأسئلة بترفع من هنا بدل ما المتصفح يكلم Cloudinary مباشرة.
// Vercel بيحدد حجم الطلب بـ 4.5 ميجابايت، فالسقف هنا 3.5 ميجابايت
// والمتصفح بيصغّر الصورة قبل الرفع عشان تفضل تحتها بمسافة.
const MAX_QUESTION_IMAGE_BYTES = Math.floor(3.5 * 1024 * 1024);
const QUESTION_IMAGE_FOLDER = 'wrchemistry/questions';

const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: MAX_QUESTION_IMAGE_BYTES,
        files: 1,
        fields: 5
    }
}).single('file');

const readMultipart = (req, res) => new Promise((resolve, reject) => {
    upload(req, res, (err) => {
        if (!err) return resolve();

        if (err instanceof multer.MulterError) {
            if (err.code === 'LIMIT_FILE_SIZE') {
                return reject(new BadRequestError('حجم صورة السؤال أكبر من 3.5 ميجابايت. صوّرها بجودة أقل أو قصّها وجرب تاني.'));
            }
            if (err.code === 'LIMIT_UNEXPECTED_FILE' || err.code === 'LIMIT_FILE_COUNT') {
                return reject(new BadRequestError('ارفع صورة واحدة بس في الحقل file.'));
            }
            return reject(new BadRequestError('تعذر قراءة الصورة المرفوعة. جرب ترفعها تاني.'));
        }

        return reject(err);
    });
});

const uploadToCloudinary = (buffer) => new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
        {
            folder: QUESTION_IMAGE_FOLDER,
            resource_type: 'image'
        },
        (error, result) => {
            if (error) return reject(error);
            if (!result || !result.secure_url) {
                return reject(new InternalServerError('فشل رفع صورة السؤال. جرب تاني.'));
            }
            return resolve(result);
        }
    );

    stream.end(buffer);
});

module.exports = async (req, res, next) => {
    if (req.method !== 'POST') {
        return res.status(405).json({ message: 'Method Not Allowed' });
    }

    authenticateAdmin(req, res, (err) => {
        if (err) return next(err);

        isAdmin(req, res, async (authErr) => {
            if (authErr) return next(authErr);

            try {
                await readMultipart(req, res);

                if (!req.file || !req.file.buffer || req.file.buffer.length === 0) {
                    throw new BadRequestError('مفيش صورة مرفقة. اختار صورة السؤال الأول.');
                }

                const validation = validateFile({
                    mimetype: req.file.mimetype,
                    size: req.file.size,
                    buffer: req.file.buffer
                });

                if (!validation.isValid) {
                    throw new BadRequestError(validation.message);
                }

                const result = await uploadToCloudinary(req.file.buffer);

                return res.status(200).json({
                    status: 'success',
                    data: {
                        url: result.secure_url,
                        publicId: result.public_id || null
                    }
                });

            } catch (error) {
                return next(error);
            }
        });
    });
};
