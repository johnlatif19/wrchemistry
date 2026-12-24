// الحروف الأربعة بتاعة الاختيارات — الطالب بيختار حرف، والمستر بيعلّم الحرف الصح.
const LETTERS = ['أ', 'ب', 'ج', 'د'];

// بنقبل الحروف بكل أشكالها (أ / ا / إ / آ) وأيضًا a b c d لو جت من مكان تاني.
const LETTER_MAP = {
    'أ': 'أ',
    'ا': 'أ',
    'إ': 'أ',
    'آ': 'أ',
    'a': 'أ',
    'A': 'أ',
    'ب': 'ب',
    'b': 'ب',
    'B': 'ب',
    'ج': 'ج',
    'c': 'ج',
    'C': 'ج',
    'د': 'د',
    'd': 'د',
    'D': 'د'
};

const normalizeLetter = (value) => {
    if (value === null || value === undefined) return null;
    const raw = String(value).trim();
    if (!raw) return null;
    return LETTER_MAP[raw] || null;
};

module.exports = {
    LETTERS,
    normalizeLetter
};
