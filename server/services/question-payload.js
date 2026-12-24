const { BadRequestError } = require('../utils/errors');
const { normalizeLetter } = require('../utils/answers');

// الصور لازم تيجي من استضافة معروفة (Cloudinary بتاعتنا أو Firebase Storage)،
// عشان محدش يحط رابط صورة من أي موقع تاني.
const ALLOWED_IMAGE_HOSTS = [
    'https://res.cloudinary.com/',
    'https://firebasestorage.googleapis.com/'
];

const cleanImageUrl = (url) => {
    if (!url) return null;
    const value = String(url).trim();
    if (!value) return null;
    if (!ALLOWED_IMAGE_HOSTS.some((host) => value.startsWith(host))) {
        throw new BadRequestError('رابط صورة السؤال غير صالح. ارفع الصورة من صفحة الواجب.');
    }
    return value;
};

const cleanPublicId = (publicId) => {
    if (!publicId) return null;
    const value = String(publicId).trim();
    return value || null;
};

/**
 * بتحوّل السؤال اللي جاي من الداشبورد لوثيقة questions في Firestore.
 * - سؤال جديد: صورة + حرف الإجابة الصحيحة (اختياري) أو مقالي.
 * - سؤال قديم بالنص: بنسيبه زي ما هو عشان مايتكسرش تصحيحه للطلاب اللي لسه ما سلّموش.
 */
const buildQuestionDoc = (raw, assignmentId, index) => {
    const q = raw || {};
    const label = `السؤال رقم ${index + 1}`;

    if (q.type !== 'mcq' && q.type !== 'essay') {
        throw new BadRequestError(`نوع ${label} غير صحيح.`);
    }
    const type = q.type;

    const marks = Number(q.marks);
    if (!Number.isFinite(marks) || marks < 1) {
        throw new BadRequestError(`درجة ${label} غير صحيحة.`);
    }

    const imageUrl = cleanImageUrl(q.imageUrl);
    const legacyText = typeof q.text === 'string' ? q.text.trim() : '';
    const legacyChoices = Array.isArray(q.choices)
        ? q.choices.map((choice) => String(choice).trim()).filter(Boolean)
        : [];

    if (!imageUrl && !legacyText) {
        throw new BadRequestError(`${label} من غير صورة. ارفع صورة السؤال من الكتاب.`);
    }

    const doc = {
        assignmentId,
        type,
        source: imageUrl ? 'image' : 'manual',
        imageUrl,
        imagePublicId: imageUrl ? cleanPublicId(q.imagePublicId) : null,
        // النص والاختيارات بقوا للأسئلة القديمة بس
        text: imageUrl ? '' : legacyText,
        choices: imageUrl ? [] : legacyChoices,
        correctAnswer: null,
        correctLetter: null,
        marks,
        explanation: typeof q.explanation === 'string' ? q.explanation : '',
        order: index
    };

    if (type === 'mcq') {
        if (imageUrl) {
            const letter = normalizeLetter(q.correctLetter);
            if (!letter) {
                throw new BadRequestError(`حدد الإجابة الصحيحة (أ / ب / ج / د) في ${label}.`);
            }
            doc.correctLetter = letter;
        } else {
            const legacyAnswer = q.correctAnswer === null || q.correctAnswer === undefined
                ? ''
                : String(q.correctAnswer).trim();
            if (!legacyAnswer) {
                throw new BadRequestError(`حدد الإجابة الصحيحة في ${label}.`);
            }
            if (legacyChoices.length > 0 && !legacyChoices.includes(legacyAnswer)) {
                throw new BadRequestError(`الإجابة الصحيحة في ${label} لازم تكون واحدة من الاختيارات.`);
            }
            doc.correctAnswer = legacyAnswer;
        }
    }

    return doc;
};

const buildQuestionDocs = (questions, assignmentId) => {
    if (!Array.isArray(questions) || questions.length === 0) {
        throw new BadRequestError('لازم سؤال واحد على الأقل.');
    }
    return questions.map((question, index) => buildQuestionDoc(question, assignmentId, index));
};

module.exports = {
    buildQuestionDoc,
    buildQuestionDocs
};
