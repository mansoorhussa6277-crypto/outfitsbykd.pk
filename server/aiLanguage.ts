export type SupportedAiLanguage = 'ur' | 'roman_urdu' | 'en';

const URDU_SCRIPT_REGEX = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/g;

// Unambiguous Roman Urdu tokens (intentionally excludes English overlap words like "do", "is", "to", "me", "in")
const ROMAN_URDU_MARKERS = new Set([
  'ka', 'ke', 'ki', 'ko', 'se', 'mein', 'main', 'par', 'pe', 'tak', 'liye', 'sath', 'saath', 'baghair',
  'kar', 'karo', 'kardo', 'karna', 'karein', 'karen', 'krdo', 'kro', 'kerna', 'krna',
  'badal', 'badlo', 'badalna', 'badlein', 'tabdeel', 'change', 'rakh', 'rakho', 'rakhdo', 'rakhein',
  'hata', 'hatao', 'hataen', 'dikhao', 'dikha', 'likh', 'likho', 'bana', 'banao', 'banado', 'banayein', 'banaya', 'banayi', 'banaye',
  'naam', 'qimat', 'qeemat', 'keemat', 'rang', 'tasveer', 'lafz', 'jumla', 'masla', 'galti',
  'bara', 'chhota', 'chota', 'neela', 'laal', 'hara', 'peela', 'safed', 'kala', 'sunehra', 'narm', 'zyada', 'kam',
  'kya', 'kyun', 'kahan', 'kab', 'kaise', 'kaun', 'kis', 'konsa', 'konsi', 'kaunsa', 'kaunsi',
  'aur', 'ya', 'lekin', 'magar', 'agar', 'phir', 'abhi', 'pehlay', 'pehle', 'baad', 'sirf', 'bilkul',
  'yeh', 'ye', 'woh', 'wo', 'iska', 'iski', 'iske', 'isko', 'usko', 'uska', 'uski',
  'mera', 'meri', 'mere', 'apna', 'apni', 'apne', 'hamara', 'aap', 'aapka', 'tum', 'tuma', 'tumhe', 'tumhein', 'tumhain', 'mujhe', 'humein',
  'ji', 'haan', 'han', 'nahi', 'nai', 'na', 'mat', 'theek', 'thik', 'acha', 'achha', 'bohat', 'bahut',
  'nazar', 'khul', 'chal', 'raha', 'rahi', 'rahe', 'hai', 'hain', 'tha', 'thi', 'hoga', 'hogaya', 'chahiye',
  'dein', 'den', 'lo', 'sab', 'baqi', 'batao', 'batayein', 'samjhao', 'samjha', 'bhej', 'bhejo',
  'kapray', 'kapde', 'suit', 'kurta', 'sardi', 'garmi',
]);

// Words that are shared with English — only count if they appear alongside at least one other Roman Urdu marker
const SOFT_ROMAN_URDU_MARKERS = new Set(['change', 'par']);

/**
 * Detects whether admin input is Urdu (Arabic script), Roman Urdu, or English.
 */
export function detectUserLanguage(text: string): SupportedAiLanguage {
  const input = String(text || '').trim();
  if (!input) return 'en';

  const urduMatches = input.match(URDU_SCRIPT_REGEX);
  if (urduMatches && urduMatches.length >= 2) {
    return 'ur';
  }

  const tokens = input
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  let strongHits = 0;
  for (const tok of tokens) {
    if (SOFT_ROMAN_URDU_MARKERS.has(tok)) continue;
    if (ROMAN_URDU_MARKERS.has(tok)) {
      strongHits++;
    }
  }

  if (strongHits >= 1) {
    return 'roman_urdu';
  }

  return 'en';
}

export function getConfirmationQuestion(lang: SupportedAiLanguage): string {
  if (lang === 'ur') return 'کیا آپ اس تبدیلی کی تصدیق کرتے ہیں؟';
  if (lang === 'roman_urdu') return 'Kya aap yeh change confirm karte hain?';
  return 'Do you confirm this change?';
}

export function getPasswordRefusalMessage(lang: SupportedAiLanguage): string {
  if (lang === 'ur') {
    return 'سیکیورٹی قوانین کے مطابق پاسورڈز یا خفیہ API keys چیٹ کے ذریعے دیکھی یا تبدیل نہیں کی جا سکتیں۔ ایڈمن پاسورڈ تبدیل کرنے کے لیے براہ کرم Admin Panel → Settings → "Admin Account & Login Credentials" صفحہ استعمال کریں۔';
  }
  if (lang === 'roman_urdu') {
    return 'Security rule ke mutabiq passwords ya API keys AI chat ke zariye view ya change nahi ki ja saktin. Admin password badalne ke liye Admin Panel → Settings → "Admin Account & Login Credentials" section use karein.';
  }
  return 'For security, passwords and secret keys cannot be viewed or changed through AI Chat. Please use Admin Panel → Settings → "Admin Account & Login Credentials" to update your password safely.';
}

export function getResetBlockedMessage(lang: SupportedAiLanguage): string {
  if (lang === 'ur') {
    return 'حفاظتی قانون: ویب سائٹ ری سیٹ کرنا، پورا ڈیٹا مٹانا یا بڑی تعداد میں ریکارڈ حذف کرنا سختی سے منع ہے۔ براہ کرم کسی ایک مخصوص حصے میں تبدیلی کا حکم دیں۔';
  }
  if (lang === 'roman_urdu') {
    return 'Safety guard: Website reset karna, reseed chalana, ya poora data delete karna sakhti se mana hai. Sirf kisi ek specific item par change batayein.';
  }
  return 'Blocked by safety guard: resetting, reseeding, truncating, or wiping website data is strictly forbidden. Please specify a single targeted edit instead.';
}

export function getBudgetExceededMessage(lang: SupportedAiLanguage, budgetUsd: number, month: string): string {
  if (lang === 'ur') {
    return `${month} کے لیے AI کا ماہانہ بجٹ ($${budgetUsd.toFixed(2)}) مکمل ہو چکا ہے۔ جاری رکھنے کے لیے ماہانہ حد بڑھائیں۔`;
  }
  if (lang === 'roman_urdu') {
    return `${month} ke liye AI ka monthly budget ($${budgetUsd.toFixed(2)}) poora ho chuka hai. Aage barhne ke liye monthly limit barhayein.`;
  }
  return `Monthly AI budget limit ($${budgetUsd.toFixed(2)}) has been reached for ${month}. Raise the monthly limit in the Usage panel to continue.`;
}

export function getClarifyPromptForEmptyChanges(lang: SupportedAiLanguage): string {
  if (lang === 'ur') {
    return 'براہ کرم واضح کریں کہ آپ کس چیز میں اور کیا نئی تبدیلی چاہتے ہیں؟';
  }
  if (lang === 'roman_urdu') {
    return 'Barah-e-karam wazeh batayein ke kis item mein kya naya text ya value rakhni hai?';
  }
  return 'Could you clarify which exact item you want to update and what new value you would like?';
}

export function getAppliedSuccessMessage(
  lang: SupportedAiLanguage,
  summary: string,
  historyId: number
): string {
  if (lang === 'ur') {
    return `تبدیلی محفوظ طریقے سے لاگو کر دی گئی ہے (#${historyId}): ${summary}`;
  }
  if (lang === 'roman_urdu') {
    return `Change safely apply ho gayi hai (History #${historyId}): ${summary}`;
  }
  return `Change verified and applied cleanly (History #${historyId}): ${summary}`;
}

export function getCancelledMessage(lang: SupportedAiLanguage, summary: string): string {
  if (lang === 'ur') {
    return `تبدیلی منسوخ کر دی گئی ہے۔ ویب سائٹ میں کوئی تبدیلی نہیں کی گئی (${summary})۔`;
  }
  if (lang === 'roman_urdu') {
    return `Change cancel kar di gayi hai. Website par koi tabdeeli nahi ki gayi (${summary}).`;
  }
  return `Change cancelled. Nothing on your website was modified (${summary}).`;
}

export function getApplyFailedRollbackMessage(lang: SupportedAiLanguage, reason: string): string {
  if (lang === 'ur') {
    return `تبدیلی محفوظ نہیں ہو سکی اور حفاظتی نظام نے اسے خودکار طور پر واپس کر دیا ہے: ${reason}`;
  }
  if (lang === 'roman_urdu') {
    return `Change apply nahi ho saki aur safety guard ne sab kuch wapas rollback kar diya hai: ${reason}`;
  }
  return `Change could not be applied safely and was automatically rolled back: ${reason}`;
}

export function getRollbackSuccessMessage(
  lang: SupportedAiLanguage,
  summary: string,
  historyId: number
): string {
  if (lang === 'ur') {
    return `تبدیلی (#${historyId}) کامیابی سے واپس (Rollback) کر دی گئی ہے: ${summary}`;
  }
  if (lang === 'roman_urdu') {
    return `Change (History #${historyId}) safely rollback kar di gayi hai — sirf usi change ke fields wapas aaye hain: ${summary}`;
  }
  return `Rolled back History #${historyId} cleanly — only the fields touched by that change were restored: ${summary}`;
}

/**
 * Checks if a command is obviously incomplete/ambiguous (e.g. "banner badal do", "change price")
 * so we ask ONE short clarifying question in the user's language before doing anything.
 */
export function detectQuickClarificationNeeded(
  text: string,
  lang: SupportedAiLanguage
): string | null {
  const clean = String(text || '').trim().toLowerCase();
  if (!clean) return getClarifyPromptForEmptyChanges(lang);

  // Very short 1-2 word vague commands without question marks
  const words = clean.split(/\s+/).filter(Boolean);
  const vagueSingles = new Set([
    'change', 'update', 'edit', 'fix', 'help', 'badlo', 'badal', 'karo', 'kardo',
    'تبدیل', 'مدد', 'بدلو',
  ]);
  if (words.length <= 2 && words.every((w) => vagueSingles.has(w) || w.length <= 2)) {
    if (lang === 'ur') {
      return 'آپ ویب سائٹ کے کس حصے میں کیا تبدیلی یا مدد چاہتے ہیں؟';
    }
    if (lang === 'roman_urdu') {
      return 'Aap website ke kis hissay (product, collection, banner ya policy) mein kya change karwana chahte hain?';
    }
    return 'Which part of your website (product, collection, banner, or policy) would you like to update or fix?';
  }

  // Common vague command without target value, e.g., "banner ka text badal do" or "change product price"
  if (/^banner\s+(ka\s+)?text\s+(badal\s*do|badlo|change\s*karo|change\s*kar\s*do)\.?$/i.test(clean)) {
    return 'Banner par naya text kya rakhna hai (heading, subheading ya button text)?';
  }
  if (/^(change|update)\s+(the\s+)?banner(\s+text)?\.?$/i.test(clean)) {
    return 'What new heading, subheading, or button text would you like on the banner?';
  }
  if (/بینر\s*کا\s*(ٹیکسٹ|متن)\s*(بدل|تبدیل)\s*(دو|کریں)[۔.]?$/.test(clean)) {
    return 'بینر پر نیا متن (ہیڈنگ یا بٹن ٹیکسٹ) کیا لکھنا ہے؟';
  }

  return null;
}
