// إغلاق المودالات من غير onclick داخل الـ HTML
// (عشان نقدر نشيل 'unsafe-inline' من الـ CSP)
document.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-close]');
    if (!btn) return;
    const target = document.getElementById(btn.getAttribute('data-close'));
    if (target) target.classList.remove('active');
});

document.addEventListener('DOMContentLoaded', () => {
    const logoutBtn = document.getElementById('adminLogoutBtn');
    const navItems = document.querySelectorAll('.nav-item');
    const sectionTitle = document.getElementById('sectionTitle');
    const sectionContent = document.getElementById('sectionContent');

    const sectionTitles = {
        'dashboard': 'لوحة القيادة',
        'all-assignments': 'جميع الواجبات',
        'students': 'الطلاب',
        'correct-answers': 'الإجابات الصحيحة',
        'incorrect-answers': 'الإجابات الخاطئة',
        'essay-grading': 'تصحيح المقالات',
        'cheating': 'الغش'
    };

    let currentStudents = [];
    let currentAssignments = [];
    let questionCount = 0;
    let editingAssignmentId = null;
    let currentEssays = [];
    let currentIncidents = [];

    const toLocalInput = (value) => {
        if (!value) return '';
        const d = new Date(value);
        if (isNaN(d)) return '';
        const pad = (n) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    };

    const formatDateTime = (value) => {
        if (!value) return '-';
        const d = new Date(value);
        if (isNaN(d)) return '-';
        return d.toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' });
    };

    const checkAuth = async () => {
        try {
            await ApiClient.get('/admin/auth/verify-session');
            loadSection('dashboard');
        } catch (error) {
            console.error('[AUTH FAILED]', error.message);
            UI.showToast('انتهت الجلسة، يرجى تسجيل الدخول مرة أخرى', 'error');
            setTimeout(() => window.location.href = '/login-admin', 1500);
        }
    };

    const loadSection = async (section) => {
        sectionContent.innerHTML = `
            <div class="loading-state">
                <span class="spinner"></span>
                <p>جاري التحميل...</p>
            </div>
        `;

        try {
            if (section === 'dashboard') {
                const data = await ApiClient.get('/admin/stats');
                sectionContent.innerHTML = `
                    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 20px;">
                        <div style="background: var(--bg-color); padding: 20px; border-radius: 8px; border: 1px solid var(--border);">
                            <h3 style="color: var(--text-muted); margin-bottom: 10px;">إجمالي الطلاب</h3>
                            <p style="font-size: 24px; font-weight: bold; color: var(--primary);">${data.data.totalStudents || 0}</p>
                        </div>
                        <div style="background: var(--bg-color); padding: 20px; border-radius: 8px; border: 1px solid var(--border);">
                            <h3 style="color: var(--text-muted); margin-bottom: 10px;">إجمالي الواجبات</h3>
                            <p style="font-size: 24px; font-weight: bold; color: var(--primary);">${data.data.totalAssignments || 0}</p>
                        </div>
                        <div style="background: var(--bg-color); padding: 20px; border-radius: 8px; border: 1px solid var(--border);">
                            <h3 style="color: var(--text-muted); margin-bottom: 10px;">التسليمات</h3>
                            <p style="font-size: 24px; font-weight: bold; color: var(--primary);">${data.data.totalSubmissions || 0}</p>
                        </div>
                        <div style="background: var(--bg-color); padding: 20px; border-radius: 8px; border: 1px solid var(--border);">
                            <h3 style="color: var(--text-muted); margin-bottom: 10px;">المقالات المعلقة</h3>
                            <p style="font-size: 24px; font-weight: bold; color: var(--warning);">${data.data.pendingEssays || 0}</p>
                        </div>
                    </div>
                `;
            } 
            
            else if (section === 'students') {
                const data = await ApiClient.get('/admin/students');
                currentStudents = data.data || [];

                let html = `
                    <div class="section-toolbar">
                        <button class="btn-primary btn-toolbar" data-action="add-student">+ إضافة طالب</button>
                        <span class="toolbar-count">${currentStudents.length} طالب</span>
                    </div>
                `;

                if (currentStudents.length === 0) {
                    html += `<div class="empty-state"><p>لا يوجد طلاب بعد.</p></div>`;
                } else {
                    html += `
                        <div class="table-container">
                            <table>
                                <thead>
                                    <tr>
                                        <th>الاسم</th>
                                        <th>الإيميل</th>
                                        <th>الهاتف</th>
                                        <th>تاريخ التسجيل</th>
                                        <th>إجراءات</th>
                                    </tr>
                                </thead>
                                <tbody>
                    `;
                    currentStudents.forEach(student => {
                        html += `
                            <tr>
                                <td>${student.fullName}</td>
                                <td>${student.email}</td>
                                <td>${student.phone || '-'}</td>
                                <td>${new Date(student.createdAt).toLocaleDateString('ar-EG')}</td>
                                <td>
                                    <button class="btn-sm btn-edit" data-action="edit-student" data-id="${student.uid}">تعديل</button>
                                    <button class="btn-sm btn-delete" data-action="delete-student" data-id="${student.uid}">حذف</button>
                                </td>
                            </tr>
                        `;
                    });
                    html += `</tbody></table></div>`;
                }

                sectionContent.innerHTML = html;
            }

            else if (section === 'correct-answers' || section === 'incorrect-answers') {
                const isCorrect = section === 'correct-answers';
                const url = isCorrect ? '/admin/correct-answers' : '/admin/incorrect-answers';
                const data = await ApiClient.get(url);
                
                let html = `
                    <div class="table-container">
                        <table>
                            <thead>
                                <tr>
                                    <th>الطالب</th>
                                    <th>الواجب</th>
                                    <th>السؤال</th>
                                    <th>إجابته</th>
                                    <th>الإجابة الصحيحة</th>
                                    ${isCorrect ? '' : '<th>الدرجة المفقودة</th>'}
                                </tr>
                            </thead>
                            <tbody>
                `;
                if (data.data.length === 0) {
                    html += `<tr><td colspan="6" style="text-align: center;">لا توجد إجابات.</td></tr>`;
                } else {
                    data.data.forEach(item => {
                        html += `
                            <tr>
                                <td>${item.studentName}${item.studentCode ? ` (${item.studentCode})` : ''}</td>
                                <td>${item.assignmentTitle}</td>
                                <td>${item.questionText}</td>
                                <td>${item.selectedAnswer}</td>
                                <td>${item.correctAnswer}</td>
                                ${isCorrect ? '' : `<td>${item.marksLost}</td>`}
                            </tr>
                        `;
                    });
                }
                html += `</tbody></table></div>`;
                sectionContent.innerHTML = html;
            }

            else if (section === 'essay-grading') {
                const data = await ApiClient.get('/grading/pending-essays');
                currentEssays = data.data || [];
                let html = `
                    <div class="table-container">
                        <table>
                            <thead>
                                <tr>
                                    <th>الطالب</th>
                                    <th>الواجب</th>
                                    <th>السؤال</th>
                                    <th>الدرجة القصوى</th>
                                    <th>إجراء</th>
                                </tr>
                            </thead>
                            <tbody>
                `;
                if (data.data.length === 0) {
                    html += `<tr><td colspan="5" style="text-align: center;">لا توجد مقالات معلقة.</td></tr>`;
                } else {
                    data.data.forEach(essay => {
                        html += `
                            <tr>
                                <td>${essay.studentName}${essay.studentCode ? ` (${essay.studentCode})` : ''}</td>
                                <td>${essay.assignmentName}</td>
                                <td>${essay.questionText.substring(0, 30)}...</td>
                                <td>${essay.maxMarks}</td>
                                <td>
                                    <button class="btn-sm btn-grade" data-action="grade-essay" data-id="${essay.answerId}">تصحيح</button>
                                </td>
                            </tr>
                        `;
                    });
                }
                html += `</tbody></table></div>`;
                sectionContent.innerHTML = html;
            }

            else if (section === 'cheating') {
                const data = await ApiClient.get('/cheating/list');
                currentIncidents = data.data || [];
                let html = `
                    <div class="table-container">
                        <table>
                            <thead>
                                <tr>
                                    <th>الطالب</th>
                                    <th>الواجب</th>
                                    <th>نوع الحادثة</th>
                                    <th>الوقت</th>
                                    <th>الحالة</th>
                                    <th>إجراء</th>
                                </tr>
                            </thead>
                            <tbody>
                `;
                if (data.data.length === 0) {
                    html += `<tr><td colspan="6" style="text-align: center;">لا توجد حوادث غش.</td></tr>`;
                } else {
                    data.data.forEach(incident => {
                        const statusText = incident.status === 'resolved' ? 'محلولة' : 'غير محلولة';
                        html += `
                            <tr>
                                <td>${incident.studentName}</td>
                                <td>${incident.assignmentId}</td>
                                <td>${incident.incidentType}</td>
                                <td>${new Date(incident.timestamp).toLocaleString('ar-EG')}</td>
                                <td>${statusText}</td>
                                <td>
                                    ${incident.status === 'unresolved' ? `<button class="btn-sm btn-edit" data-action="resolve-incident" data-id="${incident.id}">حل</button>` : ''}
                                </td>
                            </tr>
                        `;
                    });
                }
                html += `</tbody></table></div>`;
                sectionContent.innerHTML = html;
            }

            else if (section === 'all-assignments') {
                const data = await ApiClient.get('/admin/assignments');
                currentAssignments = data.data || [];

                let html = `
                    <div class="section-toolbar">
                        <button class="btn-primary btn-toolbar" data-action="add-assignment">+ إضافة واجب</button>
                        <span class="toolbar-count">${currentAssignments.length} واجب</span>
                    </div>
                `;

                if (currentAssignments.length === 0) {
                    html += `<div class="empty-state"><p>لا توجد واجبات بعد. اضغط "إضافة واجب" عشان تبدأ.</p></div>`;
                } else {
                    html += `
                        <div class="table-container">
                            <table>
                                <thead>
                                    <tr>
                                        <th>العنوان</th>
                                        <th>يبدأ</th>
                                        <th>ينتهي</th>
                                        <th>المدة</th>
                                        <th>الأسئلة</th>
                                        <th>المحاولات</th>
                                        <th>إجراءات</th>
                                    </tr>
                                </thead>
                                <tbody>
                    `;
                    currentAssignments.forEach(a => {
                        html += `
                            <tr>
                                <td>${a.title}</td>
                                <td>${formatDateTime(a.startDate)}</td>
                                <td>${formatDateTime(a.endDate)}</td>
                                <td>${a.duration} د</td>
                                <td>${a.questionsCount === null || a.questionsCount === undefined ? '-' : a.questionsCount}</td>
                                <td>${a.maxAttempts}</td>
                                <td>
                                    <button class="btn-sm btn-edit" data-action="edit-assignment" data-id="${a.id}">تعديل</button>
                                    <button class="btn-sm btn-delete" data-action="delete-assignment" data-id="${a.id}">حذف</button>
                                </td>
                            </tr>
                        `;
                    });
                    html += `</tbody></table></div>`;
                }

                sectionContent.innerHTML = html;
            }

        } catch (error) {
            sectionContent.innerHTML = `
                <div class="empty-state" style="border-color: var(--error);">
                    <p style="color: var(--error);">${error.message}</p>
                </div>
            `;
        }
    };

    // كل أزرار اللوحة بقت data-action بدل onclick —
    // الـ CSP فيها scriptSrcAttr: 'none' فالـ inline handlers مش بتشتغل أصلاً.
    // المستمع على document عشان يغطي أزرار المودالات كمان مش الجدول بس.
    document.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-action]');
        if (!btn) return;

        const action = btn.dataset.action;
        const id = btn.dataset.id;

        if (action === 'add-assignment') {
            openAddAssignment();
        } else if (action === 'edit-assignment') {
            openEditAssignment(id);
        } else if (action === 'delete-assignment') {
            deleteAssignment(id);
        } else if (action === 'add-question') {
            addQuestionBlock();
        } else if (action === 'remove-question') {
            const block = btn.closest('.question-block');
            if (block) block.remove();
        } else if (action === 'add-student') {
            openAddStudent();
        } else if (action === 'edit-student') {
            const student = currentStudents.find(s => s.uid === id);
            if (student) window.openEditStudent(student);
        } else if (action === 'delete-student') {
            window.deleteStudent(id);
        } else if (action === 'grade-essay') {
            const essay = currentEssays.find(x => x.answerId === id);
            if (essay) window.openGradeEssay(essay);
        } else if (action === 'resolve-incident') {
            window.resolveIncident(id);
        }
    });

    const questionsContainer = () => document.getElementById('questionsContainer');

    const addQuestionBlock = (prefill = null) => {
        questionCount += 1;
        const n = questionCount;

        const block = document.createElement('div');
        block.className = 'question-block';
        block.innerHTML = `
            <div class="q-head">
                <span class="q-num">سؤال ${n}</span>
                <button type="button" class="btn-sm btn-delete" data-action="remove-question">حذف</button>
            </div>

            <div class="form-row">
                <div class="form-group">
                    <label>نوع السؤال</label>
                    <select class="q-type">
                        <option value="mcq">اختيار من متعدد</option>
                        <option value="essay">مقالي</option>
                    </select>
                </div>
                <div class="form-group">
                    <label>الدرجة</label>
                    <input type="number" class="q-marks" value="1" min="1">
                </div>
            </div>

            <div class="form-group">
                <label>نص السؤال</label>
                <textarea class="q-text" rows="2" placeholder="اكتب السؤال هنا..."></textarea>
            </div>

            <div class="q-mcq">
                <label class="q-choices-label">الاختيارات — علّم على الصح</label>
                ${[0, 1, 2, 3].map(i => `
                    <div class="q-choice-row">
                        <input type="radio" name="correct_${n}" value="${i}" class="q-correct">
                        <input type="text" class="q-choice" placeholder="الاختيار ${i + 1}">
                    </div>
                `).join('')}
            </div>
        `;

        questionsContainer().appendChild(block);

        if (prefill) {
            const typeSel = block.querySelector('.q-type');
            typeSel.value = prefill.type === 'essay' ? 'essay' : 'mcq';
            if (typeSel.value === 'essay') block.querySelector('.q-mcq').style.display = 'none';

            block.querySelector('.q-text').value = prefill.text || '';
            block.querySelector('.q-marks').value = prefill.marks || 1;

            const choiceInputs = [...block.querySelectorAll('.q-choice')];
            const correctIndex = (prefill.choices || []).indexOf(prefill.correctAnswer);

            (prefill.choices || []).slice(0, 4).forEach((choice, i) => {
                choiceInputs[i].value = choice;
            });

            if (correctIndex >= 0 && correctIndex < 4) {
                block.querySelectorAll('.q-correct')[correctIndex].checked = true;
            }
        }

        return block;
    };

    window.openAddAssignment = () => {
        editingAssignmentId = null;
        document.getElementById('addAssignmentForm').reset();
        questionsContainer().innerHTML = '';
        questionCount = 0;
        document.querySelector('#addAssignmentModal h2').textContent = 'إضافة واجب جديد';
        document.getElementById('asgSubmitBtn').textContent = 'حفظ الواجب';
        addQuestionBlock();
        document.getElementById('addAssignmentModal').classList.add('active');
    };

    const openEditAssignment = async (id) => {
        try {
            const res = await ApiClient.get(`/assignments/item?id=${id}`);
            const a = res.data;
            if (!a) throw new Error('الواجب غير موجود');

            editingAssignmentId = id;
            document.getElementById('addAssignmentForm').reset();
            questionsContainer().innerHTML = '';
            questionCount = 0;

            document.getElementById('asgTitle').value = a.title || '';
            document.getElementById('asgDescription').value = a.description || '';
            document.getElementById('asgStart').value = toLocalInput(a.startDate);
            document.getElementById('asgEnd').value = toLocalInput(a.endDate);
            document.getElementById('asgDuration').value = a.duration || 60;
            document.getElementById('asgAttempts').value = a.maxAttempts || 1;
            document.getElementById('asgRandom').checked = !!a.randomOrder;

            const qs = (a.questions || []).slice().sort((x, y) => (x.order ?? 0) - (y.order ?? 0));
            if (qs.length === 0) {
                addQuestionBlock();
            } else {
                qs.forEach(q => addQuestionBlock(q));
            }

            document.querySelector('#addAssignmentModal h2').textContent = 'تعديل الواجب';
            document.getElementById('asgSubmitBtn').textContent = 'حفظ التعديلات';
            document.getElementById('addAssignmentModal').classList.add('active');

        } catch (error) {
            UI.showToast(error.message, 'error');
        }
    };

    const deleteAssignment = async (id) => {
        if (!confirm('هل أنت متأكد من حذف هذا الواجب؟')) return;
        try {
            await ApiClient.delete(`/assignments/item?id=${id}`);
            UI.showToast('تم حذف الواجب', 'success');
            loadSection('all-assignments');
        } catch (error) {
            UI.showToast(error.message, 'error');
        }
    };

    const collectQuestions = () => {
        const blocks = [...questionsContainer().querySelectorAll('.question-block')];
        const questions = [];

        for (let i = 0; i < blocks.length; i++) {
            const b = blocks[i];
            const type = b.querySelector('.q-type').value;
            const text = b.querySelector('.q-text').value.trim();
            const marks = Number(b.querySelector('.q-marks').value) || 1;

            if (!text) {
                UI.showToast(`السؤال رقم ${i + 1} من غير نص`, 'error');
                return null;
            }

            if (type === 'mcq') {
                const inputs = [...b.querySelectorAll('.q-choice')];
                const choices = inputs.map(el => el.value.trim()).filter(Boolean);
                const radio = b.querySelector('.q-correct:checked');

                if (choices.length < 2) {
                    UI.showToast(`السؤال رقم ${i + 1} محتاج اختيارين على الأقل`, 'error');
                    return null;
                }
                if (!radio) {
                    UI.showToast(`علّم على الإجابة الصحيحة في السؤال رقم ${i + 1}`, 'error');
                    return null;
                }

                const chosen = inputs[Number(radio.value)].value.trim();
                if (!chosen) {
                    UI.showToast(`الإجابة الصحيحة في السؤال رقم ${i + 1} فاضية`, 'error');
                    return null;
                }

                questions.push({ type: 'mcq', text, choices, correctAnswer: chosen, marks });
            } else {
                questions.push({ type: 'essay', text, marks });
            }
        }

        if (questions.length === 0) {
            UI.showToast('لازم سؤال واحد على الأقل', 'error');
            return null;
        }

        return questions;
    };

    window.openAddStudent = () => {
        document.getElementById('addStudentForm').reset();
        document.getElementById('addStudentModal').classList.add('active');
    };

    window.openEditStudent = (student) => {
        document.getElementById('editStudentId').value = student.uid;
        document.getElementById('editFullName').value = student.fullName;
        document.getElementById('editEmail').value = student.email;
        document.getElementById('editPhone').value = student.phone;
        document.getElementById('editStudentModal').classList.add('active');
    };

    window.deleteStudent = async (uid) => {
        if (!confirm('هل أنت متأكد من حذف هذا الطالب؟')) return;
        try {
            await ApiClient.delete(`/admin/students?id=${uid}`);
            UI.showToast('تم حذف الطالب بنجاح', 'success');
            loadSection('students');
        } catch (error) {
            UI.showToast(error.message, 'error');
        }
    };

    window.openGradeEssay = (essay) => {
        document.getElementById('gradeAnswerId').value = essay.answerId;
        document.getElementById('essayTextPreview').textContent = essay.textAnswer || 'لا يوجد نص.';
        document.getElementById('maxMarksDisplay').textContent = essay.maxMarks;
        document.getElementById('essayScore').max = essay.maxMarks;
        document.getElementById('essayScore').value = '';
        document.getElementById('essayFeedback').value = '';
        document.getElementById('gradeEssayModal').classList.add('active');
    };

    window.resolveIncident = async (id) => {
        try {
            await ApiClient.put(`/cheating/${id}?id=${id}`, { status: 'resolved' });
            UI.showToast('تم تحديد الحادثة كمحلولة', 'success');
            loadSection('cheating');
        } catch (error) {
            UI.showToast(error.message, 'error');
        }
    };

    document.getElementById('editStudentForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = document.getElementById('editStudentId').value;
        const data = {
            fullName: document.getElementById('editFullName').value,
            email: document.getElementById('editEmail').value,
            phone: document.getElementById('editPhone').value
        };

        const newPassword = document.getElementById('editPassword').value;
        if (newPassword) data.password = newPassword;
        try {
            await ApiClient.put(`/admin/students?id=${id}`, data);
            UI.showToast('تم التحديث بنجاح', 'success');
            document.getElementById('editStudentModal').classList.remove('active');
            loadSection('students');
        } catch (error) {
            UI.showToast(error.message, 'error');
        }
    });

    document.getElementById('addAssignmentForm').addEventListener('submit', async (e) => {
        e.preventDefault();

        const title = document.getElementById('asgTitle').value.trim();
        const description = document.getElementById('asgDescription').value.trim();
        const startRaw = document.getElementById('asgStart').value;
        const endRaw = document.getElementById('asgEnd').value;

        if (!title || !startRaw || !endRaw) {
            UI.showToast('العنوان ومواعيد البداية والنهاية مطلوبين', 'error');
            return;
        }

        const startDate = new Date(startRaw);
        const endDate = new Date(endRaw);

        if (endDate <= startDate) {
            UI.showToast('وقت النهاية لازم يكون بعد البداية', 'error');
            return;
        }

        const questions = collectQuestions();
        if (!questions) return;

        const payload = {
            title,
            description,
            startDate: startDate.toISOString(),
            endDate: endDate.toISOString(),
            duration: Number(document.getElementById('asgDuration').value) || 60,
            maxAttempts: Number(document.getElementById('asgAttempts').value) || 1,
            randomOrder: document.getElementById('asgRandom').checked,
            questions
        };

        try {
            if (editingAssignmentId) {
                await ApiClient.put(`/assignments/item?id=${editingAssignmentId}`, payload);
                UI.showToast('تم حفظ التعديلات', 'success');
            } else {
                await ApiClient.post('/assignments', payload);
                UI.showToast('تم إنشاء الواجب بنجاح', 'success');
            }
            document.getElementById('addAssignmentModal').classList.remove('active');
            loadSection('all-assignments');
        } catch (error) {
            UI.showToast(error.message, 'error');
        }
    });

    document.getElementById('addStudentForm').addEventListener('submit', async (e) => {
        e.preventDefault();

        const data = {
            fullName: document.getElementById('addFullName').value.trim(),
            email: document.getElementById('addEmail').value.trim(),
            password: document.getElementById('addPassword').value,
            phone: document.getElementById('addPhone').value.trim()
        };

        try {
            await ApiClient.post('/admin/students/create', data);
            UI.showToast('تم إضافة الطالب بنجاح', 'success');
            document.getElementById('addStudentModal').classList.remove('active');
            loadSection('students');
        } catch (error) {
            UI.showToast(error.message, 'error');
        }
    });

    document.getElementById('gradeEssayForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const answerId = document.getElementById('gradeAnswerId').value;
        const score = document.getElementById('essayScore').value;
        const feedback = document.getElementById('essayFeedback').value;
        try {
            await ApiClient.post('/grading/essay-submit', { answerId, score: Number(score), feedback });
            UI.showToast('تم حفظ الدرجة بنجاح', 'success');
            document.getElementById('gradeEssayModal').classList.remove('active');
            loadSection('essay-grading');
        } catch (error) {
            UI.showToast(error.message, 'error');
        }
    });

    document.getElementById('addAssignmentModal').addEventListener('change', (e) => {
        if (!e.target.classList.contains('q-type')) return;
        const block = e.target.closest('.question-block');
        const mcq = block.querySelector('.q-mcq');
        if (mcq) mcq.style.display = e.target.value === 'mcq' ? '' : 'none';
    });

    navItems.forEach(item => {
        item.addEventListener('click', (e) => {
            navItems.forEach(nav => nav.classList.remove('active'));
            e.target.classList.add('active');
            
            const section = e.target.dataset.section;
            sectionTitle.textContent = sectionTitles[section];
            loadSection(section);
        });
    });

    if (logoutBtn) {
        logoutBtn.addEventListener('click', async () => {
            try {
                await ApiClient.post('/admin/auth/admin-logout');
                window.location.href = '/login-admin';
            } catch (error) {
                UI.showToast('حدث خطأ أثناء تسجيل الخروج', 'error');
            }
        });
    }

    checkAuth();
});
