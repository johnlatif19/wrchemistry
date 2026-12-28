const { authenticateAdmin } = require('../../middleware/authentication');
const { isAdmin } = require('../../middleware/authorization');
const { sendEmail, buildOtpEmail, emailDiagnostics, verifySmtp, problemsText } = require('../../services/email');

module.exports = async (req, res, next) => {
    authenticateAdmin(req, res, (err) => {
        if (err) return next(err);

        isAdmin(req, res, async (authErr) => {
            if (authErr) return next(authErr);

            if (req.method !== 'GET') {
                return res.status(405).json({ status: 'fail', message: 'Method Not Allowed' });
            }

            const report = emailDiagnostics();
            const wantsVerify = req.query.verify === '1';
            const wantsSend = req.query.send === '1';

            if (!wantsVerify && !wantsSend) {
                return res.status(report.configured ? 200 : 503).json({
                    status: report.configured ? 'success' : 'fail',
                    message: report.configured
                        ? 'إعدادات الإرسال مكتملة.'
                        : `إعدادات الإرسال فيها مشكلة: ${problemsText(report.problems) || 'مفيش بريد مرسل صالح'}`,
                    data: report
                });
            }

            if (wantsVerify) {
                const verification = await verifySmtp();
                report.verification = verification;

                if (!verification.ok) {
                    return res.status(502).json({
                        status: 'fail',
                        message: `اختبار الاتصال بالسيرفر فشل: ${verification.error.code} — ${verification.error.hint}`,
                        data: report
                    });
                }
            }

            if (!wantsSend) {
                return res.status(200).json({
                    status: 'success',
                    message: 'الاتصال بالسيرفر وتسجيل الدخول شغالين.',
                    data: report
                });
            }

            const to = String(req.query.to || report.fromAddress || '').trim();

            if (!to) {
                return res.status(503).json({
                    status: 'fail',
                    message: `مفيش عنوان إرسال. ${problemsText(report.problems)}`,
                    data: report
                });
            }

            try {
                const message = buildOtpEmail({ code: '000000', minutes: 10 });
                const info = await sendEmail({
                    to,
                    subject: `[تجربة] ${message.subject}`,
                    html: message.html,
                    text: message.text
                });

                report.send = { ok: true, to, ...info };

                return res.status(200).json({
                    status: 'success',
                    message: `السيرفر قبل الرسالة وبعتها لـ ${to}. لو مش وصلت، المشكلة في الفلترة أو الـ SPF/DKIM مش في الكود.`,
                    data: report
                });
            } catch (error) {
                report.send = {
                    ok: false,
                    to,
                    error: error.smtp || {
                        code: error.code || 'SEND_FAILED',
                        stage: 'unknown',
                        hint: error.message
                    },
                    message: error.message
                };

                return res.status(error.statusCode === 503 ? 503 : 502).json({
                    status: 'fail',
                    message: `الإرسال فشل: ${report.send.error.code} — ${report.send.error.hint || error.message}`,
                    data: report
                });
            }
        });
    });
};
