const express = require('express');
const path = require('path');
const cookieParser = require('cookie-parser');
const morgan = require('morgan');
const config = require('./config/environment');
const { applySecurity } = require('./middleware/security');
const { generalLimiter, apiLimiter } = require('./middleware/rate-limit');
const { csrfProtection } = require('./middleware/csrf');
const { requestSizeLimit } = require('./middleware/validation');
const { AppError } = require('./utils/errors');

const app = express();

app.set('trust proxy', 1);
applySecurity(app);
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(cookieParser());
app.use(requestSizeLimit);

if (config.env === 'development') {
    app.use(morgan('dev'));
}

app.use('/api', generalLimiter);
app.use('/api', apiLimiter);

app.use('/api', (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
        return next();
    }
    return csrfProtection(req, res, next);
});

// Auth — student
app.use('/api/auth/student-register', require('./routes/auth/student-register'));
app.use('/api/auth/student-login', require('./routes/auth/student-login'));
app.use('/api/auth/student-logout', require('./routes/auth/student-logout'));
app.use('/api/auth/forgot-password', require('./routes/auth/forgot-password'));

// Auth — admin (دول بيتأكدوا من req.path بنفسهم، فنسيب البادئة زي ما هي)
app.use('/api/admin/auth', require('./routes/auth/admin-login'));
app.use('/api/admin/auth', require('./routes/auth/admin-logout'));
app.use('/api/admin/auth', require('./routes/auth/admin-refresh'));
app.use('/api/admin/auth', require('./routes/auth/verify-session'));

// Students
app.use('/api/students/me', require('./routes/students/me'));
app.use('/api/students/list', require('./routes/students/list'));
app.use('/api/students', require('./routes/students/[id]'));

// Assignments — الفرونت بينادي /assignments/<id>-start و/<id>-questions،
// فالأخص لازم ييجي قبل العام، وكل واحد بيتأكد من req.path بنفسه
app.use('/api/assignments', require('./routes/assignments/[id]-start'));
app.use('/api/assignments', require('./routes/assignments/[id]-questions'));
app.use('/api/assignments', require('./routes/assignments/[id]'));
app.use('/api/assignments', require('./routes/assignments/index'));

// Submissions — نفس الترتيب
app.use('/api/submissions', require('./routes/submissions/[id]-answers'));
app.use('/api/submissions', require('./routes/submissions/[id]'));
app.use('/api/submissions', require('./routes/submissions/index'));

// Grading
app.use('/api/grading/pending-essays', require('./routes/grading/pending-essays'));
app.use('/api/grading/essay-submit', require('./routes/grading/essay-submit'));
app.use('/api/grading/essay-reset', require('./routes/grading/essay-reset'));
app.use('/api/grading/essay-publish', require('./routes/grading/essay-publish'));
app.use('/api/grading/auto-grade', require('./routes/grading/auto-grade'));

// Cheating
app.use('/api/cheating/log-incident', require('./routes/cheating/log-incident'));
app.use('/api/cheating/list', require('./routes/cheating/list'));
// دا لازم يفضل catch-all تحت /api/cheating لأن الفرونت بينادي /cheating/<id>?id=<id>
app.use('/api/cheating', require('./routes/cheating/[id]'));

// Uploads
app.use('/api/uploads/sign-question', require('./routes/uploads/sign-question'));
app.use('/api/uploads/question-image', require('./routes/uploads/question-image'));
app.use('/api/uploads/sign-cloudinary', require('./routes/uploads/sign-cloudinary'));
app.use('/api/uploads/confirm-upload', require('./routes/uploads/confirm-upload'));
app.use('/api/uploads/attachment', require('./routes/uploads/attachment-[id]'));

// Admin
app.use('/api/admin/stats', require('./routes/admin/stats'));
app.use('/api/admin/correct-answers', require('./routes/admin/correct-answers'));
app.use('/api/admin/student-answers', require('./routes/admin/student-answers'));
app.use('/api/admin/incorrect-answers', require('./routes/admin/incorrect-answers'));
// student-edit لازم ييجي قبل students: الأول بيتعامل مع PUT ?id= والتاني مع GET للقائمة
app.use('/api/admin/students/create', require('./routes/admin/create-student'));
app.use('/api/admin/students', require('./routes/admin/student-edit'));
app.use('/api/admin/students', require('./routes/admin/students'));
app.use('/api/admin/assignments', require('./routes/admin/assignments'));
app.use('/api/admin/settings', require('./routes/admin/settings'));
app.use('/api/admin/email-check', require('./routes/admin/email-check'));
app.use('/api/admin/audit-logs', require('./routes/admin/audit-logs'));

app.get('/api/health', (req, res) => {
    res.status(200).json({ status: 'success', message: 'Server is running' });
});

app.get('/login-student', (req, res) => res.sendFile(path.join(process.cwd(), 'public', 'login-student.html')));
app.get('/forgot-password', (req, res) => res.sendFile(path.join(process.cwd(), 'public', 'forgot-password.html')));
app.get('/login-admin', (req, res) => res.sendFile(path.join(process.cwd(), 'public', 'login-admin.html')));
app.get('/sign-student', (req, res) => res.sendFile(path.join(process.cwd(), 'public', 'sign-student.html')));
app.get('/dashboard-admin', (req, res) => res.sendFile(path.join(process.cwd(), 'public', 'dashboard-admin.html')));
app.get('/exam', (req, res) => res.sendFile(path.join(process.cwd(), 'public', 'exam.html')));
app.get('/homework', (req, res) => res.sendFile(path.join(process.cwd(), 'public', 'homework.html')));

app.get('/', (req, res) => {
    res.sendFile(path.join(process.cwd(), 'public', 'login-student.html'));
});

app.use(express.static(path.join(process.cwd(), 'public')));

app.use((req, res, next) => {
    if (req.originalUrl.startsWith('/api')) {
        return res.status(404).json({ status: 'fail', message: 'API route not found' });
    }
    next(new AppError('المسار المطلوب غير موجود.', 404));
});

app.use((err, req, res, next) => {
    err.statusCode = err.statusCode || 500;
    err.status = err.status || 'error';

    if (config.env === 'development') {
        return res.status(err.statusCode).json({
            status: err.status,
            message: err.message,
            stack: err.stack
        });
    }

    if (err.isOperational) {
        return res.status(err.statusCode).json({
            status: err.status,
            message: err.message
        });
    }

    console.error('ERROR', err);
    return res.status(500).json({
        status: 'error',
        message: 'حدث خطأ غير متوقع في الخادم.'
    });
});

module.exports = app;
