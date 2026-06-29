/**
 * Beautiful login/register/forgot-password modal overlay.
 * Served at GET /auth (HTML page with modal).
 * Also includes JS to switch between login/register/forgot.
 */
import type { FastifyInstance } from 'fastify';
import { isSmtpConfigured } from '../lib/smtp.js';
import { detectLang } from '../lib/i18n.js';
import { isRTL } from './i18n/index.js';

/** Minimal auth-page translations (subset of full i18n — onboarding-critical strings only). */
const AUTH_T: Record<string, Record<string, string>> = {
  en: {
    title: 'Synapse – Login', subtitle: 'Persistent memory for AI agents',
    tab_login: 'Login', tab_register: 'Register', tab_forgot: 'Forgot password?',
    lbl_email: 'Email', lbl_password: 'Password', lbl_display: 'Display Name (optional)',
    lbl_password_reg: 'Password (min 6 chars)',
    btn_login: 'Login', btn_register: 'Create Account', btn_forgot: 'Send Reset Link',
    err_login: 'Invalid email or password.', err_register_exists: '', // A4-1: duplicate-email hint
    err_register: 'Registration failed. Please try again.',
    err_network: 'Network error. Please check your connection and try again.',
    err_rate: 'Too many attempts. Please wait a moment.',
    ok_forgot: 'If the email exists, a reset link has been sent.',
    back_home: 'Back to home', back_ai: "I'm an AI →",
    smtp_warn: 'SMTP not configured. Password reset unavailable.',
    back_login: '← Back to Login',
    err_disabled: 'Your account has been disabled. Please contact the administrator.',
  },
  de: {
    title: 'Synapse – Anmeldung', subtitle: 'Beständiger Speicher für KI-Agenten',
    tab_login: 'Anmelden', tab_register: 'Registrieren', tab_forgot: 'Passwort vergessen?',
    lbl_email: 'E-Mail', lbl_password: 'Passwort', lbl_display: 'Anzeigename (optional)',
    lbl_password_reg: 'Passwort (min. 6 Zeichen)',
    btn_login: 'Anmelden', btn_register: 'Konto erstellen', btn_forgot: 'Reset-Link senden',
    err_login: 'Ungültige E-Mail oder Passwort.', err_register_exists: '', // A4-1: duplicate-email hint
    err_register: 'Registrierung fehlgeschlagen. Bitte erneut versuchen.',
    err_network: 'Netzwerkfehler. Bitte Verbindung prüfen und erneut versuchen.',
    err_rate: 'Zu viele Versuche. Bitte kurz warten.',
    ok_forgot: 'Falls die E-Mail existiert, wurde ein Reset-Link gesendet.',
    back_home: 'Zurück zur Startseite', back_ai: 'Ich bin eine KI →',
    smtp_warn: 'SMTP nicht konfiguriert. Passwort-Reset nicht verfügbar.',
    back_login: '← Zurück zur Anmeldung',
    err_disabled: 'Ihr Konto wurde deaktiviert. Bitte kontaktieren Sie den Administrator.',
  },
  zh: {
    title: 'Synapse – 登录', subtitle: 'AI 智能体的持久记忆',
    tab_login: '登录', tab_register: '注册', tab_forgot: '忘记密码？',
    lbl_email: '邮箱', lbl_password: '密码', lbl_display: '显示名称（可选）',
    lbl_password_reg: '密码（至少6位）',
    btn_login: '登录', btn_register: '创建账户', btn_forgot: '发送重置链接',
    err_login: '邮箱或密码无效。', err_register_exists: '', // A4-1: duplicate-email hint
    err_register: '注册失败，请重试。',
    err_network: '网络错误，请检查连接后重试。',
    err_rate: '尝试次数过多，请稍后再试。',
    ok_forgot: '如果该邮箱已注册，重置链接已发送。',
    back_home: '返回首页', back_ai: '我是 AI →',
    smtp_warn: 'SMTP 未配置，密码重置不可用。',
    back_login: '← 返回登录',
    err_disabled: '您的账户已被禁用。请联系管理员。',
  },
  es: {
    title: 'Synapse – Inicio de sesión', subtitle: 'Memoria persistente para agentes de IA',
    tab_login: 'Iniciar sesión', tab_register: 'Registrarse', tab_forgot: '¿Olvidaste la contraseña?',
    lbl_email: 'Correo electrónico', lbl_password: 'Contraseña', lbl_display: 'Nombre visible (opcional)',
    lbl_password_reg: 'Contraseña (mín. 6 caracteres)',
    btn_login: 'Iniciar sesión', btn_register: 'Crear cuenta', btn_forgot: 'Enviar enlace de restablecimiento',
    err_login: 'Correo o contraseña inválidos.', err_register_exists: '', // A4-1: duplicate-email hint
    err_register: 'Registro fallido. Inténtalo de nuevo.',
    err_network: 'Error de red. Verifica tu conexión e inténtalo de nuevo.',
    err_rate: 'Demasiados intentos. Espera un momento.',
    ok_forgot: 'Si el correo existe, se ha enviado un enlace de restablecimiento.',
    back_home: 'Volver al inicio', back_ai: 'Soy una IA →',
    smtp_warn: 'SMTP no configurado. Restablecimiento de contraseña no disponible.',
    back_login: '← Volver al inicio de sesión',
    err_disabled: 'Tu cuenta ha sido deshabilitada. Contacta al administrador.',
  },
  fr: {
    title: 'Synapse – Connexion', subtitle: 'Mémoire persistante pour agents IA',
    tab_login: 'Connexion', tab_register: 'Inscription', tab_forgot: 'Mot de passe oublié ?',
    lbl_email: 'E-mail', lbl_password: 'Mot de passe', lbl_display: "Nom d'affichage (facultatif)",
    lbl_password_reg: 'Mot de passe (min. 6 car.)',
    btn_login: 'Se connecter', btn_register: 'Créer un compte', btn_forgot: "Envoyer un lien de réinitialisation",
    err_login: 'E-mail ou mot de passe invalide.', err_register: "Échec de l'inscription. Veuillez réessayer.",
    err_network: 'Erreur réseau. Vérifiez votre connexion et réessayez.',
    err_rate: 'Trop de tentatives. Veuillez patienter.',
    ok_forgot: 'Si l\'e-mail existe, un lien de réinitialisation a été envoyé.',
    back_home: "Retour à l'accueil", back_ai: 'Je suis une IA →',
    smtp_warn: 'SMTP non configuré. Réinitialisation du mot de passe indisponible.',
    back_login: '← Retour à la connexion',
    err_disabled: 'Votre compte a été désactivé. Veuillez contacter l\'administrateur.',
  },
  ja: {
    title: 'Synapse – ログイン', subtitle: 'AIエージェントのための永続メモリ',
    tab_login: 'ログイン', tab_register: '新規登録', tab_forgot: 'パスワードをお忘れですか？',
    lbl_email: 'メールアドレス', lbl_password: 'パスワード', lbl_display: '表示名（任意）',
    lbl_password_reg: 'パスワード（6文字以上）',
    btn_login: 'ログイン', btn_register: 'アカウント作成', btn_forgot: 'リセットリンクを送信',
    err_login: 'メールアドレスまたはパスワードが間違っています。', err_register_exists: '', // A4-1: duplicate-email hint
    err_register: '登録に失敗しました。もう一度お試しください。',
    err_network: 'ネットワークエラーです。接続を確認して再試行してください。',
    err_rate: '試行回数が多すぎます。しばらくお待ちください。',
    ok_forgot: 'メールアドレスが登録されている場合、リセットリンクが送信されました。',
    back_home: 'ホームに戻る', back_ai: 'AIはこちら →',
    smtp_warn: 'SMTPが設定されていません。パスワードリセットは利用できません。',
    back_login: '← ログインに戻る',
    err_disabled: 'アカウントが無効化されています。管理者にお問い合わせください。',
  },
  pt: {
    title: 'Synapse – Login', subtitle: 'Memória persistente para agentes de IA',
    tab_login: 'Entrar', tab_register: 'Registrar', tab_forgot: 'Esqueceu a senha?',
    lbl_email: 'E-mail', lbl_password: 'Senha', lbl_display: 'Nome de exibição (opcional)',
    lbl_password_reg: 'Senha (mín. 6 caracteres)',
    btn_login: 'Entrar', btn_register: 'Criar conta', btn_forgot: 'Enviar link de redefinição',
    err_login: 'E-mail ou senha inválidos.', err_register_exists: '', // A4-1: duplicate-email hint
    err_register: 'Falha no registro. Tente novamente.',
    err_network: 'Erro de rede. Verifique sua conexão e tente novamente.',
    err_rate: 'Muitas tentativas. Aguarde um momento.',
    ok_forgot: 'Se o e-mail existir, um link de redefinição foi enviado.',
    back_home: 'Voltar ao início', back_ai: 'Sou uma IA →',
    smtp_warn: 'SMTP não configurado. Redefinição de senha indisponível.',
    back_login: '← Voltar ao login',
    err_disabled: 'Sua conta foi desativada. Entre em contato com o administrador.',
  },
  ru: {
    title: 'Synapse – Вход', subtitle: 'Постоянная память для ИИ-агентов',
    tab_login: 'Войти', tab_register: 'Регистрация', tab_forgot: 'Забыли пароль?',
    lbl_email: 'Эл. почта', lbl_password: 'Пароль', lbl_display: 'Отображаемое имя (необязательно)',
    lbl_password_reg: 'Пароль (мин. 6 символов)',
    btn_login: 'Войти', btn_register: 'Создать аккаунт', btn_forgot: 'Отправить ссылку для сброса',
    err_login: 'Неверный email или пароль.', err_register_exists: '', // A4-1: duplicate-email hint
    err_register: 'Регистрация не удалась. Попробуйте снова.',
    err_network: 'Ошибка сети. Проверьте подключение и попробуйте снова.',
    err_rate: 'Слишком много попыток. Подождите немного.',
    ok_forgot: 'Если email существует, ссылка для сброса отправлена.',
    back_home: 'На главную', back_ai: 'Я ИИ →',
    smtp_warn: 'SMTP не настроен. Сброс пароля недоступен.',
    back_login: '← Назад к входу',
    err_disabled: 'Ваша учётная запись отключена. Обратитесь к администратору.',
  },
  ar: {
    title: 'Synapse – تسجيل الدخول', subtitle: 'ذاكرة مستمرة لعملاء الذكاء الاصطناعي',
    tab_login: 'تسجيل الدخول', tab_register: 'إنشاء حساب', tab_forgot: 'نسيت كلمة المرور؟',
    lbl_email: 'البريد الإلكتروني', lbl_password: 'كلمة المرور', lbl_display: 'الاسم المعروض (اختياري)',
    lbl_password_reg: 'كلمة المرور (6 أحرف على الأقل)',
    btn_login: 'تسجيل الدخول', btn_register: 'إنشاء حساب', btn_forgot: 'إرسال رابط إعادة التعيين',
    err_login: 'البريد أو كلمة المرور غير صحيحة.', err_register_exists: '', // A4-1: duplicate-email hint
    err_register: 'فشل التسجيل. يرجى المحاولة مرة أخرى.',
    err_network: 'خطأ في الشبكة. تحقق من الاتصال وحاول مرة أخرى.',
    err_rate: 'محاولات كثيرة. يرجى الانتظار قليلاً.',
    ok_forgot: 'إذا كان البريد موجوداً، تم إرسال رابط إعادة التعيين.',
    back_home: 'العودة للرئيسية', back_ai: 'أنا ذكاء اصطناعي →',
    smtp_warn: 'SMTP غير مُكوَّن. إعادة تعيين كلمة المرور غير متاحة.',
    back_login: '← العودة لتسجيل الدخول',
    err_disabled: 'حسابك معطل. يرجى الاتصال بالمسؤول.',
  },
  hi: {
    title: 'Synapse – लॉगिन', subtitle: 'AI एजेंट्स के लिए स्थायी स्मृति',
    tab_login: 'लॉगिन', tab_register: 'रजिस्टर', tab_forgot: 'पासवर्ड भूल गए?',
    lbl_email: 'ईमेल', lbl_password: 'पासवर्ड', lbl_display: 'प्रदर्शन नाम (वैकल्पिक)',
    lbl_password_reg: 'पासवर्ड (न्यूनतम 6 अक्षर)',
    btn_login: 'लॉगिन', btn_register: 'खाता बनाएं', btn_forgot: 'रीसेट लिंक भेजें',
    err_login: 'ईमेल या पासवर्ड गलत है।', err_register_exists: '', // A4-1: duplicate-email hint
    err_register: 'पंजीकरण विफल। कृपया पुनः प्रयास करें।',
    err_network: 'नेटवर्क त्रुटि। कृपया कनेक्शन जांचें और पुनः प्रयास करें।',
    err_rate: 'बहुत से प्रयास। कृपया थोड़ी देर रुकें।',
    ok_forgot: 'यदि ईमेल मौजूद है, तो रीसेट लिंक भेज दिया गया है।',
    back_home: 'होम पर वापस', back_ai: 'मैं एक AI हूं →',
    smtp_warn: 'SMTP कॉन्फ़िगर नहीं है। पासवर्ड रीसेट उपलब्ध नहीं।',
    back_login: '← लॉगिन पर वापस',
    err_disabled: 'आपका खाता अक्षम कर दिया गया है। कृपया व्यवस्थापक से संपर्क करें।',
  },
  it: {
    title: 'Synapse – Accesso', subtitle: 'Memoria persistente per agenti IA',
    tab_login: 'Accedi', tab_register: 'Registrati', tab_forgot: 'Password dimenticata?',
    lbl_email: 'Email', lbl_password: 'Password', lbl_display: 'Nome visibile (opzionale)',
    lbl_password_reg: 'Password (min. 6 caratteri)',
    btn_login: 'Accedi', btn_register: 'Crea account', btn_forgot: "Invia link di reset",
    err_login: 'Email o password non validi.', err_register_exists: '', // A4-1: duplicate-email hint
    err_register: 'Registrazione fallita. Riprova.',
    err_network: 'Errore di rete. Controlla la connessione e riprova.',
    err_rate: 'Troppi tentativi. Attendi un momento.',
    ok_forgot: "Se l'email esiste, un link di reset è stato inviato.",
    back_home: "Torna alla home", back_ai: 'Sono un IA →',
    smtp_warn: 'SMTP non configurato. Reset password non disponibile.',
    back_login: '← Torna all\'accesso',
    err_disabled: 'Il tuo account è stato disabilitato. Contatta l\'amministratore.',
  },
  ko: {
    title: 'Synapse – 로그인', subtitle: 'AI 에이전트용 영구 메모리',
    tab_login: '로그인', tab_register: '회원가입', tab_forgot: '비밀번호를 잊으셨나요?',
    lbl_email: '이메일', lbl_password: '비밀번호', lbl_display: '표시 이름 (선택 사항)',
    lbl_password_reg: '비밀번호 (최소 6자)',
    btn_login: '로그인', btn_register: '계정 만들기', btn_forgot: '재설정 링크 보내기',
    err_login: '이메일 또는 비밀번호가 잘못되었습니다.', err_register_exists: '', // A4-1: duplicate-email hint
    err_register: '가입 실패. 다시 시도해 주세요.',
    err_network: '네트워크 오류. 연결을 확인하고 다시 시도해 주세요.',
    err_rate: '시도 횟수가 너무 많습니다. 잠시 기다려 주세요.',
    ok_forgot: '이메일이 존재하면 재설정 링크가 발송되었습니다.',
    back_home: '홈으로 돌아가기', back_ai: '저는 AI입니다 →',
    smtp_warn: 'SMTP가 설정되지 않았습니다. 비밀번호 재설정을 사용할 수 없습니다.',
    back_login: '← 로그인으로 돌아가기',
    err_disabled: '계정이 비활성화되었습니다. 관리자에게 문의하세요.',
  },
  nl: {
    title: 'Synapse – Inloggen', subtitle: 'Blijvend geheugen voor AI-agenten',
    tab_login: 'Inloggen', tab_register: 'Registreren', tab_forgot: 'Wachtwoord vergeten?',
    lbl_email: 'E-mail', lbl_password: 'Wachtwoord', lbl_display: 'Weergavenaam (optioneel)',
    lbl_password_reg: 'Wachtwoord (min. 6 tekens)',
    btn_login: 'Inloggen', btn_register: 'Account maken', btn_forgot: 'Resetlink versturen',
    err_login: 'Ongeldig e-mailadres of wachtwoord.', err_register_exists: '', // A4-1: duplicate-email hint
    err_register: 'Registratie mislukt. Probeer opnieuw.',
    err_network: 'Netwerkfout. Controleer je verbinding en probeer opnieuw.',
    err_rate: 'Te veel pogingen. Wacht even.',
    ok_forgot: 'Als het e-mailadres bestaat, is een resetlink verstuurd.',
    back_home: 'Terug naar home', back_ai: 'Ik ben een AI →',
    smtp_warn: 'SMTP niet geconfigureerd. Wachtwoord reset niet beschikbaar.',
    back_login: '← Terug naar inloggen',
    err_disabled: 'Uw account is uitgeschakeld. Neem contact op met de beheerder.',
  },
  pl: {
    title: 'Synapse – Logowanie', subtitle: 'Trwała pamięć dla agentów AI',
    tab_login: 'Zaloguj się', tab_register: 'Zarejestruj się', tab_forgot: 'Zapomniałeś hasła?',
    lbl_email: 'E-mail', lbl_password: 'Hasło', lbl_display: 'Nazwa wyświetlana (opcjonalnie)',
    lbl_password_reg: 'Hasło (min. 6 znaków)',
    btn_login: 'Zaloguj się', btn_register: 'Utwórz konto', btn_forgot: 'Wyślij link resetujący',
    err_login: 'Nieprawidłowy e-mail lub hasło.', err_register_exists: '', // A4-1: duplicate-email hint
    err_register: 'Rejestracja nie powiodła się. Spróbuj ponownie.',
    err_network: 'Błąd sieci. Sprawdź połączenie i spróbuj ponownie.',
    err_rate: 'Zbyt wiele prób. Poczekaj chwilę.',
    ok_forgot: 'Jeśli e-mail istnieje, link resetujący został wysłany.',
    back_home: 'Powrót na stronę główną', back_ai: 'Jestem AI →',
    smtp_warn: 'SMTP nie skonfigurowane. Reset hasła niedostępny.',
    back_login: '← Powrót do logowania',
    err_disabled: 'Twoje konto zostało wyłączone. Skontaktuj się z administratorem.',
  },
  tr: {
    title: 'Synapse – Giriş', subtitle: 'AI ajanları için kalıcı bellek',
    tab_login: 'Giriş', tab_register: 'Kayıt Ol', tab_forgot: 'Şifremi unuttum',
    lbl_email: 'E-posta', lbl_password: 'Şifre', lbl_display: 'Görünen ad (isteğe bağlı)',
    lbl_password_reg: 'Şifre (en az 6 karakter)',
    btn_login: 'Giriş', btn_register: 'Hesap Oluştur', btn_forgot: 'Sıfırlama bağlantısı gönder',
    err_login: 'Geçersiz e-posta veya şifre.', err_register_exists: '', // A4-1: duplicate-email hint
    err_register: 'Kayıt başarısız. Lütfen tekrar deneyin.',
    err_network: 'Ağ hatası. Bağlantınızı kontrol edip tekrar deneyin.',
    err_rate: 'Çok fazla deneme. Lütfen biraz bekleyin.',
    ok_forgot: 'E-posta mevcutsa, sıfırlama bağlantısı gönderildi.',
    back_home: 'Ana sayfaya dön', back_ai: 'Ben bir AIyım →',
    smtp_warn: 'SMTP yapılandırılmadı. Şifre sıfırlama kullanılamıyor.',
    back_login: '← Girişe dön',
    err_disabled: 'Hesabınız devre dışı bırakıldı. Lütfen yönetici ile iletişime geçin.',
  },
  sv: {
    title: 'Synapse – Logga in', subtitle: 'Beständigt minne för AI-agenter',
    tab_login: 'Logga in', tab_register: 'Registrera dig', tab_forgot: 'Glömt lösenordet?',
    lbl_email: 'E-post', lbl_password: 'Lösenord', lbl_display: 'Visningsnamn (valfritt)',
    lbl_password_reg: 'Lösenord (minst 6 tecken)',
    btn_login: 'Logga in', btn_register: 'Skapa konto', btn_forgot: 'Skicka återställningslänk',
    err_login: 'Ogiltig e-post eller lösenord.', err_register_exists: '', // A4-1: duplicate-email hint
    err_register: 'Registrering misslyckades. Försök igen.',
    err_network: 'Nätverksfel. Kontrollera anslutningen och försök igen.',
    err_rate: 'För många försök. Vänligen vänta.',
    ok_forgot: 'Om e-posten finns har en återställningslänk skickats.',
    back_home: 'Tillbaka till startsidan', back_ai: 'Jag är en AI →',
    smtp_warn: 'SMTP ej konfigurerat. Lösenordsåterställning ej tillgängligt.',
    back_login: '← Tillbaka till inloggning',
    err_disabled: 'Ditt konto har inaktiverats. Kontakta administratören.',
  },
  vi: {
    title: 'Synapse – Đăng nhập', subtitle: 'Bộ nhớ persist cho AI agent',
    tab_login: 'Đăng nhập', tab_register: 'Đăng ký', tab_forgot: 'Quên mật khẩu?',
    lbl_email: 'Email', lbl_password: 'Mật khẩu', lbl_display: 'Tên hiển thị (tùy chọn)',
    lbl_password_reg: 'Mật khẩu (tối thiểu 6 ký tự)',
    btn_login: 'Đăng nhập', btn_register: 'Tạo tài khoản', btn_forgot: 'Gửi liên kết đặt lại',
    err_login: 'Email hoặc mật khẩu không hợp lệ.', err_register_exists: '', // A4-1: duplicate-email hint
    err_register: 'Đăng ký thất bại. Vui lòng thử lại.',
    err_network: 'Lỗi mạng. Vui lòng kiểm tra kết nối và thử lại.',
    err_rate: 'Quá nhiều lần thử. Vui lòng đợi một chút.',
    ok_forgot: 'Nếu email tồn tại, liên kết đặt lại đã được gửi.',
    back_home: 'Về trang chủ', back_ai: 'Tôi là AI →',
    smtp_warn: 'Chưa cấu hình SMTP. Đặt lại mật khẩu không khả dụng.',
    back_login: '← Quay lại đăng nhập',
    err_disabled: 'Tài khoản của bạn đã bị vô hiệu hóa. Vui lòng liên hệ quản trị viên.',
  },
  th: {
    title: 'Synapse – เข้าสู่ระบบ', subtitle: 'หน่วยความจำถาวรสำหรับ AI Agent',
    tab_login: 'เข้าสู่ระบบ', tab_register: 'ลงทะเบียน', tab_forgot: 'ลืมรหัสผ่าน?',
    lbl_email: 'อีเมล', lbl_password: 'รหัสผ่าน', lbl_display: 'ชื่อที่แสดง (ไม่บังคับ)',
    lbl_password_reg: 'รหัสผ่าน (อย่างน้อย 6 ตัวอักษร)',
    btn_login: 'เข้าสู่ระบบ', btn_register: 'สร้างบัญชี', btn_forgot: 'ส่งลิงก์รีเซ็ต',
    err_login: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง', err_register_exists: '', // A4-1: duplicate-email hint
    err_register: 'ลงทะเบียนไม่สำเร็จ กรุณาลองอีกครั้ง',
    err_network: 'ข้อผิดพลาดของเครือข่าย กรุณาตรวจสอบการเชื่อมต่อแล้วลองอีกครั้ง',
    err_rate: 'พยายามมากเกินไป กรุณารอสักครู่',
    ok_forgot: 'หากอีเมลนี้มีอยู่ ลิงก์รีเซ็ตจะถูกส่งไปแล้ว',
    back_home: 'กลับหน้าแรก', back_ai: 'ฉันเป็น AI →',
    smtp_warn: 'SMTP ยังไม่ได้ตั้งค่า รีเซ็ตรหัสผ่านไม่พร้อมใช้งาน',
    back_login: '← กลับไปเข้าสู่ระบบ',
    err_disabled: 'บัญชีของคุณถูกปิดใช้งาน กรุณาติดต่อผู้ดูแลระบบ',
  },
  id: {
    title: 'Synapse – Masuk', subtitle: 'Memori persisten untuk AI agent',
    tab_login: 'Masuk', tab_register: 'Daftar', tab_forgot: 'Lupa password?',
    lbl_email: 'Email', lbl_password: 'Password', lbl_display: 'Nama tampilan (opsional)',
    lbl_password_reg: 'Password (min. 6 karakter)',
    btn_login: 'Masuk', btn_register: 'Buat akun', btn_forgot: 'Kirim tautan reset',
    err_login: 'Email atau password tidak valid.', err_register_exists: '', // A4-1: duplicate-email hint
    err_register: 'Registrasi gagal. Silakan coba lagi.',
    err_network: 'Error jaringan. Periksa koneksi dan coba lagi.',
    err_rate: 'Terlalu banyak percobaan. Silakan tunggu sebentar.',
    ok_forgot: 'Jika email ada, tautan reset telah dikirim.',
    back_home: 'Kembali ke beranda', back_ai: 'Saya AI →',
    smtp_warn: 'SMTP tidak dikonfigurasi. Reset password tidak tersedia.',
    back_login: '← Kembali ke masuk',
    err_disabled: 'Akun Anda telah dinonaktifkan. Hubungi administrator.',
  },
  uk: {
    title: 'Synapse – Вхід', subtitle: 'Постійна пам\'ять для AI агентів',
    tab_login: 'Увійти', tab_register: 'Зареєструватися', tab_forgot: 'Забули пароль?',
    lbl_email: 'Ел. пошта', lbl_password: 'Пароль', lbl_display: "Ім'я для відображення (необов'язково)",
    lbl_password_reg: 'Пароль (мін. 6 символів)',
    btn_login: 'Увійти', btn_register: 'Створити акаунт', btn_forgot: 'Надіслати посилання для скидання',
    err_login: 'Невірна ел. пошта або пароль.', err_register_exists: '', // A4-1: duplicate-email hint
    err_register: 'Реєстрація не вдалася. Спробуйте ще раз.',
    err_network: 'Помилка мережі. Перевірте підключення та спробуйте знову.',
    err_rate: 'Забагато спроб. Зачекайте трохи.',
    ok_forgot: 'Якщо ел. пошта існує, посилання для скидання надіслано.',
    back_home: 'На головну', back_ai: 'Я AI →',
    smtp_warn: 'SMTP не налаштовано. Скидання пароля недоступне.',
    back_login: '← Назад до входу',
    err_disabled: 'Ваш обліковий запис вимкнено. Зверніться до адміністратора.',
  },
};

/** Get translated string for auth page, falling back to English. */
function at(lang: string, key: string): string {
  return AUTH_T[lang]?.[key] || AUTH_T.en[key] || key;
}

export default async function (app: FastifyInstance) {
  app.get('/auth', async (req, reply) => {
    const lang = (req.query as any).lang || detectLang(req);
    const smtpOk = isSmtpConfigured();
    const rawRedirect = String((req.query as any).redirect || '/user/dashboard');
    // Security: only allow relative paths starting with single / (not //)
    const redirect = (rawRedirect.startsWith("/") && !rawRedirect.startsWith("//") && !rawRedirect.includes("\\"))
      ? rawRedirect : '/user/dashboard';
    // A3-2: Detect disabled-user error from auth guard redirect
    const errorDisabled = (req.query as any).error === 'disabled';
    const initialTab = (req.query as any).tab === 'register' ? 'register'
                     : (req.query as any).tab === 'forgot' ? 'forgot'
                     : 'login';
    const html = `<!doctype html>
<html lang="${lang}"${isRTL(lang) ? ' dir="rtl"' : ''}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0a0c10">
<link rel="manifest" href="/static/manifest.json">
<link rel="icon" type="image/svg+xml" href="/static/favicon.svg">
<link rel="apple-touch-icon" href="/static/apple-touch-icon.svg">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black">
<title>🧠 ${at(lang, 'title')}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: #0a0c10; color: #e6e9ef; font: 15px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; min-height: 100vh; display: flex; align-items: center; justify-content: center; }
  input, textarea, select { font-size: 16px; }
  .modal-overlay { position: fixed; inset: 0; background: rgba(10,12,16,0.9); backdrop-filter: blur(8px); display: flex; align-items: center; justify-content: center; z-index: 1000; }
  .modal { background: #11141c; border: 1px solid #1a1f2a; border-radius: 16px; padding: 40px; width: 100%; max-width: 420px; margin: 20px; box-shadow: 0 20px 60px rgba(0,0,0,0.5); }
  .modal h1 { text-align: center; font-size: 1.8em; margin-bottom: 4px; }
  .modal h1 span { color: #7c9cff; }
  .modal .subtitle { text-align: center; color: #8b94a3; font-size: 0.9em; margin-bottom: 28px; }
  .form-group { margin-bottom: 16px; }
  .form-group label { display: block; color: #8b94a3; font-size: 0.85em; margin-bottom: 6px; }
  .form-group input { width: 100%; background: #0a0c10; color: #e6e9ef; border: 1px solid #232834; padding: 12px 16px; border-radius: 10px; font: inherit; }
  .form-group input:focus { outline: none; border-color: #7c9cff; box-shadow: 0 0 0 2px rgba(124,156,255,0.5); }
  .btn-primary { width: 100%; background: #7c9cff; color: #0a0c10; border: none; padding: 14px; border-radius: 10px; font-weight: 700; font-size: 1em; cursor: pointer; margin-top: 8px; min-height: 44px; transition: transform 0.1s, box-shadow 0.15s, background 0.15s; position: relative; }
  .btn-primary:hover { background: #6b8aef; box-shadow: 0 4px 20px rgba(124,156,255,0.35); }
  .btn-primary:active { transform: scale(0.98); }
  .btn-primary:disabled { opacity: 0.6; cursor: not-allowed; transform: none; box-shadow: none; }
  .btn-primary .spinner { display: none; width: 18px; height: 18px; border: 2px solid rgba(10,12,16,0.3); border-top-color: #0a0c10; border-radius: 50%; animation: spin 0.6s linear infinite; margin-inline-end: 8px; }
  .btn-primary.loading .spinner { display: inline-block; }
  .btn-primary.loading .btn-text { opacity: 0.7; }
  @keyframes spin { to { transform: rotate(360deg); } }
  .strength-bar { display: flex; gap: 4px; margin-top: 8px; height: 4px; }
  .strength-bar span { flex: 1; border-radius: 2px; background: #232834; transition: background 0.3s; }
  .strength-label { font-size: 0.78em; margin-top: 4px; transition: color 0.3s; }
  .switch-text { text-align: center; margin-top: 20px; color: #8b94a3; font-size: 0.9em; }
  .switch-text a { color: #7c9cff; text-decoration: none; }
  .switch-text a:hover { text-decoration: underline; }
  .error-msg { background: rgba(248,113,113,0.1); border: 1px solid rgba(248,113,113,0.3); color: #f87171; padding: 10px 14px; border-radius: 8px; margin-bottom: 16px; font-size: 0.9em; display: none; }
  .success-msg { background: rgba(74,222,128,0.1); border: 1px solid rgba(74,222,128,0.3); color: #4ade80; padding: 10px 14px; border-radius: 8px; margin-bottom: 16px; font-size: 0.9em; display: none; }
  .back-link { text-align: center; margin-top: 16px; }
  .back-link a { color: #8b94a3; text-decoration: none; font-size: 0.85em; min-height: 44px; display: inline-flex; align-items: center; padding: 4px 8px; }
  .form-section { display: none; }
  .form-section.active { display: block; }
  .tab-row { display: flex; gap: 0; margin-bottom: 24px; border-bottom: 1px solid #232834; }
  .tab { flex: 1; text-align: center; padding: 10px; color: #8b94a3; cursor: pointer; font-size: 0.9em; border-bottom: 2px solid transparent; min-height: 44px; display: flex; align-items: center; justify-content: center; }
  .tab.active { color: #7c9cff; border-bottom-color: #7c9cff; }
  .tab:focus-visible { outline: 2px solid #7c9cff; outline-offset: -2px; border-radius: 4px; }
  @media (max-width: 480px) {
    .modal { padding: 24px 20px; margin: 12px; }
    .modal h1 { font-size: 1.5em; }
    .modal .subtitle { font-size: 0.85em; margin-bottom: 20px; }
    .tab { font-size: 0.85em; padding: 8px 6px; }
  }
  @media (prefers-reduced-motion: reduce) { *, *::before, *::after { transition-duration: 0.01ms !important; animation-duration: 0.01ms !important; backdrop-filter: none !important; } }
</style>
</head>
<body>
<a href="#login-section" class="sr-only" style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0">Skip to login form</a>
<div class="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="auth-title">
<div class="modal">
  <h1 id="auth-title">🧠 <span>Synapse</span></h1>
  <p class="subtitle">${at(lang, 'subtitle')}</p>
${errorDisabled ? `<div class="error-msg" style="display:block">${at(lang, 'err_disabled')}</div>` : ''}
  <div class="tab-row" role="tablist">
    <div class="tab${initialTab === 'login' ? ' active' : ''}" role="tab" id="tab-login" aria-selected="${initialTab === 'login'}" aria-controls="login-section" tabindex="${initialTab === 'login' ? '0' : '-1'}" onclick="switchTab('login')" onkeydown="handleTabKeydown(event,'login')">${at(lang, 'tab_login')}</div>
    <div class="tab${initialTab === 'register' ? ' active' : ''}" role="tab" id="tab-register" aria-selected="${initialTab === 'register'}" aria-controls="register-section" tabindex="${initialTab === 'register' ? '0' : '-1'}" onclick="switchTab('register')" onkeydown="handleTabKeydown(event,'register')">${at(lang, 'tab_register')}</div>
    <div class="tab${initialTab === 'forgot' ? ' active' : ''}" role="tab" id="tab-forgot" aria-selected="${initialTab === 'forgot'}" aria-controls="forgot-section" tabindex="${initialTab === 'forgot' ? '0' : '-1'}" onclick="switchTab('forgot')" onkeydown="handleTabKeydown(event,'forgot')">${at(lang, 'tab_forgot')}</div>
  </div>

  <div id="error-msg" class="error-msg" role="alert" aria-live="assertive"></div>
  <div id="success-msg" class="success-msg" role="status" aria-live="polite"></div>

  <!-- Login -->
  <div id="login-section" class="form-section${initialTab === 'login' ? ' active' : ''}" role="tabpanel" aria-labelledby="tab-login" aria-hidden="${initialTab !== 'login'}">
    <form id="login-form" onsubmit="return doLogin(event)">
      <div class="form-group">
        <label for="login-email">${at(lang, 'lbl_email')}</label>
        <input type="email" id="login-email" name="email" required autocomplete="email" aria-describedby="error-msg success-msg">
      </div>
      <div class="form-group">
        <label for="login-password">${at(lang, 'lbl_password')}</label>
        <input type="password" id="login-password" name="password" required autocomplete="current-password" aria-describedby="error-msg success-msg">
      </div>
      <button type="submit" class="btn-primary" id="login-btn"><span class="spinner"></span><span class="btn-text">${at(lang, 'btn_login')}</span></button>
    </form>
  </div>

  <!-- Register -->
  <div id="register-section" class="form-section${initialTab === 'register' ? ' active' : ''}" role="tabpanel" aria-labelledby="tab-register" aria-hidden="${initialTab !== 'register'}">
    <form id="register-form" onsubmit="return doRegister(event)">
      <div class="form-group">
        <label for="reg-email">${at(lang, 'lbl_email')}</label>
        <input type="email" id="reg-email" name="email" required autocomplete="email" aria-describedby="error-msg success-msg">
      </div>
      <div class="form-group">
        <label for="reg-display">${at(lang, 'lbl_display')}</label>
        <input type="text" id="reg-display" name="display_name">
      </div>
      <div class="form-group">
        <label for="reg-password">${at(lang, 'lbl_password_reg')}</label>
        <input type="password" id="reg-password" name="password" required minlength="6" autocomplete="new-password" aria-describedby="error-msg success-msg" oninput="updateStrength(this.value)">
        <div class="strength-bar" aria-hidden="true"><span></span><span></span><span></span><span></span></div>
        <div class="strength-label" id="strength-label" aria-live="polite"></div>
      </div>
      <button type="submit" class="btn-primary" id="register-btn"><span class="spinner"></span><span class="btn-text">${at(lang, 'btn_register')}</span></button>
    </form>
  </div>

  <!-- Forgot Password -->
  <div id="forgot-section" class="form-section${initialTab === 'forgot' ? ' active' : ''}" role="tabpanel" aria-labelledby="tab-forgot" aria-hidden="${initialTab !== 'forgot'}">
    ${!smtpOk ? '<div class="error-msg" style="display:block">⚠️ ' + at(lang, 'smtp_warn') + '</div>' : ''}
    <form id="forgot-form" onsubmit="return doForgot(event)">
      <div class="form-group">
        <label for="forgot-email">${at(lang, 'lbl_email')}</label>
        <input type="email" id="forgot-email" name="email" required autocomplete="email" aria-describedby="error-msg success-msg">
      </div>
      <button type="submit" class="btn-primary" id="forgot-btn" ${!smtpOk ? 'disabled' : ''}><span class="spinner"></span><span class="btn-text">${at(lang, 'btn_forgot')}</span></button>
    </form>
    <p class="switch-text"><a href="#" onclick="switchTab('login'); return false;">${at(lang, 'back_login')}</a></p>
  </div>

  <div class="back-link"><a href="/human">← ${at(lang, 'back_home')}</a> · <a href="/">${at(lang, 'back_ai')}</a></div>
</div>
</div>

<script>
  const redirect = ${JSON.stringify(redirect)};

  // Honor ?tab=register / ?tab=forgot on page load (e.g. from landing page "Get Started")
  (function initialTabSwitch() {
    const t = ${JSON.stringify(initialTab)};
    if (t === 'register' || t === 'forgot') {
      // Hide the tab-row for forgot, keep it for register
      if (t === 'forgot') document.querySelector('.tab-row').style.display = 'none';
    }
  })();

  // Move focus into the dialog on page load for screen readers and keyboard users
  (function() {
    var dialog = document.querySelector('[role="dialog"]');
    if (dialog) dialog.setAttribute('tabindex', '-1');
    var firstInput = dialog ? dialog.querySelector('input:not([type="hidden"])') : null;
    if (firstInput) firstInput.focus(); else if (dialog) dialog.focus();

    // Focus trap: keep Tab/Shift+Tab within the dialog
    dialog.addEventListener('keydown', function(e) {
      if (e.key === 'Escape') { window.location.href = '/human'; return; }
      if (e.key !== 'Tab') return;
      var focusable = dialog.querySelectorAll('input, button, [tabindex]:not([tabindex="-1"])');
      var first = focusable[0], last = focusable[focusable.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first) { e.preventDefault(); last.focus(); }
      } else {
        if (document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    });
  })();

  var tabOrder = ['login', 'register', 'forgot'];
  function handleTabKeydown(e, tab) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); switchTab(tab); }
    var idx = tabOrder.indexOf(tab);
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      var next = e.key === 'ArrowRight' ? (idx + 1) % 2 : (idx - 1 + 2) % 2;
      switchTab(tabOrder[next]);
      document.getElementById('tab-' + tabOrder[next]).focus();
    }
  }

  function switchTab(tab) {
    document.querySelectorAll('.tab').forEach(t => { t.classList.remove('active'); t.setAttribute('aria-selected', 'false'); t.setAttribute('tabindex', '-1'); });
    document.querySelectorAll('.form-section').forEach(s => { s.classList.remove('active'); s.setAttribute('aria-hidden', 'true'); });
    var focusTarget = null;
    if (tab === 'login') {
      document.querySelector('.tab-row').style.display = 'flex';
      document.getElementById('login-section').classList.add('active');
      const tab0 = document.querySelectorAll('.tab')[0];
      tab0.classList.add('active');
      tab0.setAttribute('aria-selected', 'true');
      tab0.setAttribute('tabindex', '0');
      document.getElementById('login-section').setAttribute('aria-hidden', 'false');
      focusTarget = document.getElementById('login-email');
    } else if (tab === 'register') {
      document.querySelector('.tab-row').style.display = 'flex';
      document.getElementById('register-section').classList.add('active');
      const tab1 = document.querySelectorAll('.tab')[1];
      tab1.classList.add('active');
      tab1.setAttribute('aria-selected', 'true');
      tab1.setAttribute('tabindex', '0');
      document.getElementById('register-section').setAttribute('aria-hidden', 'false');
      focusTarget = document.getElementById('reg-email');
    } else if (tab === 'forgot') {
      document.querySelector('.tab-row').style.display = 'none';
      document.getElementById('forgot-section').classList.add('active');
      document.getElementById('forgot-section').setAttribute('aria-hidden', 'false');
      focusTarget = document.getElementById('forgot-email');
    }
    if (focusTarget) focusTarget.focus();
  }

  function showError(msg) {
    const el = document.getElementById('error-msg');
    el.textContent = msg;
    el.style.display = 'block';
    document.getElementById('success-msg').style.display = 'none';
  }

  function showSuccess(msg) {
    const el = document.getElementById('success-msg');
    el.textContent = msg;
    el.style.display = 'block';
    document.getElementById('error-msg').style.display = 'none';
  }

  function hideMsg() {
    document.getElementById('error-msg').style.display = 'none';
    document.getElementById('success-msg').style.display = 'none';
  }

  const _lang = ${JSON.stringify(lang)};
  const _AUTH_T = ${JSON.stringify(AUTH_T)};

  async function doLogin(e) {
    e.preventDefault();
    hideMsg();
    setLoading('login-btn', true);
    try {
      const form = e.target;
      const res = await fetch('/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: form.email.value, password: form.password.value }),
      });
      if (res.status === 429) { setLoading('login-btn', false); showError(_AUTH_T[_lang]?.err_rate || 'Too many attempts. Please wait a moment.'); return false; }
      const data = await res.json();
      if (data.status === 'ok') {
        window.location.href = redirect;
      } else {
        setLoading('login-btn', false);
        showError(_AUTH_T[_lang]?.err_login || 'Invalid email or password.');
      }
    } catch (_) {
      setLoading('login-btn', false);
      showError(_AUTH_T[_lang]?.err_network || 'Network error. Please check your connection and try again.');
    }
    return false;
  }

  async function doRegister(e) {
    e.preventDefault();
    hideMsg();
    setLoading('register-btn', true);
    try {
      const form = e.target;
      const res = await fetch('/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: form.email.value, password: form.password.value, display_name: form.display_name.value || undefined }),
      });
      if (res.status === 429) { setLoading('register-btn', false); showError(_AUTH_T[_lang]?.err_rate || 'Too many attempts. Please wait a moment.'); return false; }
      const data = await res.json();
      if (data.status === 'registered' && data.token) {
        // A4-1: Only redirect if we actually got a token (real registration).
        // Duplicate-email returns 200 with status='registered' but no token —
        // redirecting would cause a confusing 3-hop redirect chain.
        window.location.href = redirect;
      } else if (data.status === 'registered') {
        // Likely a duplicate email. Show a subtle hint instead of redirecting.
        setLoading('register-btn', false);
        showError(_AUTH_T[_lang]?.err_register_exists || 'If this is a new account, a confirmation was sent. Otherwise, please log in.');
      } else {
        setLoading('register-btn', false);
        const firstFieldError = Object.values(data.details?.fieldErrors || {})[0]?.[0];
        showError(firstFieldError || _AUTH_T[_lang]?.err_register || 'Registration failed. Please try again.');
      }
    } catch (_) {
      setLoading('register-btn', false);
      showError(_AUTH_T[_lang]?.err_network || 'Network error. Please check your connection and try again.');
    }
    return false;
  }

  async function doForgot(e) {
    e.preventDefault();
    hideMsg();
    setLoading('forgot-btn', true);
    try {
      const form = e.target;
      const res = await fetch('/user/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'email=' + encodeURIComponent(form.email.value),
      });
      showSuccess(_AUTH_T[_lang]?.ok_forgot || 'If the email exists, a reset link has been sent.');
    } catch (_) {
      showError(_AUTH_T[_lang]?.err_network || 'Network error. Please check your connection and try again.');
    } finally { setLoading('forgot-btn', false); }
    return false;
  }

  function setLoading(btnId, loading) {
    var btn = document.getElementById(btnId);
    if (!btn) return;
    if (loading) { btn.classList.add('loading'); btn.disabled = true; }
    else { btn.classList.remove('loading'); btn.disabled = false; }
  }

  function updateStrength(pw) {
    var bars = document.querySelectorAll('.strength-bar span');
    var label = document.getElementById('strength-label');
    if (!bars.length || !label) return;
    var score = 0;
    if (pw.length >= 6) score++;
    if (pw.length >= 10) score++;
    if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++;
    if (/[^a-zA-Z0-9]/.test(pw)) score++;
    var colors = ['#f87171','#fbbf24','#60a5fa','#4ade80'];
    var labels = ['Weak','Fair','Good','Strong'];
    for (var i = 0; i < 4; i++) {
      bars[i].style.background = i < score ? colors[Math.min(score - 1, 3)] : '#232834';
    }
    if (pw.length === 0) { label.textContent = ''; }
    else { label.textContent = labels[Math.min(score - 1, 3)] || labels[0]; label.style.color = colors[Math.min(score - 1, 3)] || colors[0]; }
  }
</script>
</body>
</html>`;
    return reply.type('text/html').send(html);
  });
}
