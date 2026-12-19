const config = require('../../config/environment');
const { isValidEmail } = require('../../utils/sanitize');
const { AppError } = require('../../utils/errors');

// قبل كدا كان بيستخدم generatePasswordResetLink ويرجّع الرابط نفسه في الرد.
// يعني أي حد يكتب إيميل أي طالب ياخد رابط يعمل بيه باسورد جديد ويدخل حسابه.
// دلوقتي Firebase هو اللي يبعت الإيميل، وإحنا مش بنشوف الرابط ولا بنرجّعه.
const sendResetEmail = async (email) => {
    const apiKey = config.firebase.apiKey;

    if (!apiKey) {
        throw new AppError('إعدادات الاستعادة غير مكتملة على الخادم (FIREBASE_API_KEY).', 503);
    }

    const response = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${apiKey}`,
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ requestType: 'PASSWORD_RESET', email })
        }
    );

    return response.ok;
};

module.exports = async (req, res, next) => {
    if (req.method !== 'POST') {
        return res.status(405).json({ message: 'Method Not Allowed' });
    }

    try {
        const { email } = req.body;

        if (!email || !isValidEmail(email)) {
            return res.status(200).json({
                status: 'success',
                message: 'إذا كان البريد مسجلاً، سيتم إرسال رابط الاستعادة.'
            });
        }

        try {
            await sendResetEmail(email);
        } catch (error) {
            // لو الإعدادات ناقصة لازم نعرف، لكن من غير ما نسرب أي حاجة عن الإيميل
            if (error.statusCode === 503) throw error;
        }

        // نفس الرد دايماً — عشان محدش يعرف إيميل مسجل ولا لأ
        return res.status(200).json({
            status: 'success',
            message: 'إذا كان البريد مسجلاً، سيتم إرسال رابط الاستعادة.'
        });

    } catch (error) {
        return next(error);
    }
};
