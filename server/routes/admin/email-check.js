const { authenticateAdmin } = require('../../middleware/authentication');
const { isAdmin } = require('../../middleware/authorization');
const config = require('../../config/environment');
const { sendEmail, buildOtpEmail, isEmailConfigured, activeTransport } = require('../../services/email');

module.exports = async (req, res, next) => {
    authenticateAdmin(req, res, (err) => {
        if (err) return next(err);

        isAdmin(req, res, async (authErr) => {
            if (authErr) return next(authErr);

            if (req.method !== 'GET') {
                return res.status(405).json({ status: 'fail', message: 'Method Not Allowed' });
            }

            const report = {
                configured: isEmailConfigured(),
                transport: activeTransport(),
                fromAddress: config.email.from,
                fromName: config.email.fromName,
                smtpHost: config.email.smtp.host,
                smtpPort: config.email.smtp.port,
                smtpSecure: config.email.smtp.secure,
                smtpUser: config.email.smtp.user,
                hasSmtpPassword: Boolean(config.email.smtp.pass)
            };

            if (req.query.send !== '1') {
                return res.status(200).json({ status: 'success', data: report });
            }

            if (!report.configured || !report.fromAddress) {
                return res.status(503).json({
                    status: 'fail',
                    message: 'إعدادات الإرسال ناقصة، مفيش إيميل هيتبعت.',
                    data: report
                });
            }

            try {
                const message = buildOtpEmail({ code: '000000', minutes: 10 });
                await sendEmail({
                    to: report.fromAddress,
                    subject: `[تجربة] ${message.subject}`,
                    html: message.html,
                    text: message.text
                });
            } catch (error) {
                return res.status(502).json({
                    status: 'fail',
                    message: 'الإرسال فشل.',
                    data: report
                });
            }

            return res.status(200).json({
                status: 'success',
                data: { ...report, sent: true, sentTo: report.fromAddress }
            });
        });
    });
};
