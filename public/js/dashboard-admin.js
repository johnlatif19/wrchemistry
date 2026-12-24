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

    let activeSection = 'dashboard';

    const loadSection = async (section) => {
        activeSection = section;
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
                                    <th>التليفون</th>
                                    <th>الواجب</th>
                                    <th>السؤال</th>
                                    <th>إجابته</th>
                                    <th>الإجابة الصحيحة</th>
                                    ${isCorrect ? '' : '<th>الدرجة المفقودة</th>'}
                                    <th>الناتج</th>
                                    <th>إجراءات</th>
                                </tr>
                            </thead>
                            <tbody>
                `;
                if (data.data.length === 0) {
                    html += `<tr><td colspan="9" style="text-align: center;">لا توجد إجابات.</td></tr>`;
                } else {
                    data.data.forEach(item => {
                        const scoreText = (item.totalScore === null || item.totalScore === undefined)
                            ? 'قيد التصحيح'
                            : `${item.totalScore} من ${item.maxScore}`;
                        html += `
                            <tr>
                                <td>${item.studentName}${item.studentCode ? ` (${item.studentCode})` : ''}</td>
                                <td dir="ltr" style="text-align:center;">${item.studentPhone || '—'}</td>
                                <td>${item.assignmentTitle}</td>
                                <td>${item.questionImageUrl
                                    ? `<img src="${item.questionImageUrl}" alt="صورة السؤال" class="q-thumb">`
                                    : (item.questionText || '—')}</td>
                                <td>${item.selectedAnswer || '—'}</td>
                                <td>${item.correctAnswer || '—'}</td>
                                ${isCorrect ? '' : `<td>${item.marksLost}</td>`}
                                <td>${scoreText}</td>
                                <td><button class="btn-sm btn-edit" data-action="view-answers" data-student="${item.studentId}" data-assignment="${item.assignmentId}">عرض</button></td>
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
                                    <th>التليفون</th>
                                    <th>الواجب</th>
                                    <th>السؤال</th>
                                    <th>إجابة الطالب</th>
                                    <th>الدرجة</th>
                                    <th>الحالة</th>
                                    <th>إجراءات</th>
                                </tr>
                            </thead>
                            <tbody>
                `;
                if (data.data.length === 0) {
                    html += `<tr><td colspan="8" style="text-align: center;">لا توجد مقالات.</td></tr>`;
                } else {
                    data.data.forEach(essay => {
                        const graded = essay.score !== null && essay.score !== undefined;
                        const shortText = (essay.textAnswer || '').length > 40
                            ? `${essay.textAnswer.substring(0, 40)}...`
                            : (essay.textAnswer || '—');
                        html += `
                            <tr>
                                <td>${essay.studentName}${essay.studentCode ? ` (${essay.studentCode})` : ''}</td>
                                <td dir="ltr" style="text-align:center;">${essay.studentPhone || '—'}</td>
                                <td>${essay.assignmentName}</td>
                                <td>${essay.questionImageUrl
                                    ? `<img src="${essay.questionImageUrl}" alt="صورة السؤال" class="q-thumb">`
                                    : `${(essay.questionText || '').substring(0, 30)}...`}</td>
                                <td>${shortText}</td>
                                <td>${graded ? `${essay.score} من ${essay.maxMarks}` : `من ${essay.maxMarks}`}</td>
                                <td>${graded ? 'تم التصحيح' : 'معلق'}</td>
                                <td>
                                    <button class="btn-sm btn-grade" data-action="grade-essay" data-id="${essay.answerId}">${graded ? 'تعديل' : 'تصحيح'}</button>
                                    ${graded ? `<button class="btn-sm btn-delete" data-action="ungrade-essay" data-id="${essay.answerId}">مسح</button>` : ''}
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
            let essay = currentEssays.find(x => x.answerId === id);
            if (!essay) essay = currentStudentAnswers.find(x => x.answerId === id);
            if (essay) window.openGradeEssay(essay);
        } else if (action === 'ungrade-essay') {
            window.ungradeEssay(id);
        } else if (action === 'view-answers') {
            window.openStudentAnswers(btn.dataset.student, btn.dataset.assignment);
        } else if (action === 'resolve-incident') {
            window.resolveIncident(id);
        }
    });

    const questionsContainer = () => document.getElementById('questionsContainer');

    // صور الأسئلة بتتصغّر في المتصفح قبل الرفع عشان تطلع خفيفة وسريعة على الموبايل،
    // وبعد كده بتروح لسيرفرنا (نفس الدومين) وهو اللي يرفعها على Cloudinary.
    // كده المتصفح مش بيكلم api.cloudinary.com خالص.
    const MAX_UPLOAD_BYTES = 3 * 1024 * 1024; // أقل من حد Vercel (4.5 ميجابايت) بمسافة
    const MAX_IMAGE_EDGE = 1600;

    const canvasToBlob = (canvas, quality) => new Promise((resolve) => {
        canvas.toBlob((blob) => resolve(blob), 'image/jpeg', quality);
    });

    // الـ CSP على الموقع مش سامحة بـ blob: في img-src، فبنقرأ الصورة كـ data: URL
    // (مسموح أصلاً في الـ CSP) وبعدها نرسمها على canvas.
    const decodeImage = (file) => new Promise((resolve, reject) => {
        const reader = new FileReader();

        reader.onload = () => {
            const image = new Image();
            image.onload = () => resolve(image);
            image.onerror = () => reject(new Error('مش قادر أقرأ الصورة دي. جرب صورة تانية من الكاميرا أو المعرض.'));
            image.src = reader.result;
        };
        reader.onerror = () => reject(new Error('مش قادر أقرأ الملف ده. جرب تختار الصورة تاني.'));

        reader.readAsDataURL(file);
    });

    const downscaleImage = async (file) => {
        if (!file.type || !file.type.startsWith('image/')) {
            throw new Error('الملف المختار مش صورة. اختار صورة بصيغة JPG أو PNG.');
        }

        const image = await decodeImage(file);
        const longestEdge = Math.max(image.width, image.height);
        const alreadySmall = file.type === 'image/jpeg'
            && longestEdge <= MAX_IMAGE_EDGE
            && file.size <= MAX_UPLOAD_BYTES;

        if (alreadySmall) return file;

        let scale = Math.min(1, MAX_IMAGE_EDGE / longestEdge);
        let quality = 0.82;

        for (let attempt = 0; attempt < 4; attempt += 1) {
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(image.width * scale));
            canvas.height = Math.max(1, Math.round(image.height * scale));
            canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);

            const blob = await canvasToBlob(canvas, quality);
            if (blob && blob.size <= MAX_UPLOAD_BYTES) {
                return new File([blob], 'question.jpg', { type: 'image/jpeg' });
            }

            scale *= 0.75;
            quality = Math.max(0.55, quality - 0.08);
        }

        throw new Error('الصورة كبيرة جدًا على الرفع. صوّرها بجودة أقل أو قصّها وجرب تاني.');
    };

    const uploadQuestionImage = async (file) => {
        const prepared = await downscaleImage(file);

        const formData = new FormData();
        formData.append('file', prepared, prepared.name || 'question.jpg');

        const headers = { 'X-Requested-With': 'XMLHttpRequest' };
        const adminToken = sessionStorage.getItem('admin_token');
        if (adminToken) headers.Authorization = `Bearer ${adminToken}`;

        let response;
        try {
            // نفس الدومين: مفيش CORS ولا CSP تقف في الطريق
            response = await fetch('/api/uploads/question-image', {
                method: 'POST',
                headers,
                credentials: 'include',
                body: formData
            });
        } catch (networkError) {
            throw new Error('تعذر الاتصال بالخادم أثناء رفع الصورة. اتأكد من الإنترنت وجرب تاني.');
        }

        const result = await response.json().catch(() => ({}));

        if (response.status === 401) {
            sessionStorage.removeItem('admin_token');
            throw new Error('انتهت الجلسة. سجّل الدخول من جديد وارفع الصورة.');
        }

        if (response.status === 413) {
            throw new Error('الصورة كبيرة على الرفع. صوّرها بجودة أقل وجرب تاني.');
        }

        if (!response.ok || !result.data || !result.data.url) {
            throw new Error(result.message || 'فشل رفع صورة السؤال. جرب تاني.');
        }

        return { url: result.data.url, publicId: result.data.publicId || null };
    };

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
                <label>صورة السؤال <span class="label-hint">(صورة السؤال من الكتاب — الاختيارات جوّا الصورة)</span></label>
                <div class="q-image-box">
                    <input type="file" class="q-image-input" accept="image/*">
                    <div class="q-image-status"></div>
                    <img class="q-image-preview hidden" alt="صورة السؤال">
                    <input type="hidden" class="q-image-url">
                </div>
            </div>

            <div class="q-legacy hidden">
                <label class="q-choices-label">سؤال قديم بالنص</label>
                <div class="q-legacy-text"></div>
                <p class="q-legacy-note">لو رفعت صورة للسؤال ده، الصورة هي اللي هتتحفظ والنص القديم هيتشال.</p>
            </div>

            <div class="q-mcq">
                <label class="q-choices-label">الإجابة الصحيحة — علّم الحرف</label>
                <div class="q-letters">
                    ${['أ', 'ب', 'ج', 'د'].map(letter => `
                        <label class="q-letter">
                            <input type="radio" name="correct_${n}" value="${letter}" class="q-correct">
                            <span>${letter}</span>
                        </label>
                    `).join('')}
                </div>
            </div>
        `;

        questionsContainer().appendChild(block);

        const typeSelect = block.querySelector('.q-type');
        const marksInput = block.querySelector('.q-marks');
        const mcqBox = block.querySelector('.q-mcq');
        const imageInput = block.querySelector('.q-image-input');
        const imageUrlInput = block.querySelector('.q-image-url');
        const imagePreview = block.querySelector('.q-image-preview');
        const imageStatus = block.querySelector('.q-image-status');

        const syncType = () => {
            mcqBox.style.display = typeSelect.value === 'mcq' ? '' : 'none';
        };

        const setImage = (url) => {
            imageUrlInput.value = url || '';
            if (url) {
                imagePreview.src = url;
                imagePreview.classList.remove('hidden');
            } else {
                imagePreview.removeAttribute('src');
                imagePreview.classList.add('hidden');
            }
        };

        typeSelect.addEventListener('change', syncType);

        imageInput.addEventListener('change', async () => {
            const file = imageInput.files && imageInput.files[0];
            if (!file) return;

            block.dataset.uploading = '1';
            imageStatus.className = 'q-image-status';
            imageStatus.textContent = 'جاري رفع الصورة...';

            try {
                const uploaded = await uploadQuestionImage(file);
                setImage(uploaded.url);
                if (uploaded.publicId) block.dataset.imagePublicId = uploaded.publicId;
                imageStatus.textContent = 'تم رفع الصورة.';
                imageStatus.classList.add('ok');
            } catch (error) {
                imageStatus.textContent = error.message;
                imageStatus.classList.add('fail');
            } finally {
                delete block.dataset.uploading;
            }
        });

        if (prefill) {
            typeSelect.value = prefill.type === 'essay' ? 'essay' : 'mcq';
            marksInput.value = prefill.marks || 1;

            if (prefill.imageUrl) {
                setImage(prefill.imageUrl);
                if (prefill.imagePublicId) block.dataset.imagePublicId = prefill.imagePublicId;
            } else if (prefill.text) {
                // سؤال قديم بالنص: بنعرضه ونحتفظ بيه زي ما هو لحد ما ترفعله صورة
                block._legacy = {
                    type: prefill.type === 'essay' ? 'essay' : 'mcq',
                    text: prefill.text || '',
                    choices: Array.isArray(prefill.choices) ? prefill.choices : [],
                    correctAnswer: prefill.correctAnswer || null,
                    marks: Number(prefill.marks) || 1,
                    explanation: prefill.explanation || ''
                };
                block.querySelector('.q-legacy').classList.remove('hidden');
                block.querySelector('.q-legacy-text').textContent = prefill.text;
            }

            if (prefill.correctLetter) {
                const radio = block.querySelector(`.q-correct[value="${prefill.correctLetter}"]`);
                if (radio) radio.checked = true;
            }
        }

        syncType();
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
            const label = `السؤال رقم ${i + 1}`;

            if (b.dataset.uploading) {
                UI.showToast(`صورة ${label} لسه بترفع، استنى ثانية وحاول تاني`, 'error');
                return null;
            }

            const type = b.querySelector('.q-type').value === 'essay' ? 'essay' : 'mcq';
            const marks = Number(b.querySelector('.q-marks').value) || 1;
            const imageUrl = b.querySelector('.q-image-url').value.trim();
            const imagePublicId = b.dataset.imagePublicId || null;

            if (!imageUrl) {
                // سؤال قديم بالنص ومالوش صورة: بنبعته زي ما هو من غير تغيير
                if (b._legacy) {
                    questions.push({ ...b._legacy, marks });
                    continue;
                }
                UI.showToast(`ارفع صورة ${label}`, 'error');
                return null;
            }

            if (type === 'mcq') {
                const radio = b.querySelector('.q-correct:checked');
                if (!radio) {
                    UI.showToast(`علّم الإجابة الصحيحة (أ / ب / ج / د) في ${label}`, 'error');
                    return null;
                }
                questions.push({ type: 'mcq', imageUrl, imagePublicId, correctLetter: radio.value, marks });
            } else {
                questions.push({ type: 'essay', imageUrl, imagePublicId, marks });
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

    let reviewContext = null;
    let currentStudentAnswers = [];

    const escapeHtml = (str) => String(str === null || str === undefined ? '' : str)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    const renderStudentAnswers = (data) => {
        const { student, assignment, submission, answers } = data;

        document.getElementById('saTitle').textContent = `${student.fullName} — ${assignment.title}`;

        let summary = `<span>التليفون: <span dir="ltr">${student.phone || 'غير متاح'}</span></span>`;
        if (submission) {
            const scoreText = (submission.totalScore === null || submission.totalScore === undefined)
                ? 'قيد التصحيح'
                : `${submission.totalScore} من ${submission.maxScore}`;
            summary += `<span>الناتج: ${scoreText}</span>`;
        }
        document.getElementById('saSummary').innerHTML = summary;

        if (!answers || answers.length === 0) {
            document.getElementById('saBody').innerHTML = '<p style="text-align:center;padding:20px;color:#64748b;">مفيش إجابات محفوظة.</p>';
            return;
        }

        let html = '';
        answers.forEach((a, i) => {
            const isEssay = a.type === 'essay';
            const stateClass = isEssay ? '' : (a.isCorrect === true ? 'sa-correct' : (a.isCorrect === false ? 'sa-wrong' : ''));
            const graded = a.score !== null && a.score !== undefined;

            html += `<div class="sa-item ${stateClass}">`;
            html += `<div class="sa-q">${i + 1}. ${a.questionImageUrl ? 'صورة السؤال' : escapeHtml(a.questionText || '')}</div>`;
            if (a.questionImageUrl) {
                html += `<img src="${a.questionImageUrl}" alt="صورة السؤال" class="sa-q-image">`;
            }

            if (isEssay) {
                html += `<div class="sa-line"><b>إجابته:</b> ${escapeHtml(a.textAnswer || '—')}</div>`;
                html += `<div class="sa-line"><b>الدرجة:</b> ${graded ? `${a.score} من ${a.maxMarks}` : 'لسه متصححش'}</div>`;
                if (a.feedback) html += `<div class="sa-line"><b>ملاحظتك:</b> ${escapeHtml(a.feedback)}</div>`;
                html += `<div class="sa-actions">
                    <button class="btn-sm btn-grade" data-action="grade-essay" data-id="${a.answerId}">${graded ? 'تعديل' : 'تصحيح'}</button>
                    ${graded ? `<button class="btn-sm btn-delete" data-action="ungrade-essay" data-id="${a.answerId}">مسح</button>` : ''}
                </div>`;
            } else {
                html += `<div class="sa-line"><b>إجابته:</b> ${escapeHtml(a.selectedChoice || 'مفيش إجابة')}</div>`;
                html += `<div class="sa-line"><b>الإجابة الصحيحة:</b> ${escapeHtml(a.correctAnswer || '—')}</div>`;
                html += `<div class="sa-score">${a.score || 0} من ${a.maxMarks}</div>`;
            }

            html += '</div>';
        });

        document.getElementById('saBody').innerHTML = html;
    };

    window.openStudentAnswers = async (studentId, assignmentId) => {
        reviewContext = { studentId, assignmentId };
        document.getElementById('saTitle').textContent = 'إجابات الطالب';
        document.getElementById('saSummary').innerHTML = '';
        document.getElementById('saBody').innerHTML = '<p style="text-align:center;padding:20px;color:#64748b;">جاري التحميل...</p>';
        document.getElementById('studentAnswersModal').classList.add('active');

        try {
            const res = await ApiClient.get(`/admin/student-answers?assignmentId=${assignmentId}&studentId=${studentId}`);
            currentStudentAnswers = (res.data && res.data.answers) || [];
            renderStudentAnswers(res.data);
        } catch (error) {
            document.getElementById('saBody').innerHTML = `<p style="text-align:center;padding:20px;color:#b91c1c;">${escapeHtml(error.message)}</p>`;
        }
    };

    // بعد أي تصحيح أو مسح: نحدّث المودال لو مفتوح، والجدول اللي المستخدم واقف عليه
    const refreshAfterGrading = () => {
        if (reviewContext) {
            window.openStudentAnswers(reviewContext.studentId, reviewContext.assignmentId);
        }
        if (activeSection === 'essay-grading' || activeSection === 'correct-answers' || activeSection === 'incorrect-answers') {
            loadSection(activeSection);
        }
    };

    window.ungradeEssay = async (answerId) => {
        if (!confirm('تمسح تصحيح المقال ده؟ الدرجة هتتشال والمقال يرجع للمعلق.')) return;
        try {
            await ApiClient.post('/grading/essay-reset', { answerId });
            UI.showToast('تم مسح التصحيح', 'success');
            refreshAfterGrading();
        } catch (error) {
            UI.showToast(error.message, 'error');
        }
    };

    window.openGradeEssay = (essay) => {
        document.getElementById('gradeAnswerId').value = essay.answerId;

        const questionImage = document.getElementById('essayQuestionImage');
        if (essay.questionImageUrl) {
            questionImage.src = essay.questionImageUrl;
            questionImage.classList.remove('hidden');
        } else {
            questionImage.removeAttribute('src');
            questionImage.classList.add('hidden');
        }

        document.getElementById('essayTextPreview').textContent = essay.textAnswer || 'لا يوجد نص.';
        document.getElementById('maxMarksDisplay').textContent = essay.maxMarks;
        document.getElementById('essayScore').max = essay.maxMarks;
        document.getElementById('essayScore').value = (essay.score === null || essay.score === undefined) ? '' : essay.score;
        document.getElementById('essayFeedback').value = essay.feedback || '';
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
        if (!title) {
            UI.showToast('عنوان الواجب مطلوب', 'error');
            return;
        }

        const questions = collectQuestions();
        if (!questions) return;

        const payload = {
            title,
            description,
            startDate: null,
            endDate: null,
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
            refreshAfterGrading();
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
