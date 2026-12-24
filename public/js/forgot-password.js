document.addEventListener('DOMContentLoaded', () => {
    const emailForm = document.getElementById('emailForm');
    const codeForm = document.getElementById('codeForm');
    const resetForm = document.getElementById('resetForm');

    const emailInput = document.getElementById('email');
    const codeInput = document.getElementById('code');
    const passwordInput = document.getElementById('password');
    const confirmInput = document.getElementById('confirmPassword');

    const emailBtn = document.getElementById('emailBtn');
    const codeBtn = document.getElementById('codeBtn');
    const resetBtn = document.getElementById('resetBtn');

    const resendBtn = document.getElementById('resendBtn');
    const backBtn = document.getElementById('backToEmail');
    const togglePasswordBtn = document.getElementById('togglePassword');
    const timerText = document.getElementById('timerText');
    const timerRow = document.querySelector('.timer-row');
    const stepHint = document.getElementById('stepHint');
    const stepsBar = document.getElementById('stepsBar');

    const CODE_TTL_SECONDS = 10 * 60;
    const RESEND_COOLDOWN_SECONDS = 60;

    // التوكن في الذاكرة بس — مش في localStorage، عشان ميفضلش مفتوح في تاب تاني
    let resetToken = null;
    let email = '';
    let tickHandle = null;
    let resendHandle = null;
    let secondsLeft = 0;

    const hints = {
        1: 'اكتب بريدك الإلكتروني وهنبعتلك كود',
        2: 'اكتب الكود اللي وصلك على الإيميل',
        3: 'اختار كلمة مرور جديدة قوية'
    };

    function showStep(step) {
        [emailForm, codeForm, resetForm].forEach((form) => {
            form.classList.toggle('hidden', Number(form.dataset.step) !== step);
        });

        stepHint.textContent = hints[step] || '';

        stepsBar.querySelectorAll('.step').forEach((item) => {
            const itemStep = Number(item.dataset.step);
            item.classList.toggle('active', itemStep === step);
            item.classList.toggle('done', itemStep < step);
        });

        if (step === 2) {
            codeInput.focus();
        } else if (step === 1) {
            emailInput.focus();
        }
    }

    function formatTime(totalSeconds) {
        const safe = Math.max(0, totalSeconds);
        const minutes = String(Math.floor(safe / 60)).padStart(2, '0');
        const seconds = String(safe % 60).padStart(2, '0');
        return `${minutes}:${seconds}`;
    }

    function stopTimers() {
        if (tickHandle) clearInterval(tickHandle);
        if (resendHandle) clearInterval(resendHandle);
        tickHandle = null;
        resendHandle = null;
    }

    function startExpiryTimer() {
        if (tickHandle) clearInterval(tickHandle);
        secondsLeft = CODE_TTL_SECONDS;

        const render = () => {
            if (secondsLeft > 0) {
                timerText.textContent = `الكود صالح لمدة ${formatTime(secondsLeft)}`;
                timerRow.classList.remove('warn');
                return;
            }

            timerText.textContent = 'انتهت صلاحية الكود. اطلب كود جديد.';
            timerRow.classList.add('warn');
            resendBtn.disabled = false;
            if (tickHandle) clearInterval(tickHandle);
            tickHandle = null;
        };

        render();
        tickHandle = setInterval(() => {
            secondsLeft -= 1;
            render();
        }, 1000);
    }

    function startResendCooldown() {
        if (resendHandle) clearInterval(resendHandle);
        let left = RESEND_COOLDOWN_SECONDS;
        resendBtn.disabled = true;

        resendHandle = setInterval(() => {
            left -= 1;
            if (left <= 0) {
                clearInterval(resendHandle);
                resendHandle = null;
                resendBtn.disabled = false;
                return;
            }
            resendBtn.disabled = true;
        }, 1000);
    }

    async function sendCode() {
        UI.setLoading(emailBtn, true);

        try {
            const response = await ApiClient.post('/auth/forgot-password', { email });
            UI.showToast(response.message || 'لو البريد مسجل، هيوصلك كود على الإيميل', 'success');

            resetToken = null;
            codeInput.value = '';
            showStep(2);
            startExpiryTimer();
            startResendCooldown();
        } catch (error) {
            UI.showToast(error.message, 'error');
        } finally {
            UI.setLoading(emailBtn, false);
        }
    }

    if (emailForm) {
        emailForm.addEventListener('submit', async (event) => {
            event.preventDefault();

            email = emailInput.value.trim().toLowerCase();

            if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                UI.showToast('أدخل بريد إلكتروني صحيح', 'error');
                return;
            }

            await sendCode();
        });
    }

    if (codeInput) {
        codeInput.addEventListener('input', () => {
            codeInput.value = codeInput.value.replace(/\D/g, '').slice(0, 6);
        });
    }

    if (codeForm) {
        codeForm.addEventListener('submit', async (event) => {
            event.preventDefault();

            const code = codeInput.value.trim();

            if (!/^\d{6}$/.test(code)) {
                UI.showToast('الكود 6 أرقام', 'error');
                return;
            }

            UI.setLoading(codeBtn, true);

            try {
                const response = await ApiClient.post('/auth/forgot-password/verify', { email, code });
                resetToken = response.data && response.data.resetToken;

                if (!resetToken) {
                    throw new Error('تعذر بدء الاستعادة. حاول تاني.');
                }

                stopTimers();
                UI.showToast(response.message || 'تم التحقق من الكود', 'success');
                showStep(3);
                passwordInput.focus();
            } catch (error) {
                UI.showToast(error.message, 'error');
                codeInput.value = '';
                codeInput.focus();
            } finally {
                UI.setLoading(codeBtn, false);
            }
        });
    }

    if (resendBtn) {
        resendBtn.addEventListener('click', async () => {
            resendBtn.disabled = true;
            await sendCode();
        });
    }

    if (backBtn) {
        backBtn.addEventListener('click', () => {
            stopTimers();
            resetToken = null;
            codeInput.value = '';
            showStep(1);
            emailInput.focus();
        });
    }

    if (togglePasswordBtn) {
        togglePasswordBtn.addEventListener('click', () => {
            UI.togglePasswordVisibility('password', togglePasswordBtn);
        });
    }

    if (resetForm) {
        resetForm.addEventListener('submit', async (event) => {
            event.preventDefault();

            const password = passwordInput.value;
            const confirmPassword = confirmInput.value;

            if (password.length < 8) {
                UI.showToast('كلمة المرور يجب أن تكون 8 أحرف على الأقل', 'error');
                return;
            }

            if (password !== confirmPassword) {
                UI.showToast('كلمتا المرور غير متطابقتين', 'error');
                return;
            }

            if (!resetToken) {
                UI.showToast('انتهت صلاحية الجلسة. ابدأ الاستعادة من الأول.', 'error');
                showStep(1);
                return;
            }

            UI.setLoading(resetBtn, true);

            try {
                const response = await ApiClient.post('/auth/forgot-password/reset', {
                    resetToken,
                    password
                });

                resetToken = null;
                UI.showToast(response.message || 'تم تغيير كلمة المرور بنجاح', 'success');

                setTimeout(() => {
                    window.location.href = '/login-student';
                }, 1500);
            } catch (error) {
                UI.showToast(error.message, 'error');
                UI.setLoading(resetBtn, false);
            }
        });
    }

    showStep(1);
});
