import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireUser, requireMind } from '../lib/auth.js';
import { pool, listMinds, storeMemory, writeAudit, isUserDisabled } from '../db/index.js';
import { detectLang, LANGUAGES } from '../lib/i18n.js';

/** Import page translations — key UI strings for all 20 supported languages. */
const IMPORT_T: Record<string, Record<string, string>> = {
  en: { title: 'Import - Synapse', heading: 'Chat Import', sub: 'Import chat histories as memories.', step1: '1. Paste content', content_label: 'Chat content:', mind: 'Mind:', format: 'Format', opt_zai: 'z.ai (HTML Export)', opt_text: 'Text (Human:/Agent:)', opt_html: 'HTML (generic)', opt_json: 'JSON', placeholder: 'Paste chat history here...', step2: '2. Preview & Import', btn_preview: 'Preview', btn_import: 'Import', btn_clear: 'Clear', loading: 'Loading preview...', paste_first: 'Please paste content first', found: 'messages found.', would_import: 'would be imported:', and_more: '... and', more: 'more', importing: 'Importing...', file_too_large: 'File too large (max 50MB). Please use a smaller export.', server_error: 'Server error', error: 'Error:', imported: 'memories imported!', skip_to_content: 'Skip to main content', file_label: 'Upload chat export file', no_mind: 'You have no minds yet. Please create a mind first.', no_mind_cta: 'Go to Dashboard to create a mind', no_messages: 'No chat messages found in the pasted content. Try a different format.', parse_err: 'Failed to parse the content. Check the format selection.', forbidden: 'Access denied. This mind does not belong to you.', import_another: 'Import another' },
  de: { title: 'Import - Synapse', heading: 'Chat-Import', sub: 'Chat-Verläufe als Memories importieren.', step1: '1. Inhalt einfügen', content_label: 'Chat-Inhalt:', mind: 'Mind:', format: 'Format', opt_zai: 'z.ai (HTML-Export)', opt_text: 'Text (Human:/Agent:)', opt_html: 'HTML (generisch)', opt_json: 'JSON', placeholder: 'Chat-Verlauf hier einfügen...', step2: '2. Vorschau & Import', btn_preview: 'Vorschau', btn_import: 'Import', btn_clear: 'Leeren', loading: 'Vorschau wird geladen...', paste_first: 'Bitte zuerst Inhalt einfügen', found: 'Nachrichten gefunden.', would_import: 'würden importiert werden:', and_more: '... und', more: 'weitere', importing: 'Importiere...', file_too_large: 'Datei zu groß (max 50MB). Bitte eine kleinere Exportdatei verwenden.', server_error: 'Serverfehler', error: 'Fehler:', imported: 'Memories importiert!', skip_to_content: 'Zum Hauptinhalt springen', file_label: 'Chat-Exportdatei hochladen', no_mind: 'Du hast noch keine Minds. Bitte erstelle zuerst einen Mind.', no_mind_cta: 'Gehe zum Dashboard, um einen Mind zu erstellen', no_messages: 'Keine Chat-Nachrichten im eingefügten Inhalt gefunden. Versuche ein anderes Format.', parse_err: 'Inhalt konnte nicht geparst werden. Prüfe die Formatauswahl.', forbidden: 'Zugriff verweigert. Dieser Mind gehört dir nicht.', import_another: 'Weitere importieren' },
  zh: { title: '导入 - Synapse', heading: '聊天导入', sub: '将聊天记录导入为记忆。', step1: '1. 粘贴内容', content_label: '聊天内容：', mind: 'Mind:', format: '格式', opt_zai: 'z.ai (HTML导出)', opt_text: '文本 (Human:/Agent:)', opt_html: 'HTML (通用)', opt_json: 'JSON', placeholder: '在此粘贴聊天记录...', step2: '2. 预览与导入', btn_preview: '预览', btn_import: '导入', loading: '加载预览...', paste_first: '请先粘贴内容', found: '条消息找到。', would_import: '将被导入:', and_more: '... 还有', more: '更多', importing: '导入中...', file_too_large: '文件过大 (最大50MB)。请使用较小的导出文件。', server_error: '服务器错误', error: '错误:', imported: '条记忆已导入!' , btn_clear: "清空", skip_to_content: "跳转到主要内容", file_label: "上传聊天导出文件", no_mind: "你还没有 Mind。请先创建一个。", no_mind_cta: "前往仪表板创建 Mind", no_messages: "在粘贴的内容中未找到聊天消息。请尝试其他格式。", parse_err: "内容解析失败。请检查格式选择。", forbidden: "访问被拒绝。此 Mind 不属于你。", import_another: "继续导入"},
  hi: { title: 'Import - Synapse', heading: 'Chat Import', sub: 'Chat इतिहास को memories के रूप में आयात करें।', step1: '1. Content पेस्ट करें', content_label: 'Chat सामग्री:', mind: 'Mind:', format: 'Format', opt_zai: 'z.ai (HTML Export)', opt_text: 'Text (Human:/Agent:)', opt_html: 'HTML (generic)', opt_json: 'JSON', placeholder: 'Chat इतिहास यहाँ पेस्ट करें...', step2: '2. Preview और Import', btn_preview: 'Preview', btn_import: 'Import', loading: 'Preview लोड हो रहा है...', paste_first: 'पहले content पेस्ट करें', found: 'संदेश मिले।', would_import: 'आयात होंगे:', and_more: '... और', more: 'अधिक', importing: 'आयात हो रहा है...', file_too_large: 'फ़ाइल बहुत बड़ी (अधिकतर 50MB)। कृपया छोटी फ़ाइल का उपयोग करें।', server_error: 'सर्वर त्रुटि', error: 'त्रुटि:', imported: 'memories आयात हुए!' , btn_clear: "साफ़ करें", skip_to_content: "मुख्य विषयवस्तु पर जाएं", file_label: "चैट निर्यात फ़ाइल अपलोड करें", no_mind: "आपके पास अभी तक कोई Mind नहीं है। कृपया पहले एक बनाएं।", no_mind_cta: "Mind बनाने के लिए डैशबोर्ड पर जाएं", no_messages: "पेस्ट की गई सामग्री में कोई चैट संदेश नहीं मिला। अलग फ़ॉर्मैट आज़माएं।", parse_err: "सामग्री पार्स करने में विफल। फ़ॉर्मैट चयन जांचें।", forbidden: "पहुंच अस्वीकृत। यह Mind आपका नहीं है।", import_another: "एक और आयात करें"},
  es: { title: 'Importar - Synapse', heading: 'Importar Chat', sub: 'Importar historiales de chat como memorias.', step1: '1. Pegar contenido', content_label: 'Contenido del chat:', mind: 'Mind:', format: 'Formato', opt_zai: 'z.ai (Exportar HTML)', opt_text: 'Texto (Human:/Agent:)', opt_html: 'HTML (genérico)', opt_json: 'JSON', placeholder: 'Pegar historial de chat aquí...', step2: '2. Vista previa e Importar', btn_preview: 'Vista previa', btn_import: 'Importar', loading: 'Cargando vista previa...', paste_first: 'Por favor, pegue contenido primero', found: 'mensajes encontradas.', would_import: 'se importarían:', and_more: '... y', more: 'más', importing: 'Importando...', file_too_large: 'Archivo demasiado grande (máx. 50MB). Use un archivo más pequeño.', server_error: 'Error del servidor', error: 'Error:', imported: 'memorias importadas!' , btn_clear: "Limpiar", skip_to_content: "Saltar al contenido principal", file_label: "Subir archivo de exportación de chat", no_mind: "Aún no tienes Minds. Por favor, crea uno primero.", no_mind_cta: "Ir al Dashboard para crear un Mind", no_messages: "No se encontraron mensajes de chat en el contenido pegado. Prueba otro formato.", parse_err: "Error al analizar el contenido. Verifica la selección de formato.", forbidden: "Acceso denegado. Este Mind no te pertenece.", import_another: "Importar otro"},
  fr: { title: 'Importer - Synapse', heading: 'Import de Chat', sub: 'Importer des historiques de chat en tant que mémoires.', step1: '1. Coller le contenu', content_label: 'Contenu du chat :', mind: 'Mind:', format: 'Format', opt_zai: 'z.ai (Export HTML)', opt_text: 'Texte (Human:/Agent:)', opt_html: 'HTML (générique)', opt_json: 'JSON', placeholder: 'Coller l\'historique de chat ici...', step2: '2. Aperçu et Import', btn_preview: 'Aperçu', btn_import: 'Importer', loading: 'Chargement de l\'aperçu...', paste_first: 'Veuillez d\'abord coller du contenu', found: 'messages trouvés.', would_import: 'seraient importés:', and_more: '... et', more: 'autres', importing: 'Importation...', file_too_large: 'Fichier trop volumineux (max 50Mo). Utilisez un export plus petit.', server_error: 'Erreur serveur', error: 'Erreur :', imported: 'mémoires importées!' , btn_clear: "Effacer", skip_to_content: "Aller au contenu principal", file_label: "Télécharger le fichier d'export de chat", no_mind: "Vous n'avez pas encore de Mind. Veuillez en créer un d'abord.", no_mind_cta: "Aller au Dashboard pour créer un Mind", no_messages: "Aucun message de chat trouvé dans le contenu collé. Essayez un autre format.", parse_err: "Échec de l'analyse du contenu. Vérifiez la sélection de format.", forbidden: "Accès refusé. Ce Mind ne vous appartient pas.", import_another: "Importer un autre"},
  ja: { title: 'インポート - Synapse', heading: 'チャットインポート', sub: 'チャット履歴をメモリとしてインポート。', step1: '1. コンテンツを貼り付け', content_label: 'チャット内容：', mind: 'Mind:', format: '形式', opt_zai: 'z.ai (HTMLエクスポート)', opt_text: 'テキスト (Human:/Agent:)', opt_html: 'HTML (汎用)', opt_json: 'JSON', placeholder: 'チャット履歴をここに貼り付け...', step2: '2. プレビューとインポート', btn_preview: 'プレビュー', btn_import: 'インポート', loading: 'プレビューを読み込み中...', paste_first: 'コンテンツを先に貼り付けてください', found: '件のメッセージが見つかりました。', would_import: '件がインポートされます:', and_more: '... 残り', more: '件', importing: 'インポート中...', file_too_large: 'ファイルが大きすぎます (最大50MB)。小さいエクスポートを使用してください。', server_error: 'サーバーエラー', error: 'エラー:', imported: '件のメモリがインポートされました!' , btn_clear: "クリア", skip_to_content: "メインコンテンツへスキップ", file_label: "チャットエクスポートファイルをアップロード", no_mind: "まだ Mind がありません。先に作成してください。", no_mind_cta: "ダッシュボードへ移動して Mind を作成", no_messages: "貼り付けた内容にチャットメッセージが見つかりませんでした。別の形式をお試しください。", parse_err: "内容の解析に失敗しました。形式選択を確認してください。", forbidden: "アクセス拒否。この Mind はあなたのものではありません。", import_another: "別のをインポート"},
  pt: { title: 'Importar - Synapse', heading: 'Importar Chat', sub: 'Importar históricos de chat como memórias.', step1: '1. Colar conteúdo', content_label: 'Conteúdo do chat:', mind: 'Mind:', format: 'Formato', opt_zai: 'z.ai (Exportar HTML)', opt_text: 'Texto (Human:/Agent:)', opt_html: 'HTML (genérico)', opt_json: 'JSON', placeholder: 'Colar histórico de chat aqui...', step2: '2. Pré-visualização e Importar', btn_preview: 'Pré-visualizar', btn_import: 'Importar', loading: 'Carregando pré-visualização...', paste_first: 'Por favor, cole o conteúdo primeiro', found: 'mensagens encontradas.', would_import: 'seriam importadas:', and_more: '... e', more: 'mais', importing: 'Importando...', file_too_large: 'Arquivo muito grande (máx. 50MB). Use um export menor.', server_error: 'Erro do servidor', error: 'Erro:', imported: 'memórias importadas!' , btn_clear: "Limpar", skip_to_content: "Pular para o conteúdo principal", file_label: "Carregar arquivo de exportação de chat", no_mind: "Você ainda não tem Minds. Por favor, crie um primeiro.", no_mind_cta: "Ir ao Dashboard para criar um Mind", no_messages: "Nenhuma mensagem de chat encontrada no conteúdo colado. Tente outro formato.", parse_err: "Falha ao analisar o conteúdo. Verifique a seleção de formato.", forbidden: "Acesso negado. Este Mind não pertence a você.", import_another: "Importar outro"},
  ru: { title: 'Импорт - Synapse', heading: 'Импорт чата', sub: 'Импорт истории чатов как воспоминаний.', step1: '1. Вставьте контент', content_label: 'Содержимое чата:', mind: 'Mind:', format: 'Формат', opt_zai: 'z.ai (HTML-экспорт)', opt_text: 'Текст (Human:/Agent:)', opt_html: 'HTML (общий)', opt_json: 'JSON', placeholder: 'Вставьте историю чата сюда...', step2: '2. Предпросмотр и Импорт', btn_preview: 'Предпросмотр', btn_import: 'Импорт', loading: 'Загрузка предпросмотра...', paste_first: 'Пожалуйста, сначала вставьте контент', found: 'сообщений найдено.', would_import: 'будет импортировано:', and_more: '... и ещё', more: 'больше', importing: 'Импорт...', file_too_large: 'Файл слишком большой (макс. 50MB). Используйте меньший экспорт.', server_error: 'Ошибка сервера', error: 'Ошибка:', imported: 'воспоминаний импортировано!' , btn_clear: "Очистить", skip_to_content: "Перейти к основному содержимому", file_label: "Загрузить файл экспорта чата", no_mind: "У вас ещё нет Minds. Пожалуйста, сначала создайте один.", no_mind_cta: "Перейти в Dashboard для создания Mind", no_messages: "В вставленном контенте не найдено сообщений чата. Попробуйте другой формат.", parse_err: "Не удалось обработать контент. Проверьте выбор формата.", forbidden: "Доступ запрещён. Этот Mind вам не принадлежит.", import_another: "Импортировать ещё"},
  ar: { title: 'استيراد - Synapse', heading: 'استيراد المحادثة', sub: 'استيراد سجلات المحادثات كذكريات.', step1: '1. الصق المحتوى', content_label: 'محتوى المحادثة:', mind: 'Mind:', format: 'الصيغة', opt_zai: 'z.ai (تصدير HTML)', opt_text: 'نص (Human:/Agent:)', opt_html: 'HTML (عام)', opt_json: 'JSON', placeholder: 'الصق سجل المحادثة هنا...', step2: '2. معاينة واستيراد', btn_preview: 'معاينة', btn_import: 'استيراد', loading: 'جارٍ تحميل المعاينة...', paste_first: 'يرجى لصق المحتوى أولاً', found: 'رسائل موجودة.', would_import: 'سيتم استيرادها:', and_more: '... و', more: 'أخرى', importing: 'جارٍ الاستيراد...', file_too_large: 'الملف كبير جداً (الحد الأقصى 50 ميجابايت). يرجى استخدام تصدير أصغر.', server_error: 'خطأ في الخادم', error: 'خطأ:', imported: 'ذكريات مستوردة!' , btn_clear: "مسح", skip_to_content: "تخطي إلى المحتوى الرئيسي", file_label: "رفع ملف تصدير المحادثة", no_mind: "ليس لديك Minds بعد. يرجى إنشاء واحد أولاً.", no_mind_cta: "الذهاب إلى لوحة القيادة لإنشاء Mind", no_messages: "لم يتم العثور على رسائل محادثة في المحتوى الملصق. جرب تنسيقاً مختلفاً.", parse_err: "فشل تحليل المحتوى. تحقق من اختيار التنسيق.", forbidden: "تم رفض الوصول. هذا Mind لا ينتمي إليك.", import_another: "استيراد آخر"},
  it: { title: 'Importa - Synapse', heading: 'Importa Chat', sub: 'Importa cronologie di chat come memorie.', step1: '1. Incolla contenuto', content_label: 'Contenuto della chat:', mind: 'Mind:', format: 'Formato', opt_zai: 'z.ai (Esportazione HTML)', opt_text: 'Testo (Human:/Agent:)', opt_html: 'HTML (generico)', opt_json: 'JSON', placeholder: 'Incolla la cronologia chat qui...', step2: '2. Anteprima e Importa', btn_preview: 'Anteprima', btn_import: 'Importa', loading: 'Caricamento anteprima...', paste_first: 'Incolla prima il contenuto', found: 'messaggi trovati.', would_import: 'verrebbero importati:', and_more: '... e altri', more: 'in più', importing: 'Importazione...', file_too_large: 'File troppo grande (max 50MB). Usa un export più piccolo.', server_error: 'Errore del server', error: 'Errore:', imported: 'memorie importate!' , btn_clear: "Cancella", skip_to_content: "Vai al contenuto principale", file_label: "Carica file di esportazione chat", no_mind: "Non hai ancora Minds. Creane uno prima.", no_mind_cta: "Vai alla Dashboard per creare un Mind", no_messages: "Nessun messaggio di chat trovato nel contenuto incollato. Prova un altro formato.", parse_err: "Analisi del contenuto fallita. Controlla la selezione del formato.", forbidden: "Accesso negato. Questo Mind non ti appartiene.", import_another: "Importa un altro"},
  ko: { title: '가져오기 - Synapse', heading: '채팅 가져오기', sub: '채팅 기록을 메모리로 가져옵니다.', step1: '1. 내용 붙여넣기', content_label: '채팅 내용:', mind: 'Mind:', format: '형식', opt_zai: 'z.ai (HTML 내보내기)', opt_text: '텍스트 (Human:/Agent:)', opt_html: 'HTML (일반)', opt_json: 'JSON', placeholder: '여기에 채팅 기록을 붙여넣으세요...', step2: '2. 미리보기 및 가져오기', btn_preview: '미리보기', btn_import: '가져오기', loading: '미리보기 로딩 중...', paste_first: '먼저 내용을 붙여넣어 주세요', found: '개의 메시지를 찾았습니다.', would_import: '개를 가져옵니다:', and_more: '... 그리고', more: '개 더', importing: '가져오는 중...', file_too_large: '파일이 너무 큽니다 (최대 50MB). 더 작은 내보내기를 사용하세요.', server_error: '서버 오류', error: '오류:', imported: '개의 메모리를 가져왔습니다!' , btn_clear: "지우기", skip_to_content: "주 콘텐츠로 건너뛰기", file_label: "채팅 내보내기 파일 업로드", no_mind: "아직 Mind이 없습니다. 먼저 만들어 주세요.", no_mind_cta: "대시보드로 이동하여 Mind 만들기", no_messages: "붙여넣은 내용에서 채팅 메시지를 찾을 수 없습니다. 다른 형식을 시도해 보세요.", parse_err: "내용 분석에 실패했습니다. 형식 선택을 확인하세요.", forbidden: "접근이 거부되었습니다. 이 Mind은 당신의 것이 아닙니다.", import_another: "더 가져오기"},
  nl: { title: 'Importeren - Synapse', heading: 'Chat Importeren', sub: 'Importeer chatgeschiedenis als herinneringen.', step1: '1. Plak inhoud', content_label: 'Chatinhoud:', mind: 'Mind:', format: 'Formaat', opt_zai: 'z.ai (HTML-export)', opt_text: 'Tekst (Human:/Agent:)', opt_html: 'HTML (algemeen)', opt_json: 'JSON', placeholder: 'Plak chatgeschiedenis hier...', step2: '2. Voorbeeld en Importeren', btn_preview: 'Voorbeeld', btn_import: 'Importeren', loading: 'Voorbeeld laden...', paste_first: 'Plak eerst inhoud', found: 'berichten gevonden.', would_import: 'zouden worden geïmporteerd:', and_more: '... en nog', more: 'meer', importing: 'Importeren...', file_too_large: 'Bestand te groot (max 50MB). Gebruik een kleinere export.', server_error: 'Serverfout', error: 'Fout:', imported: 'herinneringen geïmporteerd!' , btn_clear: "Wissen", skip_to_content: "Ga naar hoofdinhoud", file_label: "Chat-exportbestand uploaden", no_mind: "Je hebt nog geen Minds. Maak er eerst een aan.", no_mind_cta: "Ga naar Dashboard om een Mind te maken", no_messages: "Geen chatberichten gevonden in de geplakte inhoud. Probeer een ander formaat.", parse_err: "Inhoud kon niet worden geanalyseerd. Controleer de formaatkeuze.", forbidden: "Toegang geweigerd. Deze Mind behoort je niet toe.", import_another: "Nog een importeren"},
  pl: { title: 'Importuj - Synapse', heading: 'Import Czatu', sub: 'Importuj historię czatów jako pamięci.', step1: '1. Wklej treść', content_label: 'Treść czatu:', mind: 'Mind:', format: 'Format', opt_zai: 'z.ai (Eksport HTML)', opt_text: 'Tekst (Human:/Agent:)', opt_html: 'HTML (ogólny)', opt_json: 'JSON', placeholder: 'Wklej historię czatu tutaj...', step2: '2. Podgląd i Import', btn_preview: 'Podgląd', btn_import: 'Importuj', loading: 'Ładowanie podglądu...', paste_first: 'Najpierw wklej treść', found: 'wiadomości znaleziono.', would_import: 'zostanie zaimportowanych:', and_more: '... i jeszcze', more: 'więcej', importing: 'Importowanie...', file_too_large: 'Plik zbyt duży (maks. 50MB). Użyj mniejszego eksportu.', server_error: 'Błąd serwera', error: 'Błąd:', imported: 'pamięci zaimportowano!' , btn_clear: "Wyczyść", skip_to_content: "Przejdź do treści głównej", file_label: "Prześlij plik eksportu czatu", no_mind: "Nie masz jeszcze Minds. Utwórz najpierw jeden.", no_mind_cta: "Przejdź do Dashboard, aby utworzyć Mind", no_messages: "Nie znaleziono wiadomości czatu w wklejonej treści. Spróbuj innego formatu.", parse_err: "Nie udało się przeanalizować treści. Sprawdź wybór formatu.", forbidden: "Odmowa dostępu. Ten Mind nie należy do ciebie.", import_another: "Zaimportuj kolejny"},
  tr: { title: 'Içe Aktar - Synapse', heading: 'Sohbet İçe Aktarma', sub: 'Sohbet geçmişini bellek olarak içe aktar.', step1: '1. İçerik yapıştır', content_label: 'Sohbet içeriği:', mind: 'Mind:', format: 'Format', opt_zai: 'z.ai (HTML Dışa Aktarma)', opt_text: 'Metin (Human:/Agent:)', opt_html: 'HTML (genel)', opt_json: 'JSON', placeholder: 'Sohbet geçmişini buraya yapıştır...', step2: '2. Önizleme ve İçe Aktar', btn_preview: 'Önizleme', btn_import: 'İçe Aktar', loading: 'Önizleme yükleniyor...', paste_first: 'Lütfen önce içerik yapıştırın', found: 'mesaj bulundu.', would_import: 'içe aktarılacak:', and_more: '... ve', more: 'daha fazla', importing: 'İçe aktarılıyor...', file_too_large: 'Dosya çok büyük (maks. 50MB). Daha küçük bir dışa aktarma kullanın.', server_error: 'Sunucu hatası', error: 'Hata:', imported: 'bellek içe aktarıldı!' , btn_clear: "Temizle", skip_to_content: "Ana içeriğe atla", file_label: "Sohbet dışa aktarma dosyası yükle", no_mind: "Henüz Mind'ınız yok. Lütfen önce bir tane oluşturun.", no_mind_cta: "Mind oluşturmak için Dashboard'a git", no_messages: "Yapıştırılan içerikte sohbet mesajı bulunamadı. Farklı bir biçim deneyin.", parse_err: "İçerik ayrıştırılamadı. Biçim seçimini kontrol edin.", forbidden: "Erişim reddedildi. Bu Mind size ait değil.", import_another: "Başka birini içe aktar"},
  sv: { title: 'Importera - Synapse', heading: 'Chattimport', sub: 'Importera chatthistorik som minnen.', step1: '1. Klistra in innehåll', content_label: 'Chattinnehåll:', mind: 'Mind:', format: 'Format', opt_zai: 'z.ai (HTML-export)', opt_text: 'Text (Human:/Agent:)', opt_html: 'HTML (allmänt)', opt_json: 'JSON', placeholder: 'Klistra in chatthistorik här...', step2: '2. Förhandsgranska och Importera', btn_preview: 'Förhandsgranska', btn_import: 'Importera', loading: 'Laddar förhandsgranskning...', paste_first: 'Klistra in innehåll först', found: 'meddelanden hittades.', would_import: 'skulle importeras:', and_more: '... och', more: 'till', importing: 'Importerar...', file_too_large: 'Filen för stor (max 50MB). Använd en mindre export.', server_error: 'Serverfel', error: 'Fel:', imported: 'minnen importerade!' , btn_clear: "Rensa", skip_to_content: "Hoppa till huvudinnehåll", file_label: "Ladda upp chattexportfil", no_mind: "Du har inga Minds ännu. Skapa en först.", no_mind_cta: "Gå till Dashboard för att skapa en Mind", no_messages: "Inga chattmeddelanden hittades i den inklistrade texten. Prova ett annat format.", parse_err: "Kunde inte analysera innehållet. Kontrollera formatvalet.", forbidden: "Åtkomst nekad. Denna Mind tillhör inte dig.", import_another: "Importera en till"},
  vi: { title: 'Nhập - Synapse', heading: 'Nhập Chat', sub: 'Nhập lịch sử chat như bộ nhớ.', step1: '1. Dán nội dung', content_label: 'Nội dung chat:', mind: 'Mind:', format: 'Định dạng', opt_zai: 'z.ai (Xuất HTML)', opt_text: 'Văn bản (Human:/Agent:)', opt_html: 'HTML (chung)', opt_json: 'JSON', placeholder: 'Dán lịch sử chat vào đây...', step2: '2. Xem trước và Nhập', btn_preview: 'Xem trước', btn_import: 'Nhập', loading: 'Đang tải xem trước...', paste_first: 'Vui lòng dán nội dung trước', found: 'tin nhắn tìm thấy.', would_import: 'sẽ được nhập:', and_more: '... và', more: 'thêm', importing: 'Đang nhập...', file_too_large: 'Tệp quá lớn (tối đa 50MB). Vui lòng dùng tệp xuất nhỏ hơn.', server_error: 'Lỗi máy chủ', error: 'Lỗi:', imported: 'bộ nhớ đã nhập!' , btn_clear: "Xóa", skip_to_content: "Bỏ qua đến nội dung chính", file_label: "Tải lên tệp xuất chat", no_mind: "Bạn chưa có Mind nào. Vui lòng tạo một cái trước.", no_mind_cta: "Đến Dashboard để tạo Mind", no_messages: "Không tìm thấy tin nhắn chat trong nội dung đã dán. Thử định dạng khác.", parse_err: "Không thể phân tích nội dung. Kiểm tra chọn định dạng.", forbidden: "Truy cập bị từ chối. Mind này không thuộc về bạn.", import_another: "Nhập thêm"},
  th: { title: 'นำเข้า - Synapse', heading: 'นำเข้าแชท', sub: 'นำเข้าประวัติแชทเป็นความทรงจำ', step1: '1. วางเนื้อหา', content_label: 'เนื้อหาแชท:', mind: 'Mind:', format: 'รูปแบบ', opt_zai: 'z.ai (ส่งออก HTML)', opt_text: 'ข้อความ (Human:/Agent:)', opt_html: 'HTML (ทั่วไป)', opt_json: 'JSON', placeholder: 'วางประวัติแชทที่นี่...', step2: '2. ตัวอย่างและนำเข้า', btn_preview: 'ตัวอย่าง', btn_import: 'นำเข้า', loading: 'กำลังโหลดตัวอย่าง...', paste_first: 'กรุณาวางเนื้อหาก่อน', found: 'ข้อความพบ', would_import: 'จะถูกนำเข้า:', and_more: '... และอีก', more: 'รายการ', importing: 'กำลังนำเข้า...', file_too_large: 'ไฟล์ใหญ่เกินไป (สูงสุด 50MB) กรุณาใช้ไฟล์ที่เล็กกว่า', server_error: 'เซิร์ฟเวอร์ผิดพลาด', error: 'ข้อผิดพลาด:', imported: 'ความทรงจำถูกนำเข้าแล้ว!' , btn_clear: "ล้าง", skip_to_content: "ข้ามไปยังเนื้อหาหลัก", file_label: "อัปโหลดไฟล์ส่งออกแชท", no_mind: "คุณยังไม่มี Mind กรุณาสร้างก่อน", no_mind_cta: "ไปที่แดชบอร์ดเพื่อสร้าง Mind", no_messages: "ไม่พบข้อความแชทในเนื้อหาที่วาง ลองรูปแบบอื่น", parse_err: "ไม่สามารถแปลงเนื้อหาได้ ตรวจสอบการเลือกรูปแบบ", forbidden: "การเข้าถึงถูกปฏิเสธ Mind นี้ไม่ใช่ของคุณ", import_another: "นำเข้าเพิ่ม"},
  id: { title: 'Impor - Synapse', heading: 'Impor Chat', sub: 'Impor riwayat chat sebagai memori.', step1: '1. Tempel konten', content_label: 'Konten chat:', mind: 'Mind:', format: 'Format', opt_zai: 'z.ai (Ekspor HTML)', opt_text: 'Teks (Human:/Agent:)', opt_html: 'HTML (generik)', opt_json: 'JSON', placeholder: 'Tempel riwayat chat di sini...', step2: '2. Pratinjau dan Impor', btn_preview: 'Pratinjau', btn_import: 'Impor', loading: 'Memuat pratinjau...', paste_first: 'Silakan tempel konten terlebih dahulu', found: 'pesan ditemukan.', would_import: 'akan diimpor:', and_more: '... dan', more: 'lagi', importing: 'Mengimpor...', file_too_large: 'File terlalu besar (maks. 50MB). Gunakan ekspor yang lebih kecil.', server_error: 'Kesalahan server', error: 'Kesalahan:', imported: 'memori diimpor!' , btn_clear: "Hapus", skip_to_content: "Lewati ke konten utama", file_label: "Unggah file ekspor chat", no_mind: "Anda belum punya Mind. Buat satu dulu.", no_mind_cta: "Ke Dashboard untuk membuat Mind", no_messages: "Tidak ada pesan chat ditemukan dalam konten yang ditempel. Coba format lain.", parse_err: "Gagal mengurai konten. Periksa pilihan format.", forbidden: "Akses ditolak. Mind ini bukan milik Anda.", import_another: "Impor lainnya"},
  uk: { title: 'Імпорт - Synapse', heading: 'Імпорт чату', sub: 'Імпорт історії чатів як спогадів.', step1: '1. Вставте контент', content_label: 'Вміст чату:', mind: 'Mind:', format: 'Формат', opt_zai: 'z.ai (HTML-експорт)', opt_text: 'Текст (Human:/Agent:)', opt_html: 'HTML (загальний)', opt_json: 'JSON', placeholder: 'Вставте історію чату сюди...', step2: '2. Передогляд та Імпорт', btn_preview: 'Передогляд', btn_import: 'Імпорт', loading: 'Завантаження передогляду...', paste_first: 'Будь ласка, спочатку вставте контент', found: 'повідомлень знайдено.', would_import: 'буде імпортовано:', and_more: '... і ще', more: 'більше', importing: 'Імпорт...', file_too_large: 'Файл занадто великий (макс. 50MB). Використайте менший експорт.', server_error: 'Помилка сервера', error: 'Помилка:', imported: 'спогадів імпортовано!' , btn_clear: "Очистити", skip_to_content: "Перейти до основного вмісту", file_label: "Завантажити файл експорту чату", no_mind: "У вас ще немає Minds. Будь ласка, спочатку створіть один.", no_mind_cta: "Перейти в Dashboard для створення Mind", no_messages: "У вставленому контенті не знайдено повідомлень чату. Спробуйте інший формат.", parse_err: "Не вдалося обробити контент. Перевірте вибір формату.", forbidden: "Доступ заборонено. Цей Mind вам не належить.", import_another: "Імпортувати ще"},
};

function impT(lang: string, key: string): string {
  return IMPORT_T[lang]?.[key] || IMPORT_T.en[key] || key;
}

const ImportSchema = z.object({
  format: z.enum(['html', 'json', 'text', 'zai']).default('text'),
  content: z.string().min(1).max(10000000),
  dry_run: z.boolean().default(false),
  mind_id: z.string().optional(),
});

// Escape for HTML attribute context
function escapeHtmlAttr(s: string): string {
  return String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// z.ai HTML parser: extracts chat messages from z.ai chat export
// z.ai structure has two layouts:
//   Layout 1 (older): <div class="flex w-full user-message" id="message-UUID"> with chat-user/chat-assistant
//   Layout 2 (newer): Messages are in markdown-prose divs, alternating user/agent
// Strategy: Find all chat-user and chat-assistant class positions
function parseZaiHtml(html: string): { role: string; content: string }[] {
  const messages: { role: string; content: string }[] = [];

  // Remove scripts, styles, SVGs to reduce noise
  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<svg[\s\S]*?<\/svg>/gi, '')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, '')
    .replace(/<path[\s\S]*?<\/path>/gi, '');

  // Strategy: Split by message-UUID markers (most reliable)
  // Each message has id="message-UUID", role determined by user-message class nearby
  const msgRegex = /id="message-[a-f0-9-]+"/gi;
  const positions: { index: number; isUser: boolean }[] = [];
  let m;
  while ((m = msgRegex.exec(cleaned)) !== null) {
    // Check context around the UUID for user-message class
    const context = cleaned.slice(Math.max(0, m.index - 300), m.index + 100);
    const isUser = context.includes('user-message');
    positions.push({ index: m.index, isUser });
  }

  for (let i = 0; i < positions.length; i++) {
    const start = positions[i].index;
    const end = i + 1 < positions.length ? positions[i + 1].index : cleaned.length;
    const block = cleaned.slice(start, end);
    const role = positions[i].isUser ? 'human' : 'agent';

    let text = extractZaiContent(block, role);
    if (text && text.length > 10) {
      messages.push({ role, content: text });
    }
  }

  // Fallback: if no message-UUIDs, use chat-user/chat-assistant
  if (messages.length === 0) {
    const markers: { role: string; index: number }[] = [];
    const userRegex = /class="[^"]*chat-user[^"]*"/gi;
    while ((m = userRegex.exec(cleaned)) !== null) {
      markers.push({ role: 'human', index: m.index });
    }
    const agentRegex = /class="[^"]*chat-assistant[^"]*"/gi;
    while ((m = agentRegex.exec(cleaned)) !== null) {
      markers.push({ role: 'agent', index: m.index });
    }
    markers.sort((a, b) => a.index - b.index);

    for (let i = 0; i < markers.length; i++) {
      const start = markers[i].index;
      const end = i + 1 < markers.length ? markers[i + 1].index : cleaned.length;
      const block = cleaned.slice(start, end);
      let text = extractZaiContent(block, markers[i].role);
      if (text && text.length > 10) {
        messages.push({ role: markers[i].role, content: text });
      }
    }
  }

  return messages;
}

function extractZaiContent(block: string, role: string): string {
  let text = '';

  // For user messages: find rounded-xl p-3 container and capture EVERYTHING until its closing div
  if (role === 'human') {
    // Match the content div and capture everything inside (non-greedy won't work for nested divs)
    // Use a more aggressive approach: find the p-3 div, then take everything until the next major boundary
    const p3Match = block.match(/class="[^"]*rounded-xl[^"]*p-3[^"]*"[^>]*>([\s\S]*?)(?:<\/div>\s*<\/div>\s*<\/div>|<\/div>\s*<div\s+class="flex)/i);
    if (p3Match) {
      text = p3Match[1];
    } else {
      // Fallback: take everything between p-3 div and the next action buttons
      const p3Start = block.indexOf('rounded-xl');
      if (p3Start >= 0) {
        const afterP3 = block.slice(p3Start);
        const contentStart = afterP3.indexOf('>') + 1;
        // Find the end: look for the actions/buttons area
        const endMarkers = ['class="flex gap-1.5', 'class=" flex gap-1.5', 'data-tooltip-trigger', 'aria-label="Copy"'];
        let endIdx = afterP3.length;
        for (const marker of endMarkers) {
          const idx = afterP3.indexOf(marker, contentStart);
          if (idx > 0 && idx < endIdx) endIdx = idx;
        }
        text = afterP3.slice(contentStart, endIdx);
      }
    }
  }

  // For agent messages: find ALL markdown-prose content and collect everything
  if (role === 'agent' || !text) {
    // Agent messages can have multiple markdown-prose sections (headings, lists, code blocks)
    // Collect all text between chat-assistant (or message start) and the next message
    const proseMatches = block.matchAll(/class="[^"]*markdown-prose[^"]*"[^>]*>([\s\S]*?)<\/div>/gi);
    const parts: string[] = [];
    for (const pm of proseMatches) {
      // Skip chat-user's markdown-prose for agent messages
      if (role === 'agent') {
        const beforeProse = block.slice(0, pm.index);
        if (beforeProse.includes('chat-user') && !beforeProse.includes('chat-assistant')) continue;
      }
      parts.push(pm[1]);
    }
    if (parts.length > 0) {
      text = parts.join('\n\n');
    }
  }

  // Fallback: use entire block but stop at action buttons
  if (!text) {
    // Cut off at common UI element boundaries
    const cutMarkers = ['class="flex gap-1.5', 'data-tooltip-trigger', 'aria-label="Copy"', 'class=" flex gap-1.5'];
    let cutIdx = block.length;
    for (const marker of cutMarkers) {
      const idx = block.indexOf(marker);
      if (idx > 0 && idx < cutIdx) cutIdx = idx;
    }
    text = block.slice(0, cutIdx);
  }

  return cleanZaiText(text);
}

function cleanZaiText(text: string): string {
  return text
    .replace(/<[^>]+>/g, '\n')
    .replace(/<!---->/g, '')
    .replace(/<!--[^>]*-->/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&[a-z]+;/gi, '')
    .split('\n')
    .filter(l => {
      const t = l.trim();
      if (!t) return false;
      if (t.length < 2) return false;
      if (/^(Copy|Retry|Edit|Share|Loading|Regenerate|Like|Dislike)$/i.test(t)) return false;
      return true;
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Simple HTML parser: extract text from <div>, <p>, <span> etc.
function parseHtml(html: string): { role: string; content: string }[] {
  const messages: { role: string; content: string }[] = [];
  // Try to find message blocks (common patterns in chat exports)
  // Pattern 1: data-role attributes
  const roleMatches = html.matchAll(/data-role=["']?(human|agent|user|assistant)["']?[^>]*>([\s\S]*?)<\/(?:div|p|span)>/gi);
  for (const m of roleMatches) {
    const role = m[1].toLowerCase() === 'user' || m[1].toLowerCase() === 'human' ? 'human' : 'agent';
    const text = m[2].replace(/<[^>]+>/g, '').trim();
    if (text) messages.push({ role, content: text });
  }
  // Pattern 2: class="msg human" or class="msg agent"
  if (messages.length === 0) {
    const classMatches = html.matchAll(/class=["']?msg\s+(human|agent)["']?[^>]*>([\s\S]*?)<\/div>/gi);
    for (const m of classMatches) {
      const text = m[2].replace(/<[^>]+>/g, '').trim();
      if (text) messages.push({ role: m[1], content: text });
    }
  }
  // Pattern 3: just extract all text blocks separated by line breaks
  if (messages.length === 0) {
    const text = html.replace(/<[^>]+>/g, '\n').trim();
    const lines = text.split('\n').filter(l => l.trim().length > 10);
    for (const line of lines) {
      messages.push({ role: 'unknown', content: line.trim() });
    }
  }
  return messages;
}

// JSON parser: expects array of {role, content} or {role, message, text}
function parseJson(jsonStr: string): { role: string; content: string }[] {
  const data = JSON.parse(jsonStr);
  const messages: { role: string; content: string }[] = [];
  const arr = Array.isArray(data) ? data : (data.messages || data.data || [data]);
  for (const m of arr) {
    const role = (m.role || m.from || m.sender || 'unknown').toLowerCase();
    const content = m.content || m.message || m.text || m.body || '';
    if (content) messages.push({ role, content });
  }
  return messages;
}

// Text parser: split by lines, detect role prefixes
function parseText(text: string): { role: string; content: string }[] {
  const messages: { role: string; content: string }[] = [];
  const lines = text.split('\n');
  let currentRole = 'unknown';
  let currentContent = '';
  for (const line of lines) {
    // Detect role patterns: "Human:", "Agent:", "User:", "AI:", "[human]", etc.
    const roleMatch = line.match(/^(?:\[?(?:human|user|agent|ai|assistant|you)\]?)\s*[:\-]\s*(.*)/i);
    if (roleMatch) {
      if (currentContent.trim()) {
        messages.push({ role: currentRole, content: currentContent.trim() });
      }
      // Determine role from the line prefix, not from the captured content
      const lineLower = line.toLowerCase();
      currentRole = (lineLower.startsWith('human') || lineLower.startsWith('user')) ? 'human' : 'agent';
      currentContent = roleMatch[1] || '';
    } else if (line.trim()) {
      currentContent += (currentContent ? '\n' : '') + line;
    }
  }
  if (currentContent.trim()) {
    messages.push({ role: currentRole, content: currentContent.trim() });
  }
  return messages;
}

// Categorize content for memory
// Pattern-matching uses both English and German keywords for broad coverage.
// This is intentionally simple heuristics — not NLP — to avoid external dependencies.
function categorizeContent(content: string): { category: string; tags: string[]; priority: string } {
  const lower = content.toLowerCase();
  let category = 'note';
  let priority = 'normal';
  const tags: string[] = ['imported'];

  // Credentials detection — highest priority, before any other category
  if (lower.match(/-----BEGIN (OPENSSH|RSA|EC|DSA|PGP) PRIVATE KEY-----|ssh-rsa |ssh-ed25519 |ssh-dss |ecdsa-sha2|glpat-|ghp_|gho_|ghu_|ghs_|ghr_|xox[bp]-|AKIA[0-9A-Z]{16}|sk-[a-zA-Z0-9]{20,}|BEGIN PGP PRIVATE KEY BLOCK|passphrase|passwor[dt]:|authorization: bearer|postgresql:\/\/[^@]+@|mysql:\/\/[^@]+@|mongodb(?:\+srv)?:\/\/[^@]+@|api[_-]?key[:=] ?[a-zA-Z0-9_-]{20,}|access[_-]?key[:= ]|secret[_-]?key[:= ]|token[:=] ?[a-zA-Z0-9_.-]{20,}/)) {
    category = 'credentials';
    tags.push('credential', 'sensitive');
    priority = 'critical';
  }
  else if (lower.match(/todo|to.do|aufgabe|muss|soll|nächst|next.step|task|action.item/)) { category = 'project'; tags.push('todo'); priority = 'high'; }
  else if (lower.match(/fehler|bug|kaputt|funktionierte nicht|broken|error|crash|fail/)) { category = 'mistake'; tags.push('bug'); }
  else if (lower.match(/ich bin|ich heiße|my name|i am|i'm|identität|identity/)) { category = 'identity'; priority = 'critical'; }
  else if (lower.match(/mag nicht|bevorzugt|will nicht|soll immer|prefer|don't.like|always|never/)) { category = 'preference'; priority = 'high'; }
  else if (lower.match(/server|docker|api|ssh|nginx|port|config|deploy|kubernetes|terraform/)) { category = 'project'; tags.push('infra'); }
  else if (lower.match(/gelernt|erkenntnis|wichtig|merke|learned|insight|important|remember|note.to.self/)) { category = 'skill'; tags.push('learning'); }
  else if (lower.match(/fühle|emotion|stolz|frustriert|angst|freue|feel|proud|frustrated|anxious|happy|excited/)) { category = 'context'; tags.push('emotion'); }

  return { category, tags, priority };
}

export default async function (app: FastifyInstance) {
  // POST /import - Parse chat export and create memories
  // Supports both: Cookie auth (JWT, for web UI) and Mind Key (for API/LLM)
  app.post('/import', async (req: any, reply) => {
    let userId: string;
    let mindId: string;

    // Try cookie auth first (web UI)
    const cookie = req.cookies?.['memory_session'];
    if (cookie) {
      const { verifyToken } = await import('../db/index.js');
      const payload = verifyToken(cookie);
      if (!payload) return reply.code(401).send({ error: 'unauthorized' });
      userId = payload.userId;
      if (await isUserDisabled(userId)) return reply.code(403).send({ error: 'forbidden', message: 'Account is disabled.' });
      // Get user's first mind
      const minds = await listMinds(userId);
      if (!minds || minds.length === 0) return reply.code(400).send({ error: 'no_mind' });
      mindId = minds[0].id;
    } else {
      // Try Mind Key auth (API/LLM)
      const ok = await requireMind(req, reply);
      if (!ok) return;
      const mind = req.mind;
      userId = mind.user_id;
      mindId = mind.id; // B3-1: was mind.mind_id (undefined — minds table PK is 'id')
    }

    const parsed = ImportSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', details: parsed.error.issues });
    }

    // B-1: Verify mind ownership when mind_id is provided
    if (parsed.data.mind_id && parsed.data.mind_id !== mindId) {
      const mindOwner = await pool.query('SELECT user_id FROM minds WHERE id = $1', [parsed.data.mind_id]);
      if (!mindOwner.rows[0] || mindOwner.rows[0].user_id !== userId) {
        return reply.code(403).send({ error: 'forbidden', message: 'Mind not found or access denied.' });
      }
    }

    // Use mind_id from request if provided, else use first mind
    if (parsed.data.mind_id) {
      mindId = parsed.data.mind_id;
    }

    const { format, content, dry_run } = parsed.data;

    // Parse based on format
    let messages: { role: string; content: string }[] = [];
    try {
      if (format === 'zai') messages = parseZaiHtml(content);
      else if (format === 'html') messages = parseHtml(content);
      else if (format === 'json') messages = parseJson(content);
      else messages = parseText(content);
    } catch (err: any) {
      // D5-10: Sanitize parse error in production
      console.error('[import] parse failed:', err);
      return reply.code(400).send({ error: 'parse_failed', message: process.env.NODE_ENV === 'test' ? err.message : 'Failed to parse import data.' });
    }

    if (messages.length === 0) {
      return reply.code(400).send({ error: 'no_messages_found' });
    }

    // If dry_run, return what would be imported
    if (dry_run) {
      const preview = messages.map(m => {
        const cat = categorizeContent(m.content);
        return { role: m.role, content: m.content.slice(0, 100), ...cat };
      });
      return { status: 'dry_run', message_count: messages.length, preview };
    }

    // Create memories from messages using storeMemory() for proper validation,
// audit logging, webhook notifications, and embedding generation.
    const now = Math.floor(Date.now() / 1000);
    const imported: any[] = [];
    const failed: Array<{index: number, role: string, error: string}> = [];
    const auditPromises: Promise<void>[] = [];
    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i];
      const cat = categorizeContent(msg.content);
      try {
        // storeMemory validates category, priority, source, confidence
        const result = await storeMemory(mindId, {
          category: cat.category,
          key: `import_${now}_${i}`,
          content: `[${msg.role}] ${msg.content}`,
          tags: cat.tags,
          priority: cat.priority as any,
          source: 'import',
        });

        // E3-9: Collect audit writes and fire them in parallel after the loop.
        // This reduces wall-clock time by not blocking on audit I/O per message.
        auditPromises.push(
          writeAudit(mindId, {
            action: result.updated ? 'memory.updated' : 'memory.stored',
            target_id: result.id,
            details: {
              category: cat.category,
              key: `import_${now}_${i}`,
              source: 'import',
              priority: cat.priority,
            },
            actor: 'human',
          }).catch(() => {})  // audit failures are non-critical
        );

        imported.push({ id: result.id, role: msg.role, category: cat.category, priority: cat.priority, content_preview: msg.content.slice(0, 80) });
      } catch (err: any) {
        failed.push({ index: i, role: msg.role || 'unknown', error: err.message || String(err) });
      }
    }

    // Fire all audit writes in parallel (fire-and-forget)
    if (auditPromises.length > 0) {
      await Promise.allSettled(auditPromises);
    }

    return {
      status: 'imported',
      message_count: messages.length,
      memories_created: imported.length,
      imported,
      failed,
    };
  });

  // GET /import - Import UI (cookie auth, like /chat)
  app.get('/import', async (req: any, reply) => {
    const cookie = req.cookies?.['memory_session'];
    if (!cookie) return reply.redirect('/user/login?redirect=/import', 303);
    const { verifyToken } = await import('../db/index.js');
    const payload = verifyToken(cookie);
    if (!payload) return reply.redirect('/user/login?redirect=/import', 303);
    if (await isUserDisabled(payload.userId)) return reply.redirect('/user/login?redirect=/import', 303);

    // Get user's minds for the dropdown
    const lang = detectLang(req);
    const dir = LANGUAGES[lang]?._rtl ? 'rtl' : 'ltr';
    const minds = await listMinds(payload.userId);

    // B7-UJ-IMPORT-1: Pre-check for empty mind list — show CTA instead of broken dropdown
    if (!minds || minds.length === 0) {
      const noMindHtml = `<!doctype html>
<html lang="${lang}" dir="${dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0a0c10">
<link rel="manifest" href="/static/manifest.json">
<link rel="icon" type="image/svg+xml" href="/static/favicon.svg">
<title>📥 ${impT(lang, 'title')}</title>
<style>
  :root { --bg:#0a0c10; --fg:#e6e9ef; --muted:#8b94a3; --acc:#7c9cff; --acc2:#4ade80; --err:#f87171; --code:#141923; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: var(--bg); color: var(--fg); font: 15px/1.5 -apple-system, BlinkMacSystemFont, sans-serif; max-width: 800px; margin: 0 auto; padding: 20px; }
  h1 { font-size: 1.5rem; margin-bottom: 8px; }
  .muted { color: var(--muted); font-size: 0.85em; }
  a { color: var(--acc); text-decoration: none; }
  .card { background: var(--code); border: 1px solid #232834; border-radius: 12px; padding: 32px; text-align: center; margin-top: 24px; }
  .card p { margin-bottom: 20px; }
  .btn { display: inline-block; background: var(--acc); color: #0a0c10; border: none; padding: 12px 24px; border-radius: 8px; font-weight: 600; cursor: pointer; font-size: 1em; }
  .btn:hover { opacity: 0.9; }
  .btn:focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }
</style>
</head>
<body>
<a href="#main" class="sr-only" style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0">${impT(lang, 'skip_to_content')}</a>
<header>
<h1>📥 ${impT(lang, 'heading')}</h1>
  <p class="muted">${impT(lang, 'sub')} <a href="/user/dashboard">← Dashboard</a> · <a href="/chat">Chat</a></p>
</header>
<main id="main">
  <div class="card">
    <p>${impT(lang, 'no_mind')}</p>
    <a href="/user/dashboard" class="btn">${impT(lang, 'no_mind_cta')}</a>
  </div>
</main>
</body>
</html>`;
      return reply.type('text/html; charset=utf-8').send(noMindHtml);
    }

    const mindOptions = minds.map((m: any) => `<option value="${m.id}">${escapeHtmlAttr(m.name)}</option>`).join('');

    const html = `<!doctype html>
<html lang="${lang}" dir="${dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0a0c10">
<link rel="manifest" href="/static/manifest.json">
<link rel="icon" type="image/svg+xml" href="/static/favicon.svg">
<link rel="apple-touch-icon" href="/static/apple-touch-icon.svg">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black">
<title>📥 ${impT(lang, 'title')}</title>
<style>
  :root { --bg:#0a0c10; --fg:#e6e9ef; --muted:#8b94a3; --acc:#7c9cff; --acc2:#4ade80; --warn:#fbbf24; --err:#f87171; --code:#141923; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: var(--bg); color: var(--fg); font: 15px/1.5 -apple-system, BlinkMacSystemFont, sans-serif; max-width: 800px; margin: 0 auto; padding: 20px; }
  h1 { font-size: 1.5rem; margin-bottom: 8px; }
  h2 { font-size: 1.1rem; margin: 20px 0 8px; color: var(--acc); }
  .muted { color: var(--muted); font-size: 0.85em; }
  a { color: var(--acc); text-decoration: none; }
  textarea { width: 100%; height: 200px; background: var(--code); color: var(--fg); border: 1px solid #232834; border-radius: 8px; padding: 12px; font-size: 16px; font-family: monospace; line-height: 1.4; resize: vertical; }
  input[type=file] { width: 100%; padding: 10px; background: var(--code); border: 1px solid #232834; border-radius: 8px; color: var(--fg); margin-bottom: 10px; }
  select { background: var(--code); color: var(--fg); border: 1px solid #232834; border-radius: 8px; padding: 8px 12px; font: inherit; }
  button { background: var(--acc); color: #0a0c10; border: none; padding: 10px 20px; border-radius: 8px; font-weight: 600; cursor: pointer; font-size: 1em; margin-inline-end: 8px; transition: opacity 0.15s, transform 0.1s; }
  button:hover { opacity: 0.9; }
  button:active { transform: scale(0.98); }
  button.secondary { background: #232834; color: var(--fg); }
  button.danger { background: transparent; color: var(--err); border: 1px solid var(--err); }
  button.danger:hover { background: rgba(248,113,113,0.1); }
  button:disabled { opacity: 0.5; cursor: not-allowed; }
  .row { display: flex; gap: 10px; align-items: center; margin: 10px 0; flex-wrap: wrap; }
  #preview { background: var(--code); border: 1px solid #232834; border-radius: 8px; padding: 12px; margin-top: 12px; max-height: 400px; overflow-y: auto; display: none; }
  #preview.show { display: block; }
  .msg-preview { padding: 8px; margin-bottom: 4px; border-radius: 6px; font-size: 0.85em; transition: background 0.15s; }
  .msg-preview.human { background: rgba(124,156,255,0.1); }
  .msg-preview.agent { background: rgba(74,222,128,0.1); }
  .msg-preview .role { font-weight: 600; }
  .msg-preview .cat { font-size: 0.75em; color: var(--muted); margin-inline-start: 8px; }
  #result { margin-top: 12px; padding: 12px; border-radius: 8px; display: none; }
  #result.success { background: rgba(74,222,128,0.1); border: 1px solid var(--acc2); }
  #result.error { background: rgba(248,113,113,0.1); border: 1px solid var(--err); }
  header { margin-bottom: 20px; }
  header a { font-size: 0.85em; }
  .required { color: var(--err); }
  a:focus-visible, button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }
  @media (max-width: 600px) {
    body { padding: 12px; }
    h1 { font-size: 1.2rem; }
    .row { flex-direction: column; align-items: stretch; }
    textarea { height: 150px; }
    button { width: 100%; }
  }
  @media (max-width: 480px) {
    body { padding: 10px; font-size: 14px; }
    h1 { font-size: 1.1rem; }
    h2 { font-size: 1rem; }
  }
</style>
</head>
<body>
<a href="#main" class="sr-only" style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0">${impT(lang, 'skip_to_content')}</a>
<header>
<h1>📥 ${impT(lang, 'heading')}</h1>
  <p class="muted">${impT(lang, 'sub')} <a href="/user/dashboard">← Dashboard</a> · <a href="/chat">Chat</a></p>
</header>

<main id="main">

<h2 id="content">${impT(lang, 'step1')}</h2>
<div class="row">
  <label for="mind-select">${impT(lang, 'mind')}</label>
  <select id="mind-select" aria-label="Select mind">
    ${mindOptions}
  </select>
  <label for="format-select" class="sr-only" style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0">${impT(lang, 'format')}</label>
  <select id="format-select">
    <option value="zai">${impT(lang, 'opt_zai')}</option>
    <option value="text">${impT(lang, 'opt_text')}</option>
    <option value="html">${impT(lang, 'opt_html')}</option>
    <option value="json">${impT(lang, 'opt_json')}</option>
  </select>
</div>

<label for="content"><span class="required">*</span> ${impT(lang, 'content_label')}</label>
<textarea id="content" placeholder="${impT(lang, 'placeholder')}" required></textarea>

<div class="row" style="margin-top:10px">
  <label for="file-input" class="sr-only" style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0">${impT(lang, 'file_label')}</label>
  <input type="file" id="file-input" accept=".html,.htm,.json,.txt,.md" aria-label="${impT(lang, 'file_label')}">
</div>

<h2>${impT(lang, 'step2')}</h2>
<div class="row">
  <button id="preview-btn" onclick="doPreview()">👁 ${impT(lang, 'btn_preview')}</button>
  <button id="import-btn" onclick="doImport()" disabled class="secondary">📥 ${impT(lang, 'btn_import')}</button>
  <button id="clear-btn" onclick="doClear()" class="danger">🗑 ${impT(lang, 'btn_clear')}</button>
</div>

<div id="preview" aria-live="polite"></div>
<div id="result" role="status" aria-live="polite"></div>
</main>

<script>
  var fileInput = document.getElementById('file-input');
  var contentEl = document.getElementById('content');
  var formatEl = document.getElementById('format-select');
  var mindSelect = document.getElementById('mind-select');
  var previewEl = document.getElementById('preview');
  var resultEl = document.getElementById('result');
  var importBtn = document.getElementById('import-btn');

  fileInput.addEventListener('change', function(e) {
    var file = e.target.files[0];
    if (!file) return;
    // Client-side check: 50MB raw file size. The server enforces 50MB body limit
    // (JSON-escaped content can be ~3x larger than raw file for HTML with many
    // <, >, " characters). This catches obviously-too-large files early without
    // a round-trip to the server.
    if (file.size > 50 * 1024 * 1024) {
      alert(${JSON.stringify(impT(lang, 'file_too_large'))});
      return;
    }
    var reader = new FileReader();
    reader.onload = function(ev) {
      contentEl.value = ev.target.result;
      var text = ev.target.result;
      var ext = file.name.split('.').pop().toLowerCase();
      // Auto-detect format based on content
      if (text.includes('user-message') || text.includes('chat-assistant') || text.includes('chat-user')) {
        formatEl.value = 'zai';
      } else if (ext === 'json' || text.trim().startsWith('{') || text.trim().startsWith('[')) {
        formatEl.value = 'json';
      } else if (text.includes('<html') || text.includes('<!DOCTYPE') || text.includes('<div')) {
        formatEl.value = 'html';
      } else {
        formatEl.value = 'text';
      }
    };
    reader.readAsText(file);
  });

  function doPreview() {
    var content = contentEl.value.trim();
    if (!content) { alert(${JSON.stringify(impT(lang, 'paste_first'))}); return; }
    resultEl.style.display = 'none';
    previewEl.classList.add('show');
    previewEl.innerHTML = '<p class="muted">${impT(lang, 'loading')}</p>';

    fetch('/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ format: formatEl.value, content: content, dry_run: true, mind_id: mindSelect.value })
    }).then(function(r) {
      if (!r.ok) {
        return r.text().then(function(t) {
          if (t.includes('413') || t.includes('Request Entity Too Large')) {
            throw new Error(${JSON.stringify(impT(lang, 'file_too_large'))});
          }
          // B7-UJ-IMPORT-2: Surface specific error messages instead of generic
          try {
            var parsed = JSON.parse(t);
            var specificMsg = '';
            if (parsed.error === 'no_mind') specificMsg = ${JSON.stringify(impT(lang, 'no_mind'))};
            else if (parsed.error === 'no_messages_found') specificMsg = ${JSON.stringify(impT(lang, 'no_messages'))};
            else if (parsed.error === 'parse_failed') specificMsg = ${JSON.stringify(impT(lang, 'parse_err'))};
            else if (parsed.error === 'forbidden') specificMsg = ${JSON.stringify(impT(lang, 'forbidden'))};
            else if (parsed.error === 'invalid_body') specificMsg = ${JSON.stringify(impT(lang, 'parse_err'))};
            if (specificMsg) throw new Error(specificMsg);
          } catch(e) {
            if (e.message && !e.message.includes('JSON')) throw e;
          }
          throw new Error(${JSON.stringify(impT(lang, 'server_error'))} + ' ' + r.status + ': ' + t.substring(0, 200));
        });
      }
      return r.json();
    }).then(function(data) {
      if (data.error) {
        previewEl.innerHTML = '<p style="color:var(--err)">${impT(lang, 'error')} ' + escapeHtml(String(data.error)) + '</p>';
        return;
      }
      var html = '<p class="muted">' + data.message_count + ' ${impT(lang, 'found')} ' + data.preview.length + ' ${impT(lang, 'would_import')}</p>';
      for (var i = 0; i < Math.min(data.preview.length, 50); i++) {
        var m = data.preview[i];
        // D5-11: Escape role/category/priority to prevent XSS via crafted JSON import
        const safeRole = escapeHtml(String(m.role || 'unknown')).replace(/[^a-z0-9_-]/gi, '');
        html += '<div class="msg-preview ' + safeRole + '"><span class="role">' + escapeHtml(String(m.role || '')) + '</span><span class="cat">[' + escapeHtml(String(m.category || '')) + ' / ' + escapeHtml(String(m.priority || '')) + ']</span><br>' + escapeHtml(m.content) + '</div>';
      }
      if (data.preview.length > 50) html += '<p class="muted">${impT(lang, 'and_more')} ' + (data.preview.length - 50) + ' ${impT(lang, 'more')}</p>';
      previewEl.innerHTML = html;
      importBtn.disabled = false;
    }).catch(function(e) { previewEl.innerHTML = '<p style="color:var(--err)">${impT(lang, 'error')} ' + escapeHtml(e.message || String(e)) + '</p>'; });
  }

  function doImport() {
    var content = contentEl.value.trim();
    if (!content) return;
    importBtn.disabled = true;
    importBtn.textContent = '${impT(lang, 'importing')}';

    fetch('/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ format: formatEl.value, content: content, dry_run: false, mind_id: mindSelect.value })
    }).then(function(r) {
      if (!r.ok) {
        return r.text().then(function(t) {
          if (t.includes('413') || t.includes('Request Entity Too Large')) {
            throw new Error(${JSON.stringify(impT(lang, 'file_too_large'))});
          }
          throw new Error(${JSON.stringify(impT(lang, 'server_error'))} + ' ' + r.status);
        });
      }
      return r.json();
    }).then(function(data) {
      if (data.error) {
        resultEl.className = 'error';
        // B7-UJ-IMPORT-2: Surface specific error messages in import result too
        var specificMsg = '';
        if (data.error === 'no_mind') specificMsg = ${JSON.stringify(impT(lang, 'no_mind'))};
        else if (data.error === 'no_messages_found') specificMsg = ${JSON.stringify(impT(lang, 'no_messages'))};
        else if (data.error === 'parse_failed') specificMsg = ${JSON.stringify(impT(lang, 'parse_err'))};
        else if (data.error === 'forbidden') specificMsg = ${JSON.stringify(impT(lang, 'forbidden'))};
        resultEl.textContent = specificMsg ? specificMsg : '${impT(lang, 'error')} ' + data.error;
      } else {
        resultEl.className = 'success';
        var failedCount = (data.failed || []).length;
        var summary = '✅ ' + escapeHtml(String(data.memories_created || 0)) + ' ${impT(lang, 'imported')}';
        if (failedCount > 0) summary += ' (' + failedCount + ' ${impT(lang, 'error').replace(':', '')})';
        resultEl.innerHTML = summary;
        previewEl.classList.remove('show');
        // B7-UJ-IMPORT-3: Re-enable import button after success
        importBtn.disabled = false;
      }
      resultEl.style.display = 'block';
      importBtn.textContent = '📥 ${impT(lang, 'btn_import')}';
    }).catch(function(e) {
      resultEl.className = 'error';
      resultEl.textContent = e.message || ('${impT(lang, 'error')} ' + e);
      resultEl.style.display = 'block';
      importBtn.disabled = false;
      importBtn.textContent = '📥 ${impT(lang, 'btn_import')}';
    });

  // B7-UJ-IMPORT-4: Clear function to reset form state
  function doClear() {
    contentEl.value = '';
    fileInput.value = '';
    formatEl.value = 'zai';
    previewEl.innerHTML = '';
    previewEl.classList.remove('show');
    resultEl.style.display = 'none';
    resultEl.className = '';
    importBtn.disabled = true;
  }
  }

  function escapeHtml(s) {
    var d = document.createElement('div');
    d.textContent = s;
    return d.innerHTML;
  }
</script>
<script>if('serviceWorker'in navigator){navigator.serviceWorker.register('/static/sw.js').catch(function(){})}</script>
</body>
</html>`;
    return reply.type('text/html; charset=utf-8').send(html);
    return reply.type('text/html').send(html);
  });
}
