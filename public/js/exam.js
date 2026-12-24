document.addEventListener('DOMContentLoaded', () => {
    const urlParams = new URLSearchParams(window.location.search);
    const assignmentId = urlParams.get('id');

    if (!assignmentId) {
        window.location.href = '/homework';
        return;
    }

    const examTitle = document.getElementById('examTitle');
    const studentName = document.getElementById('studentName');
    const startExamBtn = document.getElementById('startExamBtn');
    const examInstruction = document.getElementById('examInstruction');
    const examContent = document.getElementById('examContent');
    const questionsContainer = document.getElementById('questionsContainer');
    const submitExamBtn = document.getElementById('submitExamBtn');
    const loadingState = document.getElementById('loadingState');
    const resultState = document.getElementById('resultState');

    let questionsData = [];
    let answers = {};
    let attemptId = null;

    const isMonitoring = true;
    let warningCount = 0;
    const maxWarnings = 3;

    const fetchExamData = async () => {
        try {
            const me = await ApiClient.get('/students/me');
            studentName.textContent = me.data.fullName;

            const questionsRes = await ApiClient.get(`/assignments/${assignmentId}-questions?id=${assignmentId}`);
            questionsData = questionsRes.data;

            examTitle.textContent = 'الامتحان جاهز';
        } catch (error) {
            examTitle.textContent = 'تعذر تحميل الامتحان';
            examInstruction.classList.add('hidden');
            UI.showToast(error.message, 'error');
            setTimeout(() => window.location.href = '/homework', 3000);
        }
    };

    const LETTERS = ['أ', 'ب', 'ج', 'د'];

    const renderQuestions = () => {
        questionsContainer.innerHTML = '';
        questionsData.forEach((q, index) => {
            const qCard = document.createElement('div');
            qCard.className = 'question-card';
            
            let contentHtml = `
                <div class="question-header">
                    <span>السؤال ${index + 1}</span>
                    <span>${q.marks} درجات</span>
                </div>
            `;

            if (q.imageUrl) {
                contentHtml += `<img src="${q.imageUrl}" alt="السؤال ${index + 1}" class="question-image" loading="lazy">`;
            } else {
                contentHtml += `<div class="question-text">${q.text || ''}</div>`;
            }

            if (q.type === 'mcq') {
                if (q.options === 'letters') {
                    // الاختيارات جوّا صورة السؤال، فالطالب بيختار حرف بس
                    contentHtml += `<div class="letter-options">`;
                    LETTERS.forEach((letter) => {
                        contentHtml += `
                            <label class="option-label letter-option">
                                <input type="radio" name="q_${q.id}" value="${letter}" data-qid="${q.id}">
                                <span>${letter}</span>
                            </label>
                        `;
                    });
                    contentHtml += `</div>`;
                } else {
                    // أسئلة قديمة بنص الاختيارات
                    contentHtml += `<div class="choices-container">`;
                    (q.choices || []).forEach((choice) => {
                        contentHtml += `
                            <label class="option-label choice-label">
                                <input type="radio" name="q_${q.id}" value="${choice}" data-qid="${q.id}">
                                <span>${choice}</span>
                            </label>
                        `;
                    });
                    contentHtml += `</div>`;
                }
            } else {
                contentHtml += `
                    <textarea class="essay-input" data-qid="${q.id}" placeholder="اكتب إجابتك هنا..."></textarea>
                `;
            }

            qCard.innerHTML = contentHtml;
            questionsContainer.appendChild(qCard);
        });

        questionsContainer.addEventListener('change', (e) => {
            if (e.target.type === 'radio') {
                const qid = e.target.dataset.qid;
                answers[qid] = e.target.value;
                
                document.querySelectorAll(`input[name="q_${qid}"]`).forEach(input => {
                    const label = input.closest('.option-label');
                    if (label) label.classList.remove('selected');
                });
                const chosen = e.target.closest('.option-label');
                if (chosen) chosen.classList.add('selected');
            }
        });

        questionsContainer.addEventListener('input', (e) => {
            if (e.target.tagName === 'TEXTAREA') {
                answers[e.target.dataset.qid] = e.target.value;
            }
        });
    };

    const logCheating = async (type) => {
        if (!isMonitoring || !attemptId) return;
        try {
            await ApiClient.post('/cheating/log-incident', {
                assignmentId,
                attemptId,
                incidentType: type
            });
        } catch (error) {
            console.error('Failed to log incident', error);
        }
    };

    const handleVisibilityChange = () => {
        if (document.hidden) {
            warningCount++;
            logCheating('TAB_SWITCH');
            
            if (warningCount <= maxWarnings) {
                UI.showToast(`تحذير ${warningCount}: لا تغادر صفحة الامتحان!`, 'error');
            } else {
                UI.showToast('تم قفل الامتحان بسبب كثرة الخروج من الصفحة.', 'error');
                submitExam(true);
            }
        }
    };

    const preventCopyPaste = (e) => {
        e.preventDefault();
        if (e.type === 'paste') logCheating('PASTE_ATTEMPT');
        else if (e.type === 'copy') logCheating('COPY_ATTEMPT');
        else if (e.type === 'contextmenu') logCheating('CONTEXT_MENU');
        UI.showToast('هذا الإجراء غير مسموح به أثناء الامتحان.', 'error');
    };

    const enableMonitoring = () => {
        document.addEventListener('visibilitychange', handleVisibilityChange);
        document.addEventListener('copy', preventCopyPaste);
        document.addEventListener('paste', preventCopyPaste);
        document.addEventListener('contextmenu', preventCopyPaste);
        document.addEventListener('cut', preventCopyPaste);
    };

    const disableMonitoring = () => {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
        document.removeEventListener('copy', preventCopyPaste);
        document.removeEventListener('paste', preventCopyPaste);
        document.removeEventListener('contextmenu', preventCopyPaste);
        document.removeEventListener('cut', preventCopyPaste);
    };

    const showResult = (result) => {
        examContent.classList.add('hidden');
        examInstruction.classList.add('hidden');
        disableMonitoring();

        const title = document.getElementById('resultTitle');
        const scoreEl = document.getElementById('resultScore');
        const noteEl = document.getElementById('resultNote');

        title.textContent = 'تم تسليم الامتحان';

        if (result.hasPendingEssays) {
            scoreEl.textContent = (result.autoScore !== undefined && result.autoScore !== null)
                ? `درجة الاختياري: ${result.autoScore} من ${result.autoMaxScore}`
                : '';
            noteEl.textContent = 'فيه سؤال مقالي، هيتصحح وهنبلغك بالدرجة النهائية.';
        } else {
            scoreEl.textContent = `${result.totalScore} من ${result.maxScore}`;
            noteEl.textContent = Number(result.totalScore) === Number(result.maxScore)
                ? 'كل الإجابات صح. تمام!'
                : 'تقدر تراجع إجاباتك مع الأستاذ لو حابب.';
        }

        resultState.classList.remove('hidden');
    };

    const submitExam = async (skipConfirm = false) => {
        if (!skipConfirm) {
            const confirmSubmit = confirm('هل أنت متأكد من تسليم الامتحان؟ لن تتمكن من التعديل بعد ذلك.');
            if (!confirmSubmit) return;
        }

        submitExamBtn.disabled = true;
        submitExamBtn.textContent = 'جاري التسليم...';
        disableMonitoring();

        const formattedAnswers = questionsData.map(q => ({
            questionId: q.id,
            selectedChoice: q.type === 'mcq' ? answers[q.id] : null,
            textAnswer: q.type === 'essay' ? answers[q.id] : null
        }));

        try {
            const res = await ApiClient.post('/submissions', {
                assignmentId,
                attemptId,
                answers: formattedAnswers
            });
            
            showResult(res.data || {});
        } catch (error) {
            UI.showToast(error.message, 'error');
            submitExamBtn.disabled = false;
            submitExamBtn.textContent = 'تسليم الامتحان';
        }
    };

    startExamBtn.addEventListener('click', async () => {
        // المحاولة بتتفتح هنا بالظبط، عشان وقت البداية المسجل يبقى وقت الضغط مش وقت فتح الصفحة
        startExamBtn.disabled = true;
        try {
            const startRes = await ApiClient.post(`/assignments/${assignmentId}-start?id=${assignmentId}`);
            attemptId = startRes.data.attemptId;
        } catch (error) {
            UI.showToast(error.message, 'error');
            setTimeout(() => window.location.href = '/homework', 2500);
            return;
        }

        examInstruction.classList.add('hidden');
        loadingState.classList.remove('hidden');

        setTimeout(() => {
            loadingState.classList.add('hidden');
            examContent.classList.remove('hidden');
            renderQuestions();
            enableMonitoring();
        }, 700);
    });

    submitExamBtn.addEventListener('click', () => submitExam());

    fetchExamData();
});
