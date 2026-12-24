const { db } = require('./firebase');
const { BadRequestError } = require('../utils/errors');
const { normalizeLetter } = require('../utils/answers');

// تصحيح الاختياري: الطالب بيختار حرف (أ / ب / ج / د) والمستر معلّم الحرف الصح.
// الأسئلة القديمة اللي بالنص لسه بتتصحح بنفس الطريقة القديمة.
const gradeMcqAnswer = (question, selectedChoice) => {
    const correctLetter = normalizeLetter(question.correctLetter);

    if (correctLetter) {
        const picked = normalizeLetter(selectedChoice);
        return {
            isCorrect: picked !== null && picked === correctLetter,
            correctAnswer: correctLetter,
            mode: 'letter'
        };
    }

    const correct = question.correctAnswer === null || question.correctAnswer === undefined
        ? ''
        : String(question.correctAnswer).trim();
    const picked = selectedChoice === null || selectedChoice === undefined
        ? ''
        : String(selectedChoice).trim();

    return {
        isCorrect: correct !== '' && picked === correct,
        correctAnswer: correct || null,
        mode: 'text'
    };
};

const calculateMCQScore = (studentAnswer, correctAnswer, marks) => {
    const result = gradeMcqAnswer({ correctAnswer }, studentAnswer);
    return {
        score: result.isCorrect ? marks : 0,
        isCorrect: result.isCorrect
    };
};

const processAutoGrading = async (assignmentId, studentId, answers, timing = {}) => {
    const database = db();
    
    const questionsSnapshot = await database
        .collection('questions')
        .where('assignmentId', '==', assignmentId)
        .get();

    if (questionsSnapshot.empty) {
        throw new BadRequestError('لا توجد أسئلة لهذا الواجب.');
    }

    let totalScore = 0;
    let maxScore = 0;
    let autoMaxScore = 0;
    const gradedAnswers = [];
    let hasEssay = false;

    for (const doc of questionsSnapshot.docs) {
        const question = doc.data();
        const studentAnswer = answers.find(a => a.questionId === doc.id);
        
        maxScore += question.marks || 0;

        if (question.type === 'mcq') {
            autoMaxScore += question.marks || 0;
            const selectedChoice = studentAnswer && studentAnswer.selectedChoice !== undefined && studentAnswer.selectedChoice !== null
                ? studentAnswer.selectedChoice
                : null;
            const gradingResult = gradeMcqAnswer(question, selectedChoice);

            totalScore += gradingResult.isCorrect ? (question.marks || 0) : 0;
            gradedAnswers.push({
                questionId: doc.id,
                type: 'mcq',
                selectedChoice,
                correctAnswer: gradingResult.correctAnswer,
                answerMode: gradingResult.mode,
                isCorrect: gradingResult.isCorrect,
                score: gradingResult.isCorrect ? (question.marks || 0) : 0,
                maxMarks: question.marks,
                questionType: 'mcq',
                questionImageUrl: question.imageUrl || null,
                questionText: question.text || '',
                questionOrder: question.order ?? 0,
                gradedAt: new Date().toISOString()
            });
        } else if (question.type === 'essay') {
            hasEssay = true;
            gradedAnswers.push({
                questionId: doc.id,
                type: 'essay',
                textAnswer: studentAnswer && studentAnswer.textAnswer ? String(studentAnswer.textAnswer) : '',
                attachmentUrl: studentAnswer && studentAnswer.attachmentUrl ? studentAnswer.attachmentUrl : null,
                score: null,
                maxMarks: question.marks,
                questionType: 'essay',
                questionImageUrl: question.imageUrl || null,
                questionText: question.text || '',
                questionOrder: question.order ?? 0,
                status: 'pending',
                gradedAt: null
            });
        }
    }

    const submissionStatus = hasEssay ? 'partially_graded' : 'fully_graded';

    await database.collection('submissions').doc().set({
        assignmentId,
        studentId,
        totalScore: hasEssay ? null : totalScore,
        maxScore,
        status: submissionStatus,
        submittedAt: new Date().toISOString(),
        startedAt: timing.startedAt || null,
        durationSeconds: timing.durationSeconds || null
    });

    const batch = database.batch();
    gradedAnswers.forEach(answer => {
        const answerRef = database.collection('answers').doc();
        batch.set(answerRef, {
            ...answer,
            assignmentId,
            studentId,
            createdAt: new Date().toISOString()
        });
    });

    await batch.commit();

    return {
        totalScore: hasEssay ? null : totalScore,
        maxScore,
        autoScore: totalScore,
        autoMaxScore,
        status: submissionStatus,
        hasPendingEssays: hasEssay
    };
};

const gradeEssay = async (answerId, adminUsername, score, feedback) => {
    const database = db();
    const answerRef = database.collection('answers').doc(answerId);
    const answerDoc = await answerRef.get();

    if (!answerDoc.exists) {
        throw new BadRequestError('الإجابة غير موجودة.');
    }

    const answerData = answerDoc.data();
    if (answerData.type !== 'essay') {
        throw new BadRequestError('هذه الإجابة ليست مقالية.');
    }

    if (score > answerData.maxMarks) {
        throw new BadRequestError('الدرجة أكبر من الدرجة القصوى.');
    }

    await answerRef.update({
        score: score,
        feedback: feedback,
        status: 'graded',
        gradedBy: adminUsername,
        gradedAt: new Date().toISOString()
    });

    const submissionSnapshot = await database
        .collection('submissions')
        .where('assignmentId', '==', answerData.assignmentId)
        .where('studentId', '==', answerData.studentId)
        .limit(1)
        .get();

    if (!submissionSnapshot.empty) {
        const submissionDoc = submissionSnapshot.docs[0];
        const submissionRef = database.collection('submissions').doc(submissionDoc.id);
        
        const allAnswersSnapshot = await database
            .collection('answers')
            .where('assignmentId', '==', answerData.assignmentId)
            .where('studentId', '==', answerData.studentId)
            .get();

        let newTotalScore = 0;
        let allGraded = true;

        allAnswersSnapshot.forEach(doc => {
            const ans = doc.data();
            if (ans.score !== null && ans.score !== undefined) {
                newTotalScore += ans.score;
            } else {
                allGraded = false;
            }
        });

        await submissionRef.update({
            totalScore: allGraded ? newTotalScore : null,
            status: allGraded ? 'fully_graded' : 'partially_graded'
        });
    }

    return { success: true };
};

// مسح تصحيح مقالي: الدرجة بترجع فاضية والمقال يرجع لقائمة المعلق
const ungradeEssay = async (answerId) => {
    const database = db();
    const answerRef = database.collection('answers').doc(answerId);
    const answerDoc = await answerRef.get();

    if (!answerDoc.exists) {
        throw new BadRequestError('الإجابة غير موجودة.');
    }

    const answerData = answerDoc.data();
    if (answerData.type !== 'essay') {
        throw new BadRequestError('هذه الإجابة ليست مقالية.');
    }

    await answerRef.update({
        score: null,
        feedback: '',
        status: 'pending',
        gradedBy: null,
        gradedAt: null
    });

    const submissionSnapshot = await database
        .collection('submissions')
        .where('assignmentId', '==', answerData.assignmentId)
        .where('studentId', '==', answerData.studentId)
        .limit(1)
        .get();

    if (!submissionSnapshot.empty) {
        const submissionDoc = submissionSnapshot.docs[0];
        const allAnswersSnapshot = await database
            .collection('answers')
            .where('assignmentId', '==', answerData.assignmentId)
            .where('studentId', '==', answerData.studentId)
            .get();

        let newTotalScore = 0;
        let allGraded = true;

        allAnswersSnapshot.forEach(doc => {
            const ans = doc.data();
            if (ans.score !== null && ans.score !== undefined) {
                newTotalScore += ans.score;
            } else {
                allGraded = false;
            }
        });

        await database.collection('submissions').doc(submissionDoc.id).update({
            totalScore: allGraded ? newTotalScore : null,
            status: allGraded ? 'fully_graded' : 'partially_graded'
        });
    }

    return { success: true };
};

module.exports = {
    calculateMCQScore,
    gradeMcqAnswer,
    processAutoGrading,
    gradeEssay,
    ungradeEssay
};
